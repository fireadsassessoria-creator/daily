-- Etapa 6A (correção) — 1. list_charges estritamente de atendimentos
create or replace function public.list_charges(
  _clinic_id uuid,
  _module_ids uuid[] default null,
  _from date default null,
  _to date default null,
  _situacao text default null,
  _search text default null,
  _limit integer default 20,
  _offset integer default 0
)
returns table(
  charge_id uuid, appointment_id uuid, module_id uuid, module_name text,
  patient_name text, professional_name text, starts_at timestamptz,
  amount_cents integer, received_cents integer, due_date date, status text,
  total_count bigint
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), base as (
    select c.*, public.charge_received_cents(c.id) as recebido
      from public.charges c
     where c.clinic_id = _clinic_id
       and c.origin = 'atendimento'
       and c.appointment_id is not null
       and c.module_id in (select id from escopo)
       and (_from is null or c.due_date >= _from)
       and (_to is null or c.due_date <= _to)
       and (nullif(btrim(coalesce(_search,'')), '') is null
            or exists (select 1 from public.patients pa where pa.id = c.patient_id
                        and pa.name ilike '%' || btrim(_search) || '%'))
  ), filtrada as (
    select * from base b
     where _situacao is null or _situacao = 'todas'
        or (_situacao = 'cancelada' and b.status = 'cancelada')
        or (_situacao = 'cancelada_resolvida' and b.status = 'cancelada' and b.recebido <= 0)
        or (_situacao = 'devolucao_pendente' and b.status = 'cancelada' and b.recebido > 0)
        or (_situacao = 'sem_cobranca' and b.status = 'ativa' and b.amount_cents = 0)
        or (_situacao = 'pago' and b.status = 'ativa' and b.amount_cents > 0 and b.recebido >= b.amount_cents)
        or (_situacao = 'parcial' and b.status = 'ativa' and b.recebido > 0 and b.recebido < b.amount_cents)
        or (_situacao = 'aberto' and b.status = 'ativa' and b.amount_cents > 0 and b.recebido = 0)
  )
  select f.id, f.appointment_id, f.module_id, m.name, pa.name, pr.name, a.starts_at,
         f.amount_cents, f.recebido, f.due_date, f.status,
         (select count(*) from filtrada) as total_count
    from filtrada f
    join public.clinic_modules m on m.id = f.module_id
    join public.patients pa on pa.id = f.patient_id
    join public.appointments a on a.id = f.appointment_id
    join public.professionals pr on pr.id = a.professional_id
   order by f.due_date desc, a.starts_at desc
   limit greatest(coalesce(_limit, 20), 1) offset greatest(coalesce(_offset, 0), 0);
$function$;

revoke all on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) from public;
revoke all on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) from anon;
grant execute on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) to authenticated;

-- 2. approve_budget: nenhuma parcela pode ficar com valor zero
CREATE OR REPLACE FUNCTION public.approve_budget(_budget_id uuid, _first_due date, _installments integer, _request_id uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare
  _b public.budgets%rowtype; _itens integer; _base integer; _resto integer;
  _i integer; _valor integer; _venc date; _charge uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Requisição inválida'; end if;
  select * into _b from public.budgets where id = _budget_id for update;
  if _b.id is null or not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.ver') then
    raise exception 'Orçamento não encontrado';
  end if;
  if not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.aprovar') then
    raise exception 'Sem permissão para aprovar orçamentos neste módulo';
  end if;
  if _b.status = 'aprovado' then
    if _b.approve_request_id = _request_id then
      return (select count(*)::integer from public.budget_installments where budget_id = _b.id);
    end if;
    raise exception 'Orçamento já aprovado';
  end if;
  if _b.status not in ('rascunho','enviado') then raise exception 'Situação atual não permite aprovação'; end if;
  select count(*) into _itens from public.budget_items where budget_id = _b.id;
  if _itens = 0 then raise exception 'Inclua ao menos um item antes de aprovar'; end if;
  if _installments is null or _installments < 1 or _installments > 24 then raise exception 'Quantidade de parcelas inválida'; end if;
  if _first_due is null then raise exception 'Informe a data da primeira parcela'; end if;
  if _b.total_cents > 0 and _installments > _b.total_cents then
    raise exception 'Parcelas demais para este valor: o total não pode ser dividido em % parcelas sem gerar parcela de valor zero', _installments;
  end if;

  update public.budgets
     set status = 'aprovado', approved_at = now(), approve_request_id = _request_id, updated_at = now()
   where id = _b.id returning * into _b;

  if _b.total_cents = 0 then
    perform public.budget_log(_b, 'aprovado_sem_cobranca', 'Total zero: nenhuma cobrança foi criada');
    return 0;
  end if;

  _base := _b.total_cents / _installments;
  _resto := _b.total_cents - (_base * _installments);
  for _i in 1.._installments loop
    _valor := _base + case when _i <= _resto then 1 else 0 end;
    _venc := (_first_due + make_interval(months => _i - 1))::date;
    insert into public.charges (clinic_id, module_id, patient_id, appointment_id, origin, amount_cents, description, due_date, created_by)
    values (_b.clinic_id, _b.module_id, _b.patient_id, null, 'orcamento', _valor,
            'Orçamento nº ' || _b.number || ' — parcela ' || _i || '/' || _installments, _venc, auth.uid())
    returning id into _charge;
    insert into public.budget_installments (clinic_id, module_id, budget_id, number, amount_cents, due_date, charge_id)
    values (_b.clinic_id, _b.module_id, _b.id, _i, _valor, _venc, _charge);
    perform public.log_charge_event(_charge, _b.clinic_id, 'cobranca_criada', _valor, 'Parcela de orçamento');
  end loop;

  perform public.budget_log(_b, 'aprovado', _installments || ' parcela(s)');
  return _installments;
end $$;
REVOKE ALL ON FUNCTION public.approve_budget(uuid, date, integer, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.approve_budget(uuid, date, integer, uuid) TO authenticated;

-- 3. get_budget devolve o histórico financeiro mínimo de cada parcela
CREATE OR REPLACE FUNCTION public.get_budget(_budget_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
declare _b public.budgets%rowtype;
begin
  _b := public.budget_load(_budget_id);
  return jsonb_build_object(
    'id', _b.id, 'clinicId', _b.clinic_id, 'moduleId', _b.module_id, 'patientId', _b.patient_id,
    'number', _b.number, 'status', _b.status, 'payer', _b.payer, 'planId', _b.plan_id,
    'planName', (select p.name from public.budget_plans p where p.id = _b.plan_id),
    'validUntil', _b.valid_until, 'notes', _b.notes,
    'discountCents', _b.discount_cents, 'grossCents', _b.gross_cents, 'totalCents', _b.total_cents,
    'rejectReason', _b.reject_reason, 'cancelReason', _b.cancel_reason, 'approvedAt', _b.approved_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'position', i.position,
        'description', i.description, 'quantity', i.quantity, 'unitCents', i.unit_cents,
        'subtotalCents', i.subtotal_cents) order by i.position)
      from public.budget_items i where i.budget_id = _b.id), '[]'::jsonb),
    'installments', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'number', n.number,
        'amountCents', n.amount_cents, 'dueDate', n.due_date, 'chargeId', n.charge_id,
        'chargeStatus', (select c.status from public.charges c where c.id = n.charge_id),
        'receivedCents', coalesce(public.charge_received_cents(n.charge_id), 0),
        'payments', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', pg.id, 'amountCents', pg.amount_cents, 'paidOn', pg.paid_on,
                   'method', pg.method, 'createdAt', pg.created_at,
                   'refundedCents', coalesce((select sum(rf.amount_cents) from public.charge_refunds rf
                                               where rf.payment_id = pg.id), 0),
                   'refunds', coalesce((select jsonb_agg(jsonb_build_object(
                                          'id', rf.id, 'amountCents', rf.amount_cents,
                                          'reason', rf.reason, 'refundedOn', rf.refunded_on,
                                          'createdAt', rf.created_at) order by rf.created_at)
                                        from public.charge_refunds rf where rf.payment_id = pg.id), '[]'::jsonb)
                 ) order by pg.paid_on, pg.created_at)
            from public.charge_payments pg where pg.charge_id = n.charge_id), '[]'::jsonb)
        ) order by n.number)
      from public.budget_installments n where n.budget_id = _b.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('action', e.action, 'status', e.status,
        'totalCents', e.total_cents, 'detail', e.detail, 'createdAt', e.created_at) order by e.created_at)
      from public.budget_events e where e.budget_id = _b.id), '[]'::jsonb)
  );
end $$;
REVOKE ALL ON FUNCTION public.get_budget(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_budget(uuid) TO authenticated;