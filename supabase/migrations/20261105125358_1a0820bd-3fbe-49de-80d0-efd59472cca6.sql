alter table public.plan_invoices add column if not exists canceled_at timestamptz;
alter table public.plan_invoices add column if not exists canceled_by uuid;
alter table public.plan_invoices add column if not exists cancel_reason text;

create or replace function public.cancel_plan_invoice(_invoice_id uuid, _reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _i public.plan_invoices%rowtype; _c record;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _i from public.plan_invoices where id = _invoice_id for update;
  if _i.id is null or not public.has_module_perm(_i.clinic_id, _i.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Nota não encontrada';
  end if;
  if not public.has_module_perm(_i.clinic_id, _i.module_id, 'financeiro.cobranca_gerenciar') then
    raise exception 'Sem permissão para cancelar nota neste módulo';
  end if;
  if _i.status = 'cancelada' then return; end if;
  if btrim(coalesce(_reason,'')) = '' then raise exception 'Informe o motivo do cancelamento'; end if;
  if public.plan_invoice_received_cents(_i.id) > 0 then
    raise exception 'Esta nota já tem recebimento registrado e não pode ser cancelada';
  end if;
  for _c in select id, clinic_id, plan_expected_cents from public.charges where plan_invoice_id = _i.id for update loop
    update public.charges set plan_invoice_id = null,
      plan_billing_status = case when status = 'ativa' then 'aguardando_faturamento' else plan_billing_status end,
      plan_requested_on = null, plan_protocol = null
     where id = _c.id;
    perform public.log_charge_event(_c.id, _c.clinic_id, 'convenio_nota_cancelada', _c.plan_expected_cents,
      'Nota ' || _i.number || ': ' || btrim(_reason));
  end loop;
  update public.plan_invoices set status = 'cancelada', canceled_at = now(), canceled_by = auth.uid(),
    cancel_reason = btrim(_reason) where id = _i.id;
end $$;
revoke all on function public.cancel_plan_invoice(uuid, text) from public, anon;
grant execute on function public.cancel_plan_invoice(uuid, text) to authenticated;

create or replace function public.get_appointment_authorization(_appointment_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _d date; _auth uuid; _charge uuid; _linked boolean := false;
  _pa public.patient_authorizations%rowtype; _used int; _ord int; _plan text;
begin
  if auth.uid() is null then return null; end if;
  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or not public.can_see_patient_row(_a.clinic_id, _a.module_id, _a.patient_id) then return null; end if;
  _d := (_a.starts_at at time zone public.clinic_timezone(_a.clinic_id))::date;
  select c.id, c.authorization_id into _charge, _auth from public.charges c
   where c.appointment_id = _a.id and c.status = 'ativa' and c.payer = 'convenio' limit 1;
  if _auth is not null then _linked := true;
  else
    select pa.id into _auth from public.patient_authorizations pa
     where pa.patient_id = _a.patient_id and pa.module_id = _a.module_id and pa.status = 'ativa'
       and _d between pa.valid_from and pa.valid_until
     order by pa.valid_until, pa.created_at limit 1;
  end if;
  if _auth is null then return jsonb_build_object('has_charge', _charge is not null); end if;
  select * into _pa from public.patient_authorizations where id = _auth;
  select name into _plan from public.budget_plans where id = _pa.plan_id;
  _used := public.authorization_used_sessions(_auth);
  if _linked and coalesce(_a.status,'') not in ('cancelado','faltou') then
    select _pa.prior_used_sessions + count(*)::int into _ord from public.charges c
      left join public.appointments a2 on a2.id = c.appointment_id
     where c.authorization_id = _auth and c.status = 'ativa' and coalesce(a2.status,'') not in ('cancelado','faltou')
       and (coalesce(a2.starts_at, c.created_at), c.id) <= (_a.starts_at, _charge);
  end if;
  return jsonb_build_object('id', _pa.id, 'number', _pa.number, 'plan_name', _plan, 'linked', _linked,
    'has_charge', _charge is not null, 'session_number', _ord, 'total_sessions', _pa.total_sessions,
    'used_sessions', _used, 'remaining_sessions', _pa.total_sessions - _used,
    'valid_from', _pa.valid_from, 'valid_until', _pa.valid_until);
end $$;
revoke all on function public.get_appointment_authorization(uuid) from public, anon;
grant execute on function public.get_appointment_authorization(uuid) to authenticated;