create table if not exists public.patient_authorization_items (
  id uuid primary key default gen_random_uuid(),
  authorization_id uuid not null references public.patient_authorizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  specialty_id uuid references public.specialties(id),
  total_sessions integer not null check (total_sessions > 0),
  prior_used_sessions integer not null default 0 check (prior_used_sessions >= 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pai_prior_le_total check (prior_used_sessions <= total_sessions)
);
create unique index if not exists pai_auth_spec_uq on public.patient_authorization_items (authorization_id, coalesce(specialty_id, '00000000-0000-0000-0000-000000000000'::uuid));
grant select on public.patient_authorization_items to authenticated;
grant all on public.patient_authorization_items to service_role;
alter table public.patient_authorization_items enable row level security;
create policy pai_select on public.patient_authorization_items for select to authenticated
  using (exists (select 1 from public.patient_authorizations pa where pa.id = authorization_id
                 and public.can_see_patient_row(pa.clinic_id, pa.module_id, pa.patient_id)));
create trigger pai_updated_at before update on public.patient_authorization_items
  for each row execute function public.set_updated_at();

insert into public.patient_authorization_items (authorization_id, clinic_id, specialty_id, total_sessions, prior_used_sessions, unit_price_cents)
select pa.id, pa.clinic_id, pa.specialty_id, pa.total_sessions, pa.prior_used_sessions, pa.unit_price_cents
  from public.patient_authorizations pa
 where not exists (select 1 from public.patient_authorization_items i where i.authorization_id = pa.id);

alter table public.charges add column if not exists authorization_item_id uuid references public.patient_authorization_items(id);
create index if not exists charges_authorization_item_idx on public.charges (authorization_item_id);
update public.charges c set authorization_item_id = i.id
  from public.patient_authorization_items i
 where i.authorization_id = c.authorization_id and c.authorization_item_id is null;

create or replace function public.authorization_item_used_sessions(_item_id uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select coalesce((select prior_used_sessions from public.patient_authorization_items where id = _item_id), 0)
       + (select count(*)::int from public.charges c
           left join public.appointments a on a.id = c.appointment_id
          where c.authorization_item_id = _item_id and c.status = 'ativa'
            and coalesce(a.status, '') not in ('cancelado','faltou'));
$$;
revoke all on function public.authorization_item_used_sessions(uuid) from public, anon, authenticated;

-- Vínculo automático: escolhe a especialidade da guia compatível com o profissional do atendimento
create or replace function public.link_charge_authorization()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _d date; _prof uuid; _item uuid; _auth uuid;
begin
  if new.payer <> 'convenio' or new.patient_plan_id is null then
    new.authorization_id := null; new.authorization_item_id := null; return new;
  end if;
  if new.authorization_item_id is not null then
    select i.authorization_id into _auth from public.patient_authorization_items i
      join public.patient_authorizations pa on pa.id = i.authorization_id
     where i.id = new.authorization_item_id and pa.patient_plan_id = new.patient_plan_id;
    if _auth is not null then new.authorization_id := _auth; return new; end if;
    new.authorization_item_id := null;
  end if;
  select (a.starts_at at time zone public.clinic_timezone(new.clinic_id))::date, a.professional_id
    into _d, _prof from public.appointments a where a.id = new.appointment_id;
  _d := coalesce(_d, new.due_date);
  select i.id, i.authorization_id into _item, _auth
    from public.patient_authorization_items i
    join public.patient_authorizations pa on pa.id = i.authorization_id
   where pa.patient_plan_id = new.patient_plan_id and pa.status = 'ativa'
     and (new.authorization_id is null or pa.id = new.authorization_id)
     and _d between pa.valid_from and pa.valid_until
     and public.authorization_item_used_sessions(i.id) < i.total_sessions
     and (i.specialty_id is null or _prof is null or exists (
           select 1 from public.professional_specialties ps
            where ps.professional_id = _prof and ps.specialty_id = i.specialty_id))
   order by (i.specialty_id is null), pa.valid_until, pa.created_at, i.created_at limit 1;
  new.authorization_item_id := _item;
  new.authorization_id := _auth;
  return new;
end $$;
revoke all on function public.link_charge_authorization() from public, anon, authenticated;
drop trigger if exists charges_link_authorization on public.charges;
create trigger charges_link_authorization before insert or update of payer, patient_plan_id, authorization_id, authorization_item_id on public.charges
  for each row execute function public.link_charge_authorization();

create or replace function public.save_patient_authorization_items(
  _patient_plan_id uuid, _number text, _valid_from date, _valid_until date, _items jsonb,
  _notes text default null, _status text default 'ativa', _id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _pp public.patient_plans%rowtype; _r uuid; _it jsonb; _iid uuid; _spec uuid; _tot int; _prior int; _price int;
  _keep uuid[] := '{}'; _sum_t int := 0; _sum_p int := 0; _sum_v bigint := 0; _used int;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _pp from public.patient_plans where id = _patient_plan_id;
  if _pp.id is null or not public.can_see_patient_row(_pp.clinic_id, _pp.module_id, _pp.patient_id) then
    raise exception 'Convênio do paciente não encontrado';
  end if;
  if not (public.has_module_perm(_pp.clinic_id, _pp.module_id, 'pacientes.editar')
          or public.has_module_perm(_pp.clinic_id, _pp.module_id, 'pacientes.criar')) then
    raise exception 'Sem permissão para gerenciar autorizações neste módulo';
  end if;
  if btrim(coalesce(_number,'')) = '' then raise exception 'Informe o número da autorização'; end if;
  if _valid_from is null or _valid_until is null or _valid_until < _valid_from then raise exception 'Vigência inválida'; end if;
  if _status not in ('ativa','cancelada') then raise exception 'Situação inválida'; end if;
  if jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then raise exception 'Informe ao menos uma especialidade'; end if;
  for _it in select * from jsonb_array_elements(_items) loop
    _spec := nullif(_it->>'specialty_id','')::uuid;
    _tot := coalesce((_it->>'total_sessions')::int, 0);
    _prior := coalesce((_it->>'prior_used_sessions')::int, 0);
    _price := coalesce((_it->>'unit_price_cents')::int, -1);
    if _tot <= 0 then raise exception 'Informe as sessões liberadas de cada especialidade'; end if;
    if _prior < 0 or _prior > _tot then raise exception 'Sessões já realizadas não podem passar do total liberado'; end if;
    if _price < 0 then raise exception 'Valor por sessão inválido'; end if;
    if _spec is not null and not exists (select 1 from public.specialties s where s.id = _spec and s.clinic_id = _pp.clinic_id and s.module_id = _pp.module_id) then
      raise exception 'Especialidade inválida';
    end if;
    _sum_t := _sum_t + _tot; _sum_p := _sum_p + _prior; _sum_v := _sum_v + _tot::bigint * _price;
  end loop;

  if _id is null then
    insert into public.patient_authorizations (clinic_id, module_id, patient_id, patient_plan_id, plan_id, specialty_id,
      number, valid_from, valid_until, total_sessions, prior_used_sessions, unit_price_cents, status, notes, created_by)
    values (_pp.clinic_id, _pp.module_id, _pp.patient_id, _pp.id, _pp.plan_id, null, btrim(_number),
      _valid_from, _valid_until, _sum_t, _sum_p, (_sum_v / _sum_t)::int, _status,
      nullif(btrim(coalesce(_notes,'')),''), auth.uid())
    returning id into _r;
  else
    if not exists (select 1 from public.patient_authorizations where id = _id and patient_plan_id = _pp.id) then
      raise exception 'Autorização não encontrada';
    end if;
    _r := _id;
  end if;

  for _it in select * from jsonb_array_elements(_items) loop
    _iid := nullif(_it->>'id','')::uuid;
    _spec := nullif(_it->>'specialty_id','')::uuid;
    _tot := (_it->>'total_sessions')::int;
    _prior := coalesce((_it->>'prior_used_sessions')::int, 0);
    _price := (_it->>'unit_price_cents')::int;
    if _iid is not null and exists (select 1 from public.patient_authorization_items where id = _iid and authorization_id = _r) then
      _used := public.authorization_item_used_sessions(_iid) - (select prior_used_sessions from public.patient_authorization_items where id = _iid);
      if _prior + _used > _tot then raise exception 'O total liberado não pode ficar abaixo das sessões já utilizadas'; end if;
      update public.patient_authorization_items set specialty_id = _spec, total_sessions = _tot,
        prior_used_sessions = _prior, unit_price_cents = _price where id = _iid;
    else
      insert into public.patient_authorization_items (authorization_id, clinic_id, specialty_id, total_sessions, prior_used_sessions, unit_price_cents)
      values (_r, _pp.clinic_id, _spec, _tot, _prior, _price) returning id into _iid;
    end if;
    _keep := _keep || _iid;
  end loop;

  if exists (select 1 from public.charges c join public.patient_authorization_items i on i.id = c.authorization_item_id
              where i.authorization_id = _r and not (i.id = any(_keep))) then
    raise exception 'Não é possível remover especialidade com sessões já lançadas';
  end if;
  delete from public.patient_authorization_items where authorization_id = _r and not (id = any(_keep));

  if _id is not null then
    update public.patient_authorizations set number = btrim(_number), specialty_id = null,
      valid_from = _valid_from, valid_until = _valid_until, total_sessions = _sum_t,
      prior_used_sessions = _sum_p, unit_price_cents = (_sum_v / _sum_t)::int,
      status = _status, notes = nullif(btrim(coalesce(_notes,'')),'')
    where id = _r;
  end if;
  return _r;
end $$;
revoke all on function public.save_patient_authorization_items(uuid, text, date, date, jsonb, text, text, uuid) from public, anon;
grant execute on function public.save_patient_authorization_items(uuid, text, date, date, jsonb, text, text, uuid) to authenticated;

drop function if exists public.list_patient_authorizations(uuid);
create function public.list_patient_authorizations(_patient_id uuid)
returns table(id uuid, patient_plan_id uuid, plan_id uuid, plan_name text, specialty_id uuid, specialty_name text,
  number text, valid_from date, valid_until date, total_sessions int, prior_used_sessions int, used_sessions int,
  remaining_sessions int, unit_price_cents int, total_cents bigint, status text, notes text, invoiced_sessions int, items jsonb)
language sql stable security definer set search_path to 'public' as $$
  select pa.id, pa.patient_plan_id, pa.plan_id, bp.name, pa.specialty_id, s.name,
         pa.number, pa.valid_from, pa.valid_until, pa.total_sessions, pa.prior_used_sessions,
         public.authorization_used_sessions(pa.id),
         pa.total_sessions - public.authorization_used_sessions(pa.id),
         pa.unit_price_cents,
         coalesce((select sum(i.total_sessions::bigint * i.unit_price_cents) from public.patient_authorization_items i where i.authorization_id = pa.id),
                  pa.total_sessions::bigint * pa.unit_price_cents),
         pa.status, pa.notes,
         (select count(*)::int from public.charges c where c.authorization_id = pa.id and c.plan_invoice_id is not null and c.status = 'ativa'),
         coalesce((select jsonb_agg(jsonb_build_object(
             'id', i.id, 'specialty_id', i.specialty_id, 'specialty_name', si.name,
             'total_sessions', i.total_sessions, 'prior_used_sessions', i.prior_used_sessions,
             'unit_price_cents', i.unit_price_cents,
             'used_sessions', public.authorization_item_used_sessions(i.id)) order by si.name nulls last)
           from public.patient_authorization_items i left join public.specialties si on si.id = i.specialty_id
          where i.authorization_id = pa.id), '[]'::jsonb)
    from public.patient_authorizations pa
    join public.budget_plans bp on bp.id = pa.plan_id
    left join public.specialties s on s.id = pa.specialty_id
   where pa.patient_id = _patient_id
     and public.can_see_patient_row(pa.clinic_id, pa.module_id, pa.patient_id)
     and (public.has_module_perm(pa.clinic_id, pa.module_id, 'pacientes.ver')
          or public.has_module_perm(pa.clinic_id, pa.module_id, 'financeiro.atendimento_ver'))
   order by (pa.status = 'ativa') desc, pa.valid_until desc;
$$;
revoke all on function public.list_patient_authorizations(uuid) from public, anon;
grant execute on function public.list_patient_authorizations(uuid) to authenticated;