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
    return jsonb_build_object('has_charge', exists(select 1 from public.charges c where c.appointment_id = _a.id and c.status='ativa'),
      'specialty_id', _a.specialty_id, 'effective_specialty_id', public.appointment_effective_specialty(_a.id));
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
    'specialty_name', _spec, 'linked', _linked,
    'has_charge', exists(select 1 from public.charges c where c.appointment_id = _a.id and c.status='ativa'),
    'session_number', _ord,
    'total_sessions', _i.total_sessions, 'used_sessions', _used, 'reserved_sessions', _res, 'pending_sessions', _pend,
    'remaining_sessions', _i.total_sessions - _used - _res - _pend,
    'unit_price_cents', coalesce(_i.unit_price_cents, 0), 'patient_plan_id', _pa.patient_plan_id,
    'reservation_state', case when _linked then 'utilizada' when _a.status = 'cancelado' then 'liberada'
                              when _a.status = 'faltou' then 'falta_pendente' else 'reservada' end,
    'valid_from', _pa.valid_from, 'valid_until', _pa.valid_until,
    'specialty_id', _a.specialty_id, 'effective_specialty_id', public.appointment_effective_specialty(_a.id));
end $$;
revoke all on function public.get_appointment_authorization(uuid) from public, anon;
grant execute on function public.get_appointment_authorization(uuid) to authenticated;

create or replace function public.launch_appointment_plan_charge(_appointment_id uuid, _copay_cents integer default 0,
  _description text default null, _due_date date default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _c public.charges%rowtype; _i public.patient_authorization_items%rowtype;
  _pa public.patient_authorizations%rowtype; _d date; _unit int; _id uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if coalesce(_copay_cents,0) < 0 then raise exception 'Coparticipação inválida'; end if;
  select * into _a from public.appointments where id = _appointment_id for update;
  if _a.id is null or not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'financeiro.cobranca_gerenciar') then
    raise exception 'Sem permissão para gerenciar a cobrança neste módulo';
  end if;
  select * into _c from public.charges where appointment_id = _a.id for update;
  if _c.id is not null then
    if _c.status = 'ativa' and _c.payer = 'convenio' and _c.authorization_item_id is not distinct from _a.authorization_item_id then
      return _c.id; -- já lançado: idempotente
    end if;
    raise exception 'Este agendamento já tem cobrança; ajuste-a manualmente na seção Cobrança';
  end if;
  if _a.authorization_item_id is null then raise exception 'Agendamento sem guia reservada'; end if;
  if _a.status in ('cancelado','faltou') then raise exception 'Agendamento cancelado ou com falta não pode ser lançado como atendimento'; end if;
  select * into _i from public.patient_authorization_items where id = _a.authorization_item_id for update;
  select * into _pa from public.patient_authorizations where id = _i.authorization_id;
  _d := (_a.starts_at at time zone public.clinic_timezone(_a.clinic_id))::date;
  if not exists (select 1 from public.compatible_authorization_items(_a.patient_id, _a.module_id, _d,
                   public.appointment_effective_specialty(_a.id), null, _a.id) where item_id = _i.id and available_sessions > 0) then
    raise exception 'Guia incompatível com a especialidade, a vigência ou o saldo deste atendimento';
  end if;
  _unit := coalesce(_i.unit_price_cents, 0);
  _id := public.save_charge(_a.id, _unit + coalesce(_copay_cents,0), _description,
                            coalesce(_due_date, _d), null, 'convenio', _pa.patient_plan_id, _unit);
  if not exists (select 1 from public.charges where id = _id and authorization_item_id = _i.id and status = 'ativa') then
    raise exception 'Não foi possível vincular a cobrança ao item da guia';
  end if;
  return _id;
end $$;
revoke all on function public.launch_appointment_plan_charge(uuid,integer,text,date) from public, anon;
grant execute on function public.launch_appointment_plan_charge(uuid,integer,text,date) to authenticated;