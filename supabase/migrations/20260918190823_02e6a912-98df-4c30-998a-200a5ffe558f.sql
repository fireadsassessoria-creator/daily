create or replace function public.get_appointment_finance(_appointment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare _a public.appointments%rowtype; _c public.charges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Sem permissão para ver o financeiro deste atendimento';
  end if;
  select * into _c from public.charges where appointment_id = _appointment_id;
  if _c.id is null then return jsonb_build_object('charge', null, 'payments', '[]'::jsonb); end if;
  return jsonb_build_object(
    'charge', jsonb_build_object(
      'id', _c.id, 'clinicId', _c.clinic_id, 'moduleId', _c.module_id, 'patientId', _c.patient_id,
      'appointmentId', _c.appointment_id, 'amountCents', _c.amount_cents, 'description', _c.description,
      'dueDate', _c.due_date, 'status', _c.status, 'cancelReason', _c.cancel_reason,
      'cancelledAt', _c.cancelled_at, 'receivedCents', public.charge_received_cents(_c.id),
      'payer', _c.payer, 'patientPlanId', _c.patient_plan_id, 'planId', _c.plan_id,
      'planExpectedCents', _c.plan_expected_cents, 'planBillingStatus', _c.plan_billing_status,
      'payableCents', _c.amount_cents - _c.plan_expected_cents,
      'planName', (select bp.name from public.budget_plans bp where bp.id = _c.plan_id),
      'planOperator', (select bp.operator from public.budget_plans bp where bp.id = _c.plan_id)),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'amountCents', p.amount_cents, 'paidOn', p.paid_on, 'method', p.method,
      'notes', p.notes, 'createdAt', p.created_at,
      'actorEmail', (select u.email from auth.users u where u.id = p.created_by),
      'refundedCents', coalesce((select sum(r.amount_cents) from public.charge_refunds r where r.payment_id = p.id), 0),
      'refunds', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'amountCents', r.amount_cents, 'reason', r.reason, 'refundedOn', r.refunded_on,
        'createdAt', r.created_at,
        'actorEmail', (select u.email from auth.users u where u.id = r.created_by)) order by r.created_at)
        from public.charge_refunds r where r.payment_id = p.id), '[]'::jsonb)) order by p.created_at)
      from public.charge_payments p where p.charge_id = _c.id), '[]'::jsonb)
  );
end;
$$;