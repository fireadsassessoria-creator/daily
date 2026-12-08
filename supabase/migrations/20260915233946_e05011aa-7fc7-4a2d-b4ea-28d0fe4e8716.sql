-- =========================================================
-- Fluxo comercial de contratação do Daily (idempotente)
-- =========================================================

-- 1. Estado já existente representado de forma idempotente -------------------

create table if not exists public.commercial_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text,
  discount_percent integer not null check (discount_percent between 1 and 100),
  benefit_days integer not null check (benefit_days > 0),
  allowed_email text not null,
  max_redemptions_per_user integer not null default 1 check (max_redemptions_per_user > 0),
  max_total_redemptions integer not null default 1 check (max_total_redemptions > 0),
  active boolean not null default true,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_until is null or valid_until > valid_from)
);

create table if not exists public.commercial_coupon_plans (
  coupon_id uuid not null references public.commercial_coupons(id) on delete cascade,
  plan_id uuid not null references public.platform_plans(id) on delete cascade,
  primary key (coupon_id, plan_id)
);

create table if not exists public.commercial_coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.commercial_coupons(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  clinic_id uuid references public.clinics(id) on delete set null,
  subscription_id uuid references public.clinic_subscriptions(id) on delete set null,
  redeemed_at timestamptz not null default now(),
  benefit_ends_on date not null,
  unique (coupon_id, user_id)
);

alter table public.commercial_coupons enable row level security;
alter table public.commercial_coupon_plans enable row level security;
alter table public.commercial_coupon_redemptions enable row level security;

revoke all on public.commercial_coupons from anon, authenticated;
revoke all on public.commercial_coupon_plans from anon, authenticated;
revoke all on public.commercial_coupon_redemptions from anon, authenticated;
grant all on public.commercial_coupons to service_role;
grant all on public.commercial_coupon_plans to service_role;
grant all on public.commercial_coupon_redemptions to service_role;

-- Planos comerciais já cadastrados (não sobrescreve os existentes)
insert into public.platform_plans
  (name, description, monthly_price_cents, included_modules, included_users, trial_days,
   extra_module_price_cents, is_default, active)
select 'Starter', 'Até 10 usuários', 14990, 1, 10, 0, 9990, true, true
where not exists (select 1 from public.platform_plans where name = 'Starter');

insert into public.platform_plans
  (name, description, monthly_price_cents, included_modules, included_users, trial_days,
   extra_module_price_cents, is_default, active)
select 'Avanced', 'De 11 a 50 usuários', 24990, 1, 50, 0, 9990, false, true
where not exists (select 1 from public.platform_plans where name = 'Avanced');

insert into public.platform_plans
  (name, description, monthly_price_cents, included_modules, included_users, trial_days, is_default, active)
select 'Scale', 'Acima de 50 usuários — sob consulta', null, 1, 51, 0, false, true
where not exists (select 1 from public.platform_plans where name = 'Scale');

-- [Cópia de auditoria] Removido daqui o cadastro de um cupom real e o seu
-- vínculo com planos (dados de produção com e-mail de uma pessoa). Nenhum
-- cupom é criado por esta migration nesta cópia. O esquema, as permissões e
-- as funções abaixo não mudaram. Ver docs/auditoria/AJUSTES-DA-COPIA.md.

-- 2. Assinatura: módulos contratados, cupom e benefício ----------------------

alter table public.clinic_subscriptions
  add column if not exists contracted_modules integer not null default 1,
  add column if not exists coupon_id uuid references public.commercial_coupons(id),
  add column if not exists benefit_ends_on date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.clinic_subscriptions'::regclass
       and conname = 'clinic_subscriptions_contracted_modules_check'
  ) then
    alter table public.clinic_subscriptions
      add constraint clinic_subscriptions_contracted_modules_check check (contracted_modules > 0);
  end if;
end $$;

-- 3. Helper interno: valor mensal calculado ---------------------------------

create or replace function public.commercial_monthly_total_cents(_plan_id uuid, _contracted_modules integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
           when p.monthly_price_cents is null then null
           else p.monthly_price_cents
                + greatest(coalesce(_contracted_modules, 1) - coalesce(p.included_modules, 1), 0)
                  * coalesce(p.extra_module_price_cents, 0)
         end
    from public.platform_plans p
   where p.id = _plan_id
$$;
revoke all on function public.commercial_monthly_total_cents(uuid, integer) from public, anon, authenticated;

-- 4. Planos públicos (página /planos) ---------------------------------------

create or replace function public.public_list_plans()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'name', p.name,
           'description', p.description,
           'monthly_price_cents', p.monthly_price_cents,
           'included_modules', p.included_modules,
           'included_users', p.included_users,
           'extra_module_price_cents', p.extra_module_price_cents,
           'is_default', p.is_default,
           'on_request', p.monthly_price_cents is null
         ) order by coalesce(p.monthly_price_cents, 2147483647)), '[]'::jsonb)
    from public.platform_plans p
   where p.active
$$;
revoke all on function public.public_list_plans() from public;
grant execute on function public.public_list_plans() to anon, authenticated;

-- 5. Contratação atômica ----------------------------------------------------

create or replace function public.signup_clinic(
  _clinic_name text,
  _module_name text,
  _plan_id uuid,
  _request_id uuid,
  _contracted_modules integer default 1,
  _module_color text default 'ameixa',
  _coupon_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _email text;
  _plan public.platform_plans%rowtype;
  _coupon public.commercial_coupons%rowtype;
  _code text := nullif(upper(btrim(coalesce(_coupon_code, ''))), '');
  _mods integer := greatest(coalesce(_contracted_modules, 1), 1);
  _clinic_id uuid;
  _sub public.clinic_subscriptions%rowtype;
  _total integer;
  _benefit_end date;
  _lifecycle text;
  _commercial text;
  _payload jsonb;
  _usados integer;
begin
  if _uid is null then raise exception 'Sessão inválida.'; end if;
  if _request_id is null then raise exception 'request_id é obrigatório.'; end if;

  -- reenvio não cria outra clínica
  select e.after into _payload
    from public.platform_subscription_events e
   where e.request_id = _request_id
   limit 1;
  if _payload is not null then
    return _payload || jsonb_build_object('created', false);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('daily:signup:' || _uid::text, 0));

  select e.after into _payload
    from public.platform_subscription_events e
   where e.request_id = _request_id
   limit 1;
  if _payload is not null then
    return _payload || jsonb_build_object('created', false);
  end if;

  if length(btrim(coalesce(_clinic_name, ''))) = 0 or length(btrim(coalesce(_module_name, ''))) = 0 then
    raise exception 'Informe o nome da clínica e do primeiro módulo.';
  end if;
  if _mods > 50 then
    raise exception 'Quantidade de módulos contratados acima do permitido nesta contratação.';
  end if;

  select * into _plan from public.platform_plans where id = _plan_id and active;
  if not found then raise exception 'Plano indisponível para contratação.'; end if;
  if _plan.monthly_price_cents is null then
    raise exception 'Este plano é sob consulta e não pode ser contratado automaticamente. Fale com a equipe do Daily.';
  end if;

  select u.email into _email from auth.users u where u.id = _uid;

  _total := public.commercial_monthly_total_cents(_plan.id, _mods);
  _lifecycle := 'suspensa';
  _commercial := 'pagamento_pendente';

  if _code is not null then
    select * into _coupon from public.commercial_coupons where code = _code for update;
    if not found or not _coupon.active then
      raise exception 'Cupom inválido ou indisponível.';
    end if;
    if _coupon.valid_from > now() or (_coupon.valid_until is not null and _coupon.valid_until <= now()) then
      raise exception 'Cupom fora do prazo de validade.';
    end if;
    if lower(coalesce(_email, '')) <> lower(_coupon.allowed_email) then
      raise exception 'Este cupom não está disponível para a conta utilizada.';
    end if;
    if not exists (
      select 1 from public.commercial_coupon_plans cp
       where cp.coupon_id = _coupon.id and cp.plan_id = _plan.id
    ) then
      raise exception 'Este cupom não vale para o plano escolhido.';
    end if;
    select count(*) into _usados from public.commercial_coupon_redemptions r where r.coupon_id = _coupon.id;
    if _usados >= _coupon.max_total_redemptions then
      raise exception 'Este cupom já atingiu o limite de utilizações.';
    end if;
    select count(*) into _usados
      from public.commercial_coupon_redemptions r
     where r.coupon_id = _coupon.id and r.user_id = _uid;
    if _usados >= _coupon.max_redemptions_per_user then
      raise exception 'Este cupom já foi utilizado por esta conta.';
    end if;
    _benefit_end := current_date + _coupon.benefit_days;
    _lifecycle := 'teste';
    _commercial := 'teste';
  end if;

  insert into public.clinics (name, lifecycle_status, status_changed_at, status_reason)
  values (btrim(_clinic_name), _lifecycle, now(),
          case when _lifecycle = 'suspensa' then 'Aguardando confirmação do pagamento' else null end)
  returning id into _clinic_id;

  insert into public.clinic_subscriptions
    (clinic_id, plan_id, commercial_status, started_on, trial_ends_on, next_due_on,
     module_limit, user_limit, contracted_modules, coupon_id, benefit_ends_on)
  values (_clinic_id, _plan.id, _commercial, current_date, _benefit_end,
          case when _benefit_end is not null then _benefit_end + 1 else null end,
          _mods, _plan.included_users, _mods,
          case when _coupon.id is not null then _coupon.id else null end, _benefit_end)
  on conflict (clinic_id) do update set
    plan_id = excluded.plan_id,
    commercial_status = excluded.commercial_status,
    started_on = excluded.started_on,
    trial_ends_on = excluded.trial_ends_on,
    next_due_on = excluded.next_due_on,
    module_limit = excluded.module_limit,
    user_limit = excluded.user_limit,
    contracted_modules = excluded.contracted_modules,
    coupon_id = excluded.coupon_id,
    benefit_ends_on = excluded.benefit_ends_on
  returning * into _sub;

  insert into public.clinic_members (clinic_id, user_id, role, active)
  values (_clinic_id, _uid, 'owner', true);

  insert into public.clinic_modules (clinic_id, name, color)
  values (_clinic_id, btrim(_module_name), coalesce(nullif(btrim(_module_color), ''), 'ameixa'));

  if _coupon.id is not null then
    insert into public.commercial_coupon_redemptions
      (coupon_id, user_id, clinic_id, subscription_id, benefit_ends_on)
    values (_coupon.id, _uid, _clinic_id, _sub.id, _benefit_end);
  end if;

  _payload := jsonb_build_object(
    'clinic_id', _clinic_id,
    'plan_name', _plan.name,
    'plan_id', _plan.id,
    'contracted_modules', _mods,
    'monthly_total_cents', _total,
    'commercial_status', _commercial,
    'lifecycle_status', _lifecycle,
    'coupon_code', _code,
    'benefit_ends_on', _benefit_end,
    'operational', _lifecycle in ('teste', 'ativa'));

  insert into public.platform_subscription_events
    (clinic_id, plan_id, action, after, reason, actor, request_id)
  values (_clinic_id, _plan.id, 'contratacao', _payload,
          case when _code is not null then 'Cupom ' || _code else 'Contratação sem cupom' end,
          _uid, _request_id);

  insert into public.platform_clinic_events (clinic_id, from_status, to_status, reason, actor, request_id)
  values (_clinic_id, null, _lifecycle,
          case when _lifecycle = 'suspensa' then 'Aguardando confirmação do pagamento'
               else 'Contratação com cupom ' || _code end,
          _uid, gen_random_uuid());

  return _payload || jsonb_build_object('created', true);
end $$;
revoke all on function public.signup_clinic(text, text, uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.signup_clinic(text, text, uuid, uuid, integer, text, text) to authenticated;

-- 6. Situação mínima da própria contratação ---------------------------------

create or replace function public.my_pending_workspaces()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'clinic_id', c.id,
           'name', c.name,
           'lifecycle_status', c.lifecycle_status,
           'commercial_status', s.commercial_status,
           'plan_name', p.name,
           'contracted_modules', s.contracted_modules,
           'monthly_total_cents', public.commercial_monthly_total_cents(s.plan_id, s.contracted_modules),
           'next_due_on', s.next_due_on,
           'created_at', c.created_at
         ) order by c.created_at desc), '[]'::jsonb)
    from public.clinic_members m
    join public.clinics c on c.id = m.clinic_id
    left join public.clinic_subscriptions s on s.clinic_id = c.id
    left join public.platform_plans p on p.id = s.plan_id
   where m.user_id = auth.uid()
     and m.active
     and c.lifecycle_status not in ('teste', 'ativa')
$$;
revoke all on function public.my_pending_workspaces() from public, anon;
grant execute on function public.my_pending_workspaces() to authenticated;

-- 7. Ações comerciais da plataforma -----------------------------------------

create or replace function public.platform_commercial_action(
  _clinic_id uuid,
  _action text,
  _request_id uuid,
  _reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _reason_txt text := nullif(btrim(coalesce(_reason, '')), '');
  _commercial text;
  _lifecycle text;
  _antes jsonb;
  _sub public.clinic_subscriptions%rowtype;
  _atual text;
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito à administração da plataforma.';
  end if;
  if _request_id is null then raise exception 'request_id é obrigatório.'; end if;

  if exists (select 1 from public.platform_subscription_events e where e.request_id = _request_id) then
    return jsonb_build_object('changed', false);
  end if;

  if _action = 'confirmar_pagamento' then
    _commercial := 'ativa'; _lifecycle := 'ativa';
  elsif _action = 'pagamento_pendente' then
    _commercial := 'pagamento_pendente'; _lifecycle := 'suspensa';
  elsif _action = 'suspender' then
    _commercial := 'suspensa'; _lifecycle := 'suspensa';
  elsif _action = 'cancelar' then
    _commercial := 'cancelada'; _lifecycle := 'cancelada';
  else
    raise exception 'Ação comercial inválida.';
  end if;

  if _action <> 'confirmar_pagamento' and _reason_txt is null then
    raise exception 'Informe o motivo desta mudança comercial.';
  end if;

  select c.lifecycle_status into _atual from public.clinics c where c.id = _clinic_id for update;
  if _atual is null then raise exception 'Clínica não encontrada.'; end if;

  select to_jsonb(s) into _antes from public.clinic_subscriptions s where s.clinic_id = _clinic_id for update;
  if _antes is null then
    raise exception 'Esta clínica ainda não tem assinatura registrada.';
  end if;

  update public.clinic_subscriptions
     set commercial_status = _commercial,
         next_due_on = case
           when _action = 'confirmar_pagamento' then coalesce(next_due_on, current_date + 30)
           else next_due_on end
   where clinic_id = _clinic_id
  returning * into _sub;

  if _atual is distinct from _lifecycle then
    update public.clinics
       set lifecycle_status = _lifecycle,
           status_changed_at = now(),
           status_changed_by = auth.uid(),
           status_reason = _reason_txt,
           updated_at = now()
     where id = _clinic_id;

    insert into public.platform_clinic_events (clinic_id, from_status, to_status, reason, actor, request_id)
    values (_clinic_id, _atual, _lifecycle, _reason_txt, auth.uid(), gen_random_uuid());
  end if;

  insert into public.platform_subscription_events
    (clinic_id, plan_id, action, before, after, reason, actor, request_id)
  values (_clinic_id, _sub.plan_id, _action, _antes, to_jsonb(_sub), _reason_txt, auth.uid(), _request_id);

  return jsonb_build_object('changed', true, 'commercial_status', _commercial, 'lifecycle_status', _lifecycle);
end $$;
revoke all on function public.platform_commercial_action(uuid, text, uuid, text) from public, anon;
grant execute on function public.platform_commercial_action(uuid, text, uuid, text) to authenticated;

-- 8. Leituras comerciais com valor calculado --------------------------------

create or replace function public.clinic_commercial_snapshot(_clinic_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'subscription', (select to_jsonb(s) from public.clinic_subscriptions s where s.clinic_id = _clinic_id),
    'plan', (select to_jsonb(p) from public.clinic_subscriptions s join public.platform_plans p on p.id = s.plan_id
              where s.clinic_id = _clinic_id),
    'monthly_total_cents', (select public.commercial_monthly_total_cents(s.plan_id, s.contracted_modules)
                              from public.clinic_subscriptions s where s.clinic_id = _clinic_id),
    'coupon', (select jsonb_build_object('code', cc.code, 'discount_percent', cc.discount_percent,
                                         'benefit_ends_on', s.benefit_ends_on)
                 from public.clinic_subscriptions s
                 join public.commercial_coupons cc on cc.id = s.coupon_id
                where s.clinic_id = _clinic_id),
    'usage', jsonb_build_object(
      'modules_active', (select count(*) from public.clinic_modules m where m.clinic_id = _clinic_id and m.active),
      'users_active', (select count(*) from public.clinic_members u where u.clinic_id = _clinic_id and u.active),
      'invites_pending', (select count(*) from public.clinic_invites i where i.clinic_id = _clinic_id
        and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
    ))
$$;
revoke all on function public.clinic_commercial_snapshot(uuid) from public, anon, authenticated;

create or replace function public.clinic_subscription_overview(_clinic_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare snap jsonb;
begin
  if not exists (
    select 1 from public.clinic_members m
    where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active and m.role in ('owner','admin')
  ) then
    raise exception 'Somente o proprietário ou o administrador da clínica pode consultar o plano.';
  end if;
  snap := public.clinic_commercial_snapshot(_clinic_id);
  return jsonb_build_object(
    'subscription', case when snap->'subscription' is null or snap->'subscription' = 'null'::jsonb then null else jsonb_build_object(
      'plan_id', snap#>>'{subscription,plan_id}',
      'commercial_status', snap#>>'{subscription,commercial_status}',
      'started_on', snap#>>'{subscription,started_on}',
      'trial_ends_on', snap#>>'{subscription,trial_ends_on}',
      'next_due_on', snap#>>'{subscription,next_due_on}',
      'benefit_ends_on', snap#>>'{subscription,benefit_ends_on}',
      'contracted_modules', (snap#>>'{subscription,contracted_modules}')::int,
      'module_limit', (snap#>>'{subscription,module_limit}')::int,
      'user_limit', (snap#>>'{subscription,user_limit}')::int) end,
    'plan', case when snap->'plan' is null or snap->'plan' = 'null'::jsonb then null else jsonb_build_object(
      'name', snap#>>'{plan,name}', 'description', snap#>>'{plan,description}',
      'monthly_price_cents', (snap#>>'{plan,monthly_price_cents}')::int,
      'extra_module_price_cents', (snap#>>'{plan,extra_module_price_cents}')::int) end,
    'monthly_total_cents', snap->'monthly_total_cents',
    'coupon', snap->'coupon',
    'usage', snap->'usage');
end $$;
revoke all on function public.clinic_subscription_overview(uuid) from public, anon;
grant execute on function public.clinic_subscription_overview(uuid) to authenticated;

create or replace function public.platform_list_clinics(
  _search text default null,
  _status text default null,
  _page integer default 1,
  _page_size integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
DECLARE
  v_size integer := least(greatest(coalesce(_page_size, 20), 1), 50);
  v_page integer := greatest(coalesce(_page, 1), 1);
  v_total integer;
  v_rows jsonb;
  v_q text := nullif(btrim(coalesce(_search, '')), '');
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso restrito à administração da plataforma.';
  END IF;
  IF _status IS NOT NULL AND _status NOT IN ('teste','ativa','suspensa','cancelada') THEN
    RAISE EXCEPTION 'Situação inválida.';
  END IF;

  SELECT count(*) INTO v_total
    FROM public.clinics c
   WHERE (v_q IS NULL OR c.name ILIKE '%' || v_q || '%')
     AND (_status IS NULL OR c.lifecycle_status = _status);

  SELECT coalesce(jsonb_agg(r ORDER BY r->>'created_at' DESC), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT jsonb_build_object(
             'id', c.id,
             'name', c.name,
             'lifecycle_status', c.lifecycle_status,
             'created_at', c.created_at,
             'status_changed_at', c.status_changed_at,
             'owner_email', (
               SELECT u.email FROM public.clinic_members m
                 JOIN auth.users u ON u.id = m.user_id
                WHERE m.clinic_id = c.id AND m.role = 'owner' AND m.active
                ORDER BY m.created_at LIMIT 1),
             'plan_name', (SELECT p.name FROM public.clinic_subscriptions s
                             JOIN public.platform_plans p ON p.id = s.plan_id
                            WHERE s.clinic_id = c.id),
             'commercial_status', (SELECT s.commercial_status FROM public.clinic_subscriptions s
                                    WHERE s.clinic_id = c.id),
             'next_due_on', (SELECT s.next_due_on FROM public.clinic_subscriptions s WHERE s.clinic_id = c.id),
             'monthly_total_cents', (SELECT public.commercial_monthly_total_cents(s.plan_id, s.contracted_modules)
                                       FROM public.clinic_subscriptions s WHERE s.clinic_id = c.id),
             'modules_total', (SELECT count(*) FROM public.clinic_modules cm WHERE cm.clinic_id = c.id),
             'modules_active', (SELECT count(*) FROM public.clinic_modules cm WHERE cm.clinic_id = c.id AND cm.active),
             'members_active', (SELECT count(*) FROM public.clinic_members m WHERE m.clinic_id = c.id AND m.active)
           ) AS r
      FROM public.clinics c
     WHERE (v_q IS NULL OR c.name ILIKE '%' || v_q || '%')
       AND (_status IS NULL OR c.lifecycle_status = _status)
     ORDER BY c.created_at DESC
     LIMIT v_size OFFSET (v_page - 1) * v_size
  ) s;

  RETURN jsonb_build_object('total', v_total, 'page', v_page, 'page_size', v_size, 'rows', v_rows);
END $$;
revoke all on function public.platform_list_clinics(text, text, integer, integer) from public, anon;
grant execute on function public.platform_list_clinics(text, text, integer, integer) to authenticated;