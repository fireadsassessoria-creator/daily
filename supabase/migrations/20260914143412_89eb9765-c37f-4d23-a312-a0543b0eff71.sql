-- Parte 1 — convênios/planos na cobrança e recebimento com múltiplas formas.

-- 1. Chave composta para coerência de clínica/módulo dos planos já existentes.
alter table public.budget_plans
  add constraint budget_plans_scope_key unique (id, clinic_id, module_id);

-- 2. Planos do paciente (vínculo por clínica/módulo/paciente).
create table public.patient_plans (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  patient_id uuid not null,
  plan_id uuid not null,
  card_number text,
  holder_name text,
  valid_until date,
  notes text,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patient_plans_patient_clinic_fk
    foreign key (clinic_id, patient_id) references public.patients(clinic_id, id) on delete cascade,
  constraint patient_plans_patient_module_fk
    foreign key (module_id, patient_id) references public.patients(module_id, id),
  constraint patient_plans_plan_fk
    foreign key (plan_id, clinic_id, module_id) references public.budget_plans(id, clinic_id, module_id),
  constraint patient_plans_unique unique (patient_id, plan_id)
);
create index patient_plans_patient_idx on public.patient_plans (patient_id, active);
create unique index patient_plans_scope_key on public.patient_plans (id, clinic_id, module_id, patient_id);

grant select on public.patient_plans to authenticated;
grant all on public.patient_plans to service_role;
alter table public.patient_plans enable row level security;

create policy "patient_plans_select" on public.patient_plans
  for select to authenticated
  using (public.can_see_patient_row(clinic_id, module_id, patient_id));

create trigger patient_plans_updated_at
  before update on public.patient_plans
  for each row execute function public.set_updated_at();

-- 3. Responsável pelo pagamento na cobrança (compatível: tudo antigo vira particular).
alter table public.charges
  add column payer text not null default 'particular',
  add column patient_plan_id uuid,
  add column plan_id uuid references public.budget_plans(id),
  add column plan_expected_cents integer not null default 0,
  add column plan_billing_status text not null default 'nao_aplicavel';

alter table public.charges
  add constraint charges_payer_check check (payer in ('particular','convenio')),
  add constraint charges_plan_billing_check
    check (plan_billing_status in ('nao_aplicavel','aguardando_faturamento')),
  add constraint charges_payer_coherence check (
    (payer = 'particular'
      and patient_plan_id is null and plan_id is null
      and plan_expected_cents = 0 and plan_billing_status = 'nao_aplicavel')
    or
    (payer = 'convenio'
      and patient_plan_id is not null and plan_id is not null
      and plan_expected_cents >= 0 and plan_expected_cents <= amount_cents
      and plan_billing_status = 'aguardando_faturamento')
  ),
  add constraint charges_patient_plan_fk
    foreign key (patient_plan_id, clinic_id, module_id, patient_id)
    references public.patient_plans(id, clinic_id, module_id, patient_id);

-- 4. Quanto o paciente ainda pode pagar (o esperado do convênio não é caixa).
create or replace function public.charge_payable_cents(_charge_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select c.amount_cents - c.plan_expected_cents
                     from public.charges c where c.id = _charge_id), 0);
$$;
revoke all on function public.charge_payable_cents(uuid) from public, anon, authenticated;

-- 5. Planos do paciente: listagem e gravação.
create or replace function public.list_patient_plans(_patient_id uuid, _only_active boolean default false)
returns table(id uuid, plan_id uuid, plan_name text, operator text, plan_active boolean,
              card_number text, holder_name text, valid_until date, notes text, active boolean)
language sql
stable
security definer
set search_path to 'public'
as $$
  select pp.id, pp.plan_id, bp.name, bp.operator, bp.active,
         pp.card_number, pp.holder_name, pp.valid_until, pp.notes, pp.active
    from public.patient_plans pp
    join public.budget_plans bp on bp.id = pp.plan_id
   where pp.patient_id = _patient_id
     and (not _only_active or (pp.active and bp.active))
     and public.can_see_patient_row(pp.clinic_id, pp.module_id, pp.patient_id)
     and (public.has_module_perm(pp.clinic_id, pp.module_id, 'pacientes.ver')
          or public.has_module_perm(pp.clinic_id, pp.module_id, 'financeiro.atendimento_ver'))
   order by pp.active desc, bp.name;
$$;

create or replace function public.save_patient_plan(
  _patient_id uuid, _plan_id uuid, _card_number text default null,
  _holder_name text default null, _valid_until date default null,
  _notes text default null, _active boolean default true, _id uuid default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare _p public.patients%rowtype; _r uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _p from public.patients where id = _patient_id;
  if _p.id is null or not public.can_see_patient_row(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  if not public.has_module_perm(_p.clinic_id, _p.module_id, 'pacientes.editar') then
    raise exception 'Sem permissão para editar o paciente neste módulo';
  end if;
  if not exists (select 1 from public.budget_plans bp
                  where bp.id = _plan_id and bp.clinic_id = _p.clinic_id and bp.module_id = _p.module_id) then
    raise exception 'Plano não encontrado neste módulo';
  end if;

  if _id is null then
    insert into public.patient_plans (clinic_id, module_id, patient_id, plan_id, card_number,
                                      holder_name, valid_until, notes, active, created_by)
    values (_p.clinic_id, _p.module_id, _p.id, _plan_id,
            nullif(btrim(coalesce(_card_number,'')), ''), nullif(btrim(coalesce(_holder_name,'')), ''),
            _valid_until, nullif(btrim(coalesce(_notes,'')), ''), coalesce(_active, true), auth.uid())
    returning id into _r;
    return _r;
  end if;

  update public.patient_plans
     set plan_id = _plan_id,
         card_number = nullif(btrim(coalesce(_card_number,'')), ''),
         holder_name = nullif(btrim(coalesce(_holder_name,'')), ''),
         valid_until = _valid_until,
         notes = nullif(btrim(coalesce(_notes,'')), ''),
         active = coalesce(_active, true)
   where id = _id and patient_id = _p.id
   returning id into _r;
  if _r is null then raise exception 'Vínculo de plano não encontrado'; end if;
  return _r;
end $$;

-- 6. save_charge com responsável pelo pagamento.
drop function if exists public.save_charge(uuid, integer, text, date, uuid);

create or replace function public.save_charge(
  _appointment_id uuid, _amount_cents integer, _description text default null,
  _due_date date default null, _request_id uuid default null,
  _payer text default 'particular', _patient_plan_id uuid default null,
  _plan_expected_cents integer default 0)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare _a public.appointments%rowtype; _c public.charges%rowtype; _net integer;
        _id uuid; _pp public.patient_plans%rowtype; _plan uuid; _esperado integer; _billing text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _amount_cents is null or _amount_cents < 0 then raise exception 'Valor inválido'; end if;
  if coalesce(_payer,'particular') not in ('particular','convenio') then
    raise exception 'Responsável pelo pagamento inválido';
  end if;

  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'financeiro.cobranca_gerenciar') then
    raise exception 'Sem permissão para gerenciar a cobrança neste módulo';
  end if;

  if coalesce(_payer,'particular') = 'convenio' then
    if _patient_plan_id is null then raise exception 'Escolha o plano do paciente'; end if;
    select * into _pp from public.patient_plans where id = _patient_plan_id;
    if _pp.id is null or _pp.patient_id <> _a.patient_id or _pp.clinic_id <> _a.clinic_id
       or _pp.module_id <> _a.module_id then
      raise exception 'Plano não encontrado para este paciente';
    end if;
    if not _pp.active then raise exception 'Plano inativo para este paciente'; end if;
    _esperado := coalesce(_plan_expected_cents, 0);
    if _esperado < 0 or _esperado > _amount_cents then
      raise exception 'Valor esperado do plano somado à coparticipação deve ser igual ao valor do atendimento';
    end if;
    _plan := _pp.plan_id;
    _billing := 'aguardando_faturamento';
  else
    _patient_plan_id := null; _plan := null; _esperado := 0; _billing := 'nao_aplicavel';
  end if;

  select * into _c from public.charges where appointment_id = _appointment_id for update;

  if _c.id is null then
    insert into public.charges (clinic_id, module_id, patient_id, appointment_id, amount_cents,
                                description, due_date, created_by, payer, patient_plan_id,
                                plan_id, plan_expected_cents, plan_billing_status)
    values (_a.clinic_id, _a.module_id, _a.patient_id, _a.id, _amount_cents,
            nullif(btrim(coalesce(_description,'')), ''),
            coalesce(_due_date, (_a.starts_at at time zone public.clinic_timezone(_a.clinic_id))::date),
            auth.uid(), coalesce(_payer,'particular'), _patient_plan_id, _plan, _esperado, _billing)
    on conflict (appointment_id) do nothing
    returning id into _id;
    if _id is null then
      select id into _id from public.charges where appointment_id = _appointment_id;
      return _id;
    end if;
    perform public.log_charge_event(_id, _a.clinic_id, 'cobranca_criada', _amount_cents, _description);
    return _id;
  end if;

  if _c.status <> 'ativa' then raise exception 'Cobrança cancelada não pode ser alterada'; end if;
  _net := public.charge_received_cents(_c.id);
  if _amount_cents - _esperado < _net then
    raise exception 'O valor não pode ficar abaixo do total já recebido';
  end if;

  update public.charges
     set amount_cents = _amount_cents,
         description = nullif(btrim(coalesce(_description,'')), ''),
         due_date = coalesce(_due_date, _c.due_date),
         payer = coalesce(_payer,'particular'),
         patient_plan_id = _patient_plan_id,
         plan_id = _plan,
         plan_expected_cents = _esperado,
         plan_billing_status = _billing
   where id = _c.id;
  if _amount_cents <> _c.amount_cents then
    perform public.log_charge_event(_c.id, _c.clinic_id, 'valor_alterado', _amount_cents, _description);
  end if;
  return _c.id;
end $$;

-- 7. Recebimento simples respeitando a parcela do paciente.
create or replace function public.register_charge_payment(
  _charge_id uuid, _amount_cents integer, _paid_on date, _method text,
  _notes text default null, _request_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare _c public.charges%rowtype; _saldo integer; _id uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _c from public.charges where id = _charge_id for update;
  if _c.id is null or not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Cobrança não encontrada';
  end if;
  if not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.receber') then
    raise exception 'Sem permissão para registrar recebimento neste módulo';
  end if;

  if _request_id is not null then
    select id into _id from public.charge_payments where charge_id = _charge_id and request_id = _request_id;
    if _id is not null then return _id; end if;
  end if;

  if _c.status <> 'ativa' then raise exception 'Cobrança cancelada não aceita novos recebimentos'; end if;
  if _amount_cents is null or _amount_cents <= 0 then raise exception 'Valor inválido'; end if;
  _saldo := (_c.amount_cents - _c.plan_expected_cents) - public.charge_received_cents(_c.id);
  if _amount_cents > _saldo then raise exception 'Valor acima do saldo pendente'; end if;

  insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method, notes, request_id, created_by)
  values (_c.clinic_id, _c.id, _amount_cents, coalesce(_paid_on, current_date), _method,
          nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid())
  returning id into _id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'recebimento', _amount_cents, _method);
  return _id;
end $$;

-- 8. Recebimento com várias formas na mesma operação (tudo ou nada, idempotente).
create or replace function public.register_charge_payments(
  _charge_id uuid, _paid_on date, _lines jsonb,
  _notes text default null, _request_id uuid default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare _c public.charges%rowtype; _saldo integer; _total integer := 0; _n integer := 0;
        _linha jsonb; _valor integer; _metodo text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Operação inválida'; end if;
  select * into _c from public.charges where id = _charge_id for update;
  if _c.id is null or not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Cobrança não encontrada';
  end if;
  if not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.receber') then
    raise exception 'Sem permissão para registrar recebimento neste módulo';
  end if;

  select count(*) into _n from public.charge_payments
   where charge_id = _charge_id and request_id = _request_id;
  if _n > 0 then return _n; end if;

  if _c.status <> 'ativa' then raise exception 'Cobrança cancelada não aceita novos recebimentos'; end if;
  if _lines is null or jsonb_typeof(_lines) <> 'array' or jsonb_array_length(_lines) = 0 then
    raise exception 'Informe ao menos uma forma de pagamento';
  end if;

  for _linha in select * from jsonb_array_elements(_lines) loop
    _valor := (_linha->>'amount_cents')::integer;
    _metodo := _linha->>'method';
    if _valor is null or _valor <= 0 then raise exception 'Valor inválido'; end if;
    if _metodo is null then raise exception 'Informe a forma de pagamento'; end if;
    _total := _total + _valor;
  end loop;

  _saldo := (_c.amount_cents - _c.plan_expected_cents) - public.charge_received_cents(_c.id);
  if _total > _saldo then raise exception 'Valor acima do saldo pendente'; end if;

  _n := 0;
  for _linha in select * from jsonb_array_elements(_lines) loop
    insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method,
                                        notes, request_id, created_by)
    values (_c.clinic_id, _c.id, (_linha->>'amount_cents')::integer, coalesce(_paid_on, current_date),
            _linha->>'method', nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid());
    perform public.log_charge_event(_c.id, _c.clinic_id, 'recebimento',
                                    (_linha->>'amount_cents')::integer, _linha->>'method');
    _n := _n + 1;
  end loop;
  return _n;
end $$;

-- 9. Financeiro do atendimento com os dados do convênio.
create or replace function public.get_appointment_finance(_appointment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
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
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amountCents', p.amount_cents, 'paidOn', p.paid_on, 'method', p.method,
        'notes', p.notes, 'createdAt', p.created_at,
        'actorEmail', (select u.email from auth.users u where u.id = p.created_by),
        'refundedCents', coalesce((select sum(r.amount_cents) from public.charge_refunds r where r.payment_id = p.id), 0),
        'refunds', coalesce((select jsonb_agg(jsonb_build_object(
            'id', r.id, 'amountCents', r.amount_cents, 'reason', r.reason, 'refundedOn', r.refunded_on,
            'createdAt', r.created_at,
            'actorEmail', (select u.email from auth.users u where u.id = r.created_by))
            order by r.created_at)
          from public.charge_refunds r where r.payment_id = p.id), '[]'::jsonb))
        order by p.created_at)
      from public.charge_payments p where p.charge_id = _c.id), '[]'::jsonb)
  );
end $$;

-- 10. Execução somente para usuários autenticados.
revoke all on function public.save_charge(uuid, integer, text, date, uuid, text, uuid, integer) from public, anon;
revoke all on function public.register_charge_payments(uuid, date, jsonb, text, uuid) from public, anon;
revoke all on function public.list_patient_plans(uuid, boolean) from public, anon;
revoke all on function public.save_patient_plan(uuid, uuid, text, text, date, text, boolean, uuid) from public, anon;
grant execute on function public.save_charge(uuid, integer, text, date, uuid, text, uuid, integer) to authenticated;
grant execute on function public.register_charge_payments(uuid, date, jsonb, text, uuid) to authenticated;
grant execute on function public.list_patient_plans(uuid, boolean) to authenticated;
grant execute on function public.save_patient_plan(uuid, uuid, text, text, date, text, boolean, uuid) to authenticated;
