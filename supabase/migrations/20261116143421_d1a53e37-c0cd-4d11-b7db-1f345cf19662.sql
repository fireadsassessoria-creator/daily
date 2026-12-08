
create or replace function public.authorization_item_reserved_sessions(_item_id uuid, _exclude_appointment uuid default null)
returns integer language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from public.appointments a
   where a.authorization_item_id = _item_id and a.status not in ('cancelado','faltou')
     and a.id is distinct from _exclude_appointment
     and not exists (select 1 from public.charges c where c.appointment_id = a.id and c.status = 'ativa'
                      and c.payer = 'convenio' and c.authorization_item_id = _item_id)
$$;
revoke all on function public.authorization_item_reserved_sessions(uuid,uuid) from public, anon, authenticated;

create or replace function public.authorization_item_pending_sessions(_item_id uuid, _exclude_appointment uuid default null)
returns integer language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from public.appointments a
   where a.authorization_item_id = _item_id and a.status = 'faltou'
     and a.id is distinct from _exclude_appointment
     and not exists (select 1 from public.charges c where c.appointment_id = a.id and c.status = 'ativa'
                      and c.payer = 'convenio' and c.authorization_item_id = _item_id)
$$;
revoke all on function public.authorization_item_pending_sessions(uuid,uuid) from public, anon, authenticated;

drop function if exists public.compatible_authorization_items(uuid,uuid,date,uuid,uuid);
create function public.compatible_authorization_items(_patient_id uuid, _module_id uuid, _day date, _specialty_id uuid,
  _exclude_charge uuid default null, _exclude_appointment uuid default null)
returns table(item_id uuid, authorization_id uuid, patient_plan_id uuid, used_sessions int, total_sessions int,
              reserved_sessions int, pending_sessions int, available_sessions int)
language sql stable security definer set search_path to 'public' as $$
  select x.id, x.aid, x.ppid, x.used, x.total, x.res, x.pend, x.total - x.used - x.res - x.pend
  from (
    select i.id, pa.id aid, pa.patient_plan_id ppid, i.total_sessions total,
           public.authorization_item_used_sessions(i.id)
             - (case when _exclude_charge is not null and exists (
                   select 1 from public.charges c left join public.appointments a on a.id = c.appointment_id
                    where c.id = _exclude_charge and c.authorization_item_id = i.id and c.status = 'ativa'
                      and coalesce(a.status,'') not in ('cancelado','faltou')) then 1 else 0 end) used,
           public.authorization_item_reserved_sessions(i.id, _exclude_appointment) res,
           public.authorization_item_pending_sessions(i.id, _exclude_appointment) pend
      from public.patient_authorization_items i
      join public.patient_authorizations pa on pa.id = i.authorization_id
      join public.patient_plans pp on pp.id = pa.patient_plan_id
     where pa.patient_id = _patient_id and pa.module_id = _module_id and pa.status = 'ativa'
       and pp.active and _day between pa.valid_from and pa.valid_until
       and _specialty_id is not null and i.specialty_id = _specialty_id
  ) x
$$;
revoke all on function public.compatible_authorization_items(uuid,uuid,date,uuid,uuid,uuid) from public, anon, authenticated;

-- Agendamento: reserva, transferência, cancelamento.
create or replace function public.guard_appointment_authorization()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _n int; _only uuid; _d date; _ok boolean; _mudou boolean; _charge public.charges%rowtype; _relevante boolean;
begin
  select count(*), (array_agg(ps.specialty_id))[1] into _n, _only
    from public.professional_specialties ps join public.specialties s on s.id = ps.specialty_id
   where ps.professional_id = new.professional_id and s.module_id = new.module_id;
  if new.specialty_id is null and _n = 1 then new.specialty_id := _only; end if;
  if new.specialty_id is not null and not exists (
       select 1 from public.professional_specialties ps join public.specialties s on s.id = ps.specialty_id
        where ps.professional_id = new.professional_id and ps.specialty_id = new.specialty_id and s.module_id = new.module_id) then
    if tg_op = 'UPDATE' and new.specialty_id is not distinct from old.specialty_id then
      new.specialty_id := case when _n = 1 then _only end;
    else
      raise exception 'Especialidade não atendida por este profissional neste módulo';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    select * into _charge from public.charges c where c.appointment_id = new.id and c.status = 'ativa'
       and c.payer = 'convenio' and c.authorization_item_id is not null limit 1;
    if _charge.id is not null then
      if new.status = 'cancelado' and old.status <> 'cancelado' then
        raise exception 'Há cobrança de convênio ativa usando sessão da guia: cancele ou regularize a cobrança antes de cancelar o agendamento';
      end if;
      if new.authorization_item_id is distinct from old.authorization_item_id then
        raise exception 'A cobrança de convênio já usou sessão desta guia; cancele a cobrança para trocar';
      end if;
    end if;
  end if;

  if new.authorization_item_id is null then return new; end if;
  if new.status = 'cancelado' then return new; end if;

  _mudou := tg_op = 'INSERT' or new.authorization_item_id is distinct from old.authorization_item_id
            or (old.status in ('cancelado') and new.status <> 'cancelado');
  _relevante := _mudou or new.starts_at is distinct from old.starts_at
            or new.specialty_id is distinct from old.specialty_id
            or new.professional_id is distinct from old.professional_id;
  if not _relevante then return new; end if;

  perform 1 from public.patient_authorization_items where id = new.authorization_item_id for update;
  _d := (new.starts_at at time zone public.clinic_timezone(new.clinic_id))::date;
  select exists (select 1 from public.compatible_authorization_items(new.patient_id, new.module_id, _d, new.specialty_id, _charge.id, new.id)
                  where item_id = new.authorization_item_id
                    and (not _mudou or available_sessions > 0)) into _ok;
  if not _ok then
    if _charge.id is not null then
      raise exception 'A guia da cobrança de convênio não vale para a nova data ou especialidade; regularize a cobrança antes';
    elsif _mudou then
      raise exception 'Guia sem saldo disponível ou incompatível com a especialidade/data deste atendimento';
    else
      raise exception 'A guia reservada não vale para a nova data ou especialidade: escolha outra guia ou "Sem guia"';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_appointment_authorization() from public, anon, authenticated;

-- Cobrança: converte a reserva em sessão utilizada.
create or replace function public.link_charge_authorization()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _d date; _spec uuid; _item uuid; _auth uuid; _n int;
begin
  if new.payer <> 'convenio' or new.patient_plan_id is null then
    new.authorization_id := null; new.authorization_item_id := null; return new;
  end if;
  if tg_op = 'UPDATE' and old.payer = 'convenio' and old.authorization_item_id is not null
     and new.patient_plan_id = old.patient_plan_id
     and new.authorization_item_id is not distinct from old.authorization_item_id
     and not (old.status <> 'ativa' and new.status = 'ativa') then
    return new;
  end if;
  if new.status <> 'ativa' then return new; end if;
  select * into _a from public.appointments where id = new.appointment_id;
  if _a.id is null then new.authorization_id := null; new.authorization_item_id := null; return new; end if;
  _d := (_a.starts_at at time zone public.clinic_timezone(_a.clinic_id))::date;
  _spec := public.appointment_effective_specialty(_a.id);
  _item := coalesce(_a.authorization_item_id,
                    case when tg_op = 'INSERT' or new.authorization_item_id is distinct from old.authorization_item_id
                         then new.authorization_item_id end);
  if _item is null then
    if _spec is null then
      if exists (select 1 from public.patient_authorizations pa where pa.patient_plan_id = new.patient_plan_id
                  and pa.status = 'ativa' and _d between pa.valid_from and pa.valid_until) then
        raise exception 'Escolha a especialidade do atendimento antes de lançar a cobrança de convênio';
      end if;
      new.authorization_id := null; new.authorization_item_id := null; return new;
    end if;
    select count(*), (array_agg(item_id))[1] into _n, _item
      from public.compatible_authorization_items(_a.patient_id, _a.module_id, _d, _spec, new.id, _a.id)
     where patient_plan_id = new.patient_plan_id and available_sessions > 0;
    if _n > 1 then raise exception 'Há mais de uma guia compatível: escolha a guia no agendamento'; end if;
    if _n = 0 then new.authorization_id := null; new.authorization_item_id := null; return new; end if;
  end if;
  perform 1 from public.patient_authorization_items where id = _item for update;
  select authorization_id into _auth
    from public.compatible_authorization_items(_a.patient_id, _a.module_id, _d, _spec, new.id, _a.id)
   where item_id = _item and patient_plan_id = new.patient_plan_id and available_sessions > 0;
  if _auth is null then
    raise exception 'Guia incompatível com o convênio, a especialidade, a vigência ou o saldo deste atendimento';
  end if;
  new.authorization_item_id := _item; new.authorization_id := _auth;
  return new;
end $$;
revoke all on function public.link_charge_authorization() from public, anon, authenticated;

create or replace function public.list_appointment_authorization_options(_patient_id uuid, _module_id uuid, _day date, _specialty_id uuid, _appointment_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _clinic uuid; _charge uuid; _cur uuid;
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  select clinic_id into _clinic from public.patients where id = _patient_id;
  if _clinic is null or not public.can_see_patient_row(_clinic, _module_id, _patient_id) then return '[]'::jsonb; end if;
  if _appointment_id is not null then
    select id into _charge from public.charges where appointment_id = _appointment_id and status = 'ativa' limit 1;
    select authorization_item_id into _cur from public.appointments where id = _appointment_id;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'item_id', c.item_id, 'authorization_id', c.authorization_id, 'number', pa.number,
      'plan_name', bp.name, 'specialty_name', s.name, 'valid_until', pa.valid_until,
      'used_sessions', c.used_sessions, 'total_sessions', c.total_sessions,
      'reserved_sessions', c.reserved_sessions, 'pending_sessions', c.pending_sessions,
      'remaining_sessions', c.available_sessions) order by pa.valid_until, pa.number)
    from public.compatible_authorization_items(_patient_id, _module_id, _day, _specialty_id, _charge, _appointment_id) c
    join public.patient_authorizations pa on pa.id = c.authorization_id
    left join public.budget_plans bp on bp.id = pa.plan_id
    left join public.patient_authorization_items i on i.id = c.item_id
    left join public.specialties s on s.id = i.specialty_id
   where c.available_sessions > 0 or c.item_id = _cur), '[]'::jsonb);
end $$;
revoke all on function public.list_appointment_authorization_options(uuid,uuid,date,uuid,uuid) from public, anon;
grant execute on function public.list_appointment_authorization_options(uuid,uuid,date,uuid,uuid) to authenticated;

create or replace function public.get_appointment_authorization(_appointment_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _charge uuid; _item uuid; _linked boolean := false;
  _i public.patient_authorization_items%rowtype; _pa public.patient_authorizations%rowtype;
  _used int; _res int; _pend int; _ord int; _plan text; _spec text;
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
  _res := public.authorization_item_reserved_sessions(_item);
  _pend := public.authorization_item_pending_sessions(_item);
  if _linked and coalesce(_a.status,'') not in ('cancelado','faltou') then
    select _i.prior_used_sessions + count(*)::int into _ord from public.charges c
      left join public.appointments a2 on a2.id = c.appointment_id
     where c.authorization_item_id = _item and c.status = 'ativa' and coalesce(a2.status,'') not in ('cancelado','faltou')
       and (coalesce(a2.starts_at, c.created_at), c.id) <= (_a.starts_at, _charge);
  end if;
  return jsonb_build_object('id', _pa.id, 'item_id', _item, 'number', _pa.number, 'plan_name', _plan,
    'specialty_name', _spec, 'linked', _linked, 'has_charge', _charge is not null, 'session_number', _ord,
    'total_sessions', _i.total_sessions, 'used_sessions', _used, 'reserved_sessions', _res, 'pending_sessions', _pend,
    'remaining_sessions', _i.total_sessions - _used - _res - _pend,
    'reservation_state', case when _linked then 'utilizada' when _a.status = 'cancelado' then 'liberada'
                              when _a.status = 'faltou' then 'falta_pendente' else 'reservada' end,
    'valid_from', _pa.valid_from, 'valid_until', _pa.valid_until,
    'specialty_id', _a.specialty_id, 'effective_specialty_id', public.appointment_effective_specialty(_a.id));
end $$;
revoke all on function public.get_appointment_authorization(uuid) from public, anon;
grant execute on function public.get_appointment_authorization(uuid) to authenticated;

create or replace function public.list_patient_authorizations(_patient_id uuid)
 RETURNS TABLE(id uuid, patient_plan_id uuid, plan_id uuid, plan_name text, specialty_id uuid, specialty_name text, number text, valid_from date, valid_until date, total_sessions integer, prior_used_sessions integer, used_sessions integer, remaining_sessions integer, unit_price_cents integer, total_cents bigint, status text, notes text, invoiced_sessions integer, items jsonb)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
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
             'used_sessions', public.authorization_item_used_sessions(i.id),
             'reserved_sessions', public.authorization_item_reserved_sessions(i.id),
             'pending_sessions', public.authorization_item_pending_sessions(i.id)) order by si.name nulls last)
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
$function$;
