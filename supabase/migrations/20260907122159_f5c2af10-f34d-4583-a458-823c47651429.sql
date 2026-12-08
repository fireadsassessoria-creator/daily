-- ============ 6B.2 — gestão comercial manual ============

create table if not exists public.platform_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  monthly_price_cents integer check (monthly_price_cents is null or monthly_price_cents >= 0),
  included_modules integer not null default 1 check (included_modules > 0),
  included_users integer not null default 15 check (included_users > 0),
  trial_days integer not null default 30 check (trial_days >= 0),
  extra_module_price_cents integer check (extra_module_price_cents is null or extra_module_price_cents >= 0),
  extra_user_price_cents integer check (extra_user_price_cents is null or extra_user_price_cents >= 0),
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists platform_plans_one_default on public.platform_plans (is_default) where is_default;
alter table public.platform_plans enable row level security;
revoke all on public.platform_plans from anon, authenticated;
grant all on public.platform_plans to service_role;

create table if not exists public.clinic_subscriptions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null unique references public.clinics(id) on delete cascade,
  plan_id uuid not null references public.platform_plans(id),
  commercial_status text not null default 'teste'
    check (commercial_status in ('teste','ativa','pagamento_pendente','suspensa','cancelada')),
  started_on date not null default current_date,
  trial_ends_on date,
  next_due_on date,
  module_limit integer not null check (module_limit > 0),
  user_limit integer not null check (user_limit > 0),
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.clinic_subscriptions enable row level security;
revoke all on public.clinic_subscriptions from anon, authenticated;
grant all on public.clinic_subscriptions to service_role;

create table if not exists public.platform_subscription_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references public.clinics(id) on delete cascade,
  plan_id uuid references public.platform_plans(id),
  action text not null,
  before jsonb,
  after jsonb,
  reason text,
  actor uuid,
  request_id uuid,
  created_at timestamptz not null default now()
);
alter table public.platform_subscription_events enable row level security;
revoke all on public.platform_subscription_events from anon, authenticated;
grant all on public.platform_subscription_events to service_role;

create or replace function public.forbid_subscription_event_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Histórico comercial não pode ser alterado nem apagado.';
end $$;
drop trigger if exists trg_forbid_subscription_event_change on public.platform_subscription_events;
create trigger trg_forbid_subscription_event_change
  before update or delete on public.platform_subscription_events
  for each row execute function public.forbid_subscription_event_change();

drop trigger if exists set_updated_at_platform_plans on public.platform_plans;
create trigger set_updated_at_platform_plans before update on public.platform_plans
  for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at_clinic_subscriptions on public.clinic_subscriptions;
create trigger set_updated_at_clinic_subscriptions before update on public.clinic_subscriptions
  for each row execute function public.set_updated_at();

-- Plano piloto interno (compatibilidade), sem preço definido
insert into public.platform_plans (name, description, included_modules, included_users, trial_days, is_default, active)
select 'Plano piloto', 'Plano interno de compatibilidade das clínicas existentes.', 1, 15, 30, true, true
where not exists (select 1 from public.platform_plans where name = 'Plano piloto');

-- ============ limites ============

create or replace function public.clinic_module_limit(_clinic_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select s.module_limit from public.clinic_subscriptions s where s.clinic_id = _clinic_id), 2147483647)
$$;

create or replace function public.clinic_user_limit(_clinic_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select s.user_limit from public.clinic_subscriptions s where s.clinic_id = _clinic_id), 2147483647)
$$;

revoke all on function public.clinic_module_limit(uuid) from public, anon, authenticated;
revoke all on function public.clinic_user_limit(uuid) from public, anon, authenticated;

create or replace function public.enforce_module_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare lim integer; usados integer;
begin
  if new.active and (tg_op = 'INSERT' or not old.active) then
    lim := public.clinic_module_limit(new.clinic_id);
    select count(*) into usados from public.clinic_modules m
      where m.clinic_id = new.clinic_id and m.active and m.id <> new.id;
    if usados >= lim then
      raise exception 'Limite de módulos do plano atingido (% ativos). Ajuste o plano com a administração da plataforma para ativar outro módulo.', lim;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_module_limit on public.clinic_modules;
create trigger trg_enforce_module_limit before insert or update on public.clinic_modules
  for each row execute function public.enforce_module_limit();

create or replace function public.enforce_member_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare lim integer; usados integer;
begin
  if new.active and (tg_op = 'INSERT' or not old.active) then
    lim := public.clinic_user_limit(new.clinic_id);
    select count(*) into usados from public.clinic_members m
      where m.clinic_id = new.clinic_id and m.active and m.id <> new.id;
    if usados >= lim then
      raise exception 'Limite de usuários do plano atingido (% ativos). Ajuste o plano com a administração da plataforma para liberar novos acessos.', lim;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_member_limit on public.clinic_members;
create trigger trg_enforce_member_limit before insert or update on public.clinic_members
  for each row execute function public.enforce_member_limit();

create or replace function public.enforce_invite_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare lim integer; usados integer;
begin
  lim := public.clinic_user_limit(new.clinic_id);
  select (select count(*) from public.clinic_members m where m.clinic_id = new.clinic_id and m.active)
       + (select count(*) from public.clinic_invites i
            where i.clinic_id = new.clinic_id and i.accepted_at is null and i.revoked_at is null
              and i.expires_at > now())
    into usados;
  if usados >= lim then
    raise exception 'Limite de usuários do plano atingido (% ativos, incluindo convites pendentes). Ajuste o plano com a administração da plataforma antes de convidar mais pessoas.', lim;
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_invite_limit on public.clinic_invites;
create trigger trg_enforce_invite_limit before insert on public.clinic_invites
  for each row execute function public.enforce_invite_limit();

-- ============ assinatura das clínicas ============

create or replace function public.ensure_clinic_subscription()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.platform_plans%rowtype;
begin
  select * into p from public.platform_plans where is_default and active limit 1;
  if not found then return new; end if;
  insert into public.clinic_subscriptions (clinic_id, plan_id, commercial_status, started_on, trial_ends_on, module_limit, user_limit)
  values (new.id, p.id, 'teste', current_date, current_date + p.trial_days, p.included_modules, p.included_users)
  on conflict (clinic_id) do nothing;
  insert into public.platform_subscription_events (clinic_id, plan_id, action, after)
  values (new.id, p.id, 'assinatura_criada',
          jsonb_build_object('plan', p.name, 'module_limit', p.included_modules, 'user_limit', p.included_users));
  return new;
end $$;
drop trigger if exists trg_ensure_clinic_subscription on public.clinics;
create trigger trg_ensure_clinic_subscription after insert on public.clinics
  for each row execute function public.ensure_clinic_subscription();

-- Backfill: clínicas existentes nunca perdem capacidade atual
insert into public.clinic_subscriptions (clinic_id, plan_id, commercial_status, started_on, trial_ends_on, module_limit, user_limit)
select c.id, p.id,
       case when c.lifecycle_status = 'ativa' then 'ativa' else 'teste' end,
       c.created_at::date,
       c.created_at::date + p.trial_days,
       greatest(p.included_modules, coalesce((select count(*) from public.clinic_modules m where m.clinic_id = c.id and m.active), 0), 1),
       greatest(p.included_users, coalesce((select count(*) from public.clinic_members u where u.clinic_id = c.id and u.active), 0), 1)
from public.clinics c
cross join lateral (select * from public.platform_plans where is_default limit 1) p
where not exists (select 1 from public.clinic_subscriptions s where s.clinic_id = c.id);

-- ============ RPCs da plataforma ============

create or replace function public.platform_list_plans()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Acesso restrito à administração da plataforma.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(p) order by p.active desc, p.name) from public.platform_plans p), '[]'::jsonb);
end $$;

create or replace function public.platform_save_plan(
  _name text,
  _plan_id uuid default null,
  _description text default null,
  _monthly_price_cents integer default null,
  _included_modules integer default 1,
  _included_users integer default 15,
  _trial_days integer default 30,
  _extra_module_price_cents integer default null,
  _extra_user_price_cents integer default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.platform_plans%rowtype; antes jsonb;
begin
  if not public.is_platform_admin() then raise exception 'Acesso restrito à administração da plataforma.'; end if;
  if coalesce(btrim(_name), '') = '' then raise exception 'Informe o nome do plano.'; end if;
  if _included_modules < 1 or _included_users < 1 or _trial_days < 0 then
    raise exception 'Módulos e usuários incluídos devem ser ao menos 1 e os dias de teste não podem ser negativos.';
  end if;
  if _plan_id is null then
    insert into public.platform_plans (name, description, monthly_price_cents, included_modules, included_users,
      trial_days, extra_module_price_cents, extra_user_price_cents)
    values (btrim(_name), nullif(btrim(coalesce(_description,'')),''), _monthly_price_cents, _included_modules,
      _included_users, _trial_days, _extra_module_price_cents, _extra_user_price_cents)
    returning * into v;
    insert into public.platform_subscription_events (plan_id, action, after, actor)
    values (v.id, 'plano_criado', to_jsonb(v), auth.uid());
  else
    select to_jsonb(p) into antes from public.platform_plans p where p.id = _plan_id;
    if antes is null then raise exception 'Plano não encontrado.'; end if;
    update public.platform_plans set
      name = btrim(_name),
      description = nullif(btrim(coalesce(_description,'')),''),
      monthly_price_cents = _monthly_price_cents,
      included_modules = _included_modules,
      included_users = _included_users,
      trial_days = _trial_days,
      extra_module_price_cents = _extra_module_price_cents,
      extra_user_price_cents = _extra_user_price_cents
    where id = _plan_id returning * into v;
    insert into public.platform_subscription_events (plan_id, action, before, after, actor)
    values (v.id, 'plano_editado', antes, to_jsonb(v), auth.uid());
  end if;
  return to_jsonb(v);
end $$;

create or replace function public.platform_set_plan_active(_plan_id uuid, _active boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.platform_plans%rowtype; antes jsonb;
begin
  if not public.is_platform_admin() then raise exception 'Acesso restrito à administração da plataforma.'; end if;
  select to_jsonb(p) into antes from public.platform_plans p where p.id = _plan_id;
  if antes is null then raise exception 'Plano não encontrado.'; end if;
  if not _active and (antes->>'is_default')::boolean then
    raise exception 'O plano padrão não pode ser inativado.';
  end if;
  update public.platform_plans set active = _active where id = _plan_id returning * into v;
  insert into public.platform_subscription_events (plan_id, action, before, after, actor)
  values (v.id, case when _active then 'plano_reativado' else 'plano_inativado' end, antes, to_jsonb(v), auth.uid());
  return to_jsonb(v);
end $$;

create or replace function public.clinic_commercial_snapshot(_clinic_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'subscription', (select to_jsonb(s) from public.clinic_subscriptions s where s.clinic_id = _clinic_id),
    'plan', (select to_jsonb(p) from public.clinic_subscriptions s join public.platform_plans p on p.id = s.plan_id
              where s.clinic_id = _clinic_id),
    'usage', jsonb_build_object(
      'modules_active', (select count(*) from public.clinic_modules m where m.clinic_id = _clinic_id and m.active),
      'users_active', (select count(*) from public.clinic_members u where u.clinic_id = _clinic_id and u.active),
      'invites_pending', (select count(*) from public.clinic_invites i where i.clinic_id = _clinic_id
        and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
    ))
$$;
revoke all on function public.clinic_commercial_snapshot(uuid) from public, anon, authenticated;

create or replace function public.platform_get_subscription(_clinic_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if not public.is_platform_admin() then raise exception 'Acesso restrito à administração da plataforma.'; end if;
  res := public.clinic_commercial_snapshot(_clinic_id);
  return res
    || jsonb_build_object(
      'plans', coalesce((select jsonb_agg(to_jsonb(p) order by p.name) from public.platform_plans p where p.active), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(jsonb_build_object(
            'id', e.id, 'action', e.action, 'reason', e.reason, 'created_at', e.created_at,
            'before', e.before, 'after', e.after,
            'actor_email', (select u.email from auth.users u where u.id = e.actor))
          order by e.created_at desc)
        from (select * from public.platform_subscription_events ev
              where ev.clinic_id = _clinic_id order by ev.created_at desc limit 30) e), '[]'::jsonb));
end $$;

create or replace function public.platform_update_subscription(
  _clinic_id uuid,
  _plan_id uuid,
  _commercial_status text,
  _module_limit integer,
  _user_limit integer,
  _request_id uuid,
  _trial_ends_on date default null,
  _next_due_on date default null,
  _admin_notes text default null,
  _reason text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare antes jsonb; v public.clinic_subscriptions%rowtype;
begin
  if not public.is_platform_admin() then raise exception 'Acesso restrito à administração da plataforma.'; end if;
  if _request_id is null then raise exception 'request_id é obrigatório.'; end if;
  if exists (select 1 from public.platform_subscription_events e where e.request_id = _request_id) then
    return jsonb_build_object('changed', false, 'subscription',
      (select to_jsonb(s) from public.clinic_subscriptions s where s.clinic_id = _clinic_id));
  end if;
  if _module_limit is null or _module_limit < 1 or _user_limit is null or _user_limit < 1 then
    raise exception 'Os limites de módulos e usuários devem ser ao menos 1.';
  end if;
  if _commercial_status not in ('teste','ativa','pagamento_pendente','suspensa','cancelada') then
    raise exception 'Estado comercial inválido.';
  end if;
  if not exists (select 1 from public.platform_plans p where p.id = _plan_id) then
    raise exception 'Plano não encontrado.';
  end if;
  select to_jsonb(s) into antes from public.clinic_subscriptions s where s.clinic_id = _clinic_id for update;
  if antes is null then
    insert into public.clinic_subscriptions (clinic_id, plan_id, commercial_status, module_limit, user_limit,
      trial_ends_on, next_due_on, admin_notes)
    values (_clinic_id, _plan_id, _commercial_status, _module_limit, _user_limit, _trial_ends_on, _next_due_on,
      nullif(btrim(coalesce(_admin_notes,'')),''))
    returning * into v;
  else
    update public.clinic_subscriptions set
      plan_id = _plan_id,
      commercial_status = _commercial_status,
      module_limit = _module_limit,
      user_limit = _user_limit,
      trial_ends_on = _trial_ends_on,
      next_due_on = _next_due_on,
      admin_notes = nullif(btrim(coalesce(_admin_notes,'')),'')
    where clinic_id = _clinic_id returning * into v;
  end if;
  insert into public.platform_subscription_events (clinic_id, plan_id, action, before, after, reason, actor, request_id)
  values (_clinic_id, _plan_id, 'assinatura_alterada', antes, to_jsonb(v),
          nullif(btrim(coalesce(_reason,'')),''), auth.uid(), _request_id);
  return jsonb_build_object('changed', true, 'subscription', to_jsonb(v));
end $$;

-- Consulta da própria clínica (proprietário/administrador)
create or replace function public.clinic_subscription_overview(_clinic_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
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
    'subscription', snap->'subscription',
    'plan', case when snap->'plan' is null or snap->'plan' = 'null'::jsonb then null else jsonb_build_object(
      'name', snap#>>'{plan,name}', 'description', snap#>>'{plan,description}') end,
    'usage', snap->'usage');
end $$;

revoke all on function public.platform_list_plans() from public, anon;
revoke all on function public.platform_save_plan(text, uuid, text, integer, integer, integer, integer, integer, integer) from public, anon;
revoke all on function public.platform_set_plan_active(uuid, boolean) from public, anon;
revoke all on function public.platform_get_subscription(uuid) from public, anon;
revoke all on function public.platform_update_subscription(uuid, uuid, text, integer, integer, uuid, date, date, text, text) from public, anon;
revoke all on function public.clinic_subscription_overview(uuid) from public, anon;

grant execute on function public.platform_list_plans() to authenticated;
grant execute on function public.platform_save_plan(text, uuid, text, integer, integer, integer, integer, integer, integer) to authenticated;
grant execute on function public.platform_set_plan_active(uuid, boolean) to authenticated;
grant execute on function public.platform_get_subscription(uuid) to authenticated;
grant execute on function public.platform_update_subscription(uuid, uuid, text, integer, integer, uuid, date, date, text, text) to authenticated;
grant execute on function public.clinic_subscription_overview(uuid) to authenticated;
