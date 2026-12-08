alter table public.appointments
  add column if not exists specialty_id uuid references public.specialties(id),
  add column if not exists authorization_item_id uuid references public.patient_authorization_items(id);

-- Itens de guia compatíveis (sem checar permissão; uso interno).
create or replace function public.compatible_authorization_items(_patient_id uuid, _module_id uuid, _day date, _specialty_id uuid, _exclude_charge uuid default null)
returns table(item_id uuid, authorization_id uuid, patient_plan_id uuid, used_sessions int, total_sessions int)
language sql stable security definer set search_path to 'public' as $$
  select i.id, pa.id, pa.patient_plan_id,
         public.authorization_item_used_sessions(i.id)
           - (case when _exclude_charge is not null and exists (
                 select 1 from public.charges c left join public.appointments a on a.id = c.appointment_id
                  where c.id = _exclude_charge and c.authorization_item_id = i.id and c.status = 'ativa'
                    and coalesce(a.status,'') not in ('cancelado','faltou')) then 1 else 0 end),
         i.total_sessions
    from public.patient_authorization_items i
    join public.patient_authorizations pa on pa.id = i.authorization_id
    join public.patient_plans pp on pp.id = pa.patient_plan_id
   where pa.patient_id = _patient_id and pa.module_id = _module_id and pa.status = 'ativa'
     and pp.active and _day between pa.valid_from and pa.valid_until
     and _specialty_id is not null and i.specialty_id = _specialty_id
$$;
revoke all on function public.compatible_authorization_items(uuid,uuid,date,uuid,uuid) from public, anon, authenticated;

-- Especialidade efetiva: a escolhida, ou a única do profissional no módulo.
create or replace function public.appointment_effective_specialty(_appointment_id uuid)
returns uuid language sql stable security definer set search_path to 'public' as $$
  select coalesce(a.specialty_id, (
    select case when count(*) = 1 then (array_agg(ps.specialty_id))[1] end
      from public.professional_specialties ps join public.specialties s on s.id = ps.specialty_id
     where ps.professional_id = a.professional_id and s.module_id = a.module_id))
  from public.appointments a where a.id = _appointment_id
$$;
revoke all on function public.appointment_effective_specialty(uuid) from public, anon, authenticated;

-- Valida especialidade e guia gravadas no agendamento.
create or replace function public.guard_appointment_authorization()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _n int; _only uuid; _d date; _ok boolean; _mudou boolean;
begin
  select count(*), (array_agg(ps.specialty_id))[1] into _n, _only
    from public.professional_specialties ps join public.specialties s on s.id = ps.specialty_id
   where ps.professional_id = new.professional_id and s.module_id = new.module_id;
  if new.specialty_id is null and _n = 1 then new.specialty_id := _only; end if;
  if new.specialty_id is not null and not exists (
       select 1 from public.professional_specialties ps join public.specialties s on s.id = ps.specialty_id
        where ps.professional_id = new.professional_id and ps.specialty_id = new.specialty_id and s.module_id = new.module_id) then
    if tg_op = 'UPDATE' and new.specialty_id is not distinct from old.specialty_id then
      new.specialty_id := case when _n = 1 then _only end;  -- profissional trocado: refaz
    else
      raise exception 'Especialidade não atendida por este profissional neste módulo';
    end if;
  end if;
  if new.authorization_item_id is null then return new; end if;
  _mudou := tg_op = 'INSERT' or new.authorization_item_id is distinct from old.authorization_item_id;
  _d := (new.starts_at at time zone public.clinic_timezone(new.clinic_id))::date;
  select exists (select 1 from public.compatible_authorization_items(new.patient_id, new.module_id, _d, new.specialty_id)
                  where item_id = new.authorization_item_id
                    and (not _mudou or used_sessions < total_sessions)) into _ok;
  if not _ok then
    if _mudou then raise exception 'Guia incompatível com a especialidade, a data ou o saldo deste atendimento'; end if;
    new.authorization_item_id := null;  -- remarcação tornou a guia incompatível
  end if;
  return new;
end $$;
revoke all on function public.guard_appointment_authorization() from public, anon, authenticated;
drop trigger if exists appointments_guard_authorization on public.appointments;
create trigger appointments_guard_authorization before insert or update on public.appointments
  for each row execute function public.guard_appointment_authorization();

-- Cobrança: usa a guia escolhida e revalida; não altera vínculos já existentes.
create or replace function public.link_charge_authorization()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _d date; _spec uuid; _item uuid; _auth uuid; _n int;
begin
  if new.payer <> 'convenio' or new.patient_plan_id is null then
    new.authorization_id := null; new.authorization_item_id := null; return new;
  end if;
  if tg_op = 'UPDATE' and old.payer = 'convenio' and old.authorization_item_id is not null
     and new.patient_plan_id = old.patient_plan_id
     and new.authorization_item_id is not distinct from old.authorization_item_id then
    return new;  -- vínculo já registrado: preservado
  end if;
  select * into _a from public.appointments where id = new.appointment_id;
  if _a.id is null then new.authorization_id := null; new.authorization_item_id := null; return new; end if;
  _d := (_a.starts_at at time zone public.clinic_timezone(_a.clinic_id))::date;
  _spec := public.appointment_effective_specialty(_a.id);
  _item := coalesce(case when tg_op = 'INSERT' or new.authorization_item_id is distinct from old.authorization_item_id
                         then new.authorization_item_id end, _a.authorization_item_id);
  if _item is null then
    if _spec is null then
      if exists (select 1 from public.patient_authorizations pa where pa.patient_plan_id = new.patient_plan_id
                  and pa.status = 'ativa' and _d between pa.valid_from and pa.valid_until) then
        raise exception 'Escolha a especialidade do atendimento antes de lançar a cobrança de convênio';
      end if;
      new.authorization_id := null; new.authorization_item_id := null; return new;
    end if;
    select count(*), (array_agg(item_id))[1] into _n, _item
      from public.compatible_authorization_items(_a.patient_id, _a.module_id, _d, _spec, new.id)
     where patient_plan_id = new.patient_plan_id and used_sessions < total_sessions;
    if _n > 1 then raise exception 'Há mais de uma guia compatível: escolha a guia no agendamento'; end if;
    if _n = 0 then new.authorization_id := null; new.authorization_item_id := null; return new; end if;
  end if;
  perform 1 from public.patient_authorization_items where id = _item for update;
  select authorization_id into _auth
    from public.compatible_authorization_items(_a.patient_id, _a.module_id, _d, _spec, new.id)
   where item_id = _item and patient_plan_id = new.patient_plan_id and used_sessions < total_sessions;
  if _auth is null then
    raise exception 'Guia incompatível com o convênio, a especialidade, a vigência ou o saldo deste atendimento';
  end if;
  new.authorization_item_id := _item; new.authorization_id := _auth;
  return new;
end $$;
revoke all on function public.link_charge_authorization() from public, anon, authenticated;

-- Opções de guia para a tela (mesma regra da cobrança).
create or replace function public.list_appointment_authorization_options(_patient_id uuid, _module_id uuid, _day date, _specialty_id uuid, _appointment_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _clinic uuid; _charge uuid;
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  select clinic_id into _clinic from public.patients where id = _patient_id;
  if _clinic is null or not public.can_see_patient_row(_clinic, _module_id, _patient_id) then return '[]'::jsonb; end if;
  if _appointment_id is not null then
    select id into _charge from public.charges where appointment_id = _appointment_id and status = 'ativa' limit 1;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'item_id', c.item_id, 'authorization_id', c.authorization_id, 'number', pa.number,
      'plan_name', bp.name, 'specialty_name', s.name, 'valid_until', pa.valid_until,
      'used_sessions', c.used_sessions, 'total_sessions', c.total_sessions,
      'remaining_sessions', c.total_sessions - c.used_sessions) order by pa.valid_until, pa.number)
    from public.compatible_authorization_items(_patient_id, _module_id, _day, _specialty_id, _charge) c
    join public.patient_authorizations pa on pa.id = c.authorization_id
    left join public.budget_plans bp on bp.id = pa.plan_id
    left join public.patient_authorization_items i on i.id = c.item_id
    left join public.specialties s on s.id = i.specialty_id
   where c.used_sessions < c.total_sessions), '[]'::jsonb);
end $$;
revoke all on function public.list_appointment_authorization_options(uuid,uuid,date,uuid,uuid) from public, anon;
grant execute on function public.list_appointment_authorization_options(uuid,uuid,date,uuid,uuid) to authenticated;

-- Grava especialidade e guia do agendamento (não consome sessão).
create or replace function public.set_appointment_authorization(_appointment_id uuid, _specialty_id uuid, _item_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _c public.charges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not (public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.editar')
          or public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.criar')) then
    raise exception 'Sem permissão para alterar este agendamento';
  end if;
  select * into _c from public.charges where appointment_id = _a.id and status = 'ativa' and payer = 'convenio' limit 1;
  if _c.id is not null and _c.authorization_item_id is not null
     and (_item_id is distinct from _c.authorization_item_id or _specialty_id is distinct from _a.specialty_id) then
    raise exception 'A cobrança de convênio já descontou sessão desta guia; cancele a cobrança para trocar';
  end if;
  update public.appointments set specialty_id = _specialty_id, authorization_item_id = _item_id where id = _a.id;
  if _c.id is not null and _c.authorization_item_id is null and _item_id is not null then
    update public.charges set authorization_item_id = _item_id where id = _c.id;
  end if;
end $$;
revoke all on function public.set_appointment_authorization(uuid,uuid,uuid) from public, anon;
grant execute on function public.set_appointment_authorization(uuid,uuid,uuid) to authenticated;

-- Aviso do painel: item da cobrança, senão o escolhido no agendamento.
create or replace function public.get_appointment_authorization(_appointment_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _charge uuid; _item uuid; _linked boolean := false;
  _i public.patient_authorization_items%rowtype; _pa public.patient_authorizations%rowtype;
  _used int; _ord int; _plan text; _spec text;
begin
  if auth.uid() is null then return null; end if;
  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or not public.can_see_patient_row(_a.clinic_id, _a.module_id, _a.patient_id) then return null; end if;
  select c.id, c.authorization_item_id into _charge, _item from public.charges c
   where c.appointment_id = _a.id and c.status = 'ativa' and c.payer = 'convenio' limit 1;
  if _item is not null then _linked := true; else _item := _a.authorization_item_id; end if;
  if _item is null then
    return jsonb_build_object('has_charge', _charge is not null, 'specialty_id', _a.specialty_id,
      'effective_specialty_id', public.appointment_effective_specialty(_a.id));
  end if;
  select * into _i from public.patient_authorization_items where id = _item;
  select * into _pa from public.patient_authorizations where id = _i.authorization_id;
  select name into _plan from public.budget_plans where id = _pa.plan_id;
  select name into _spec from public.specialties where id = _i.specialty_id;
  _used := public.authorization_item_used_sessions(_item);
  if _linked and coalesce(_a.status,'') not in ('cancelado','faltou') then
    select _i.prior_used_sessions + count(*)::int into _ord from public.charges c
      left join public.appointments a2 on a2.id = c.appointment_id
     where c.authorization_item_id = _item and c.status = 'ativa' and coalesce(a2.status,'') not in ('cancelado','faltou')
       and (coalesce(a2.starts_at, c.created_at), c.id) <= (_a.starts_at, _charge);
  end if;
  return jsonb_build_object('id', _pa.id, 'item_id', _item, 'number', _pa.number, 'plan_name', _plan,
    'specialty_name', _spec, 'linked', _linked, 'has_charge', _charge is not null, 'session_number', _ord,
    'total_sessions', _i.total_sessions, 'used_sessions', _used, 'remaining_sessions', _i.total_sessions - _used,
    'valid_from', _pa.valid_from, 'valid_until', _pa.valid_until,
    'specialty_id', _a.specialty_id, 'effective_specialty_id', public.appointment_effective_specialty(_a.id));
end $$;