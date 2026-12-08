-- ============================ Etapa 3B — financeiro do atendimento ============================

-- 1. Teto por função ---------------------------------------------------------------------------
create or replace function public.role_max_permissions(_role text)
returns app_permission[] language sql immutable set search_path to 'public' as $$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array['modulo.ver','pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar','agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber']::public.app_permission[]
    when 'professional' then array['modulo.ver','pacientes.ver','agenda.ver','agenda.criar','agenda.chegada']::public.app_permission[]
    when 'finance' then array['modulo.ver','agenda.ver','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber','financeiro.ver','financeiro.estornar','financeiro.cobranca_cancelar']::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$$;

-- 2. Tabelas -----------------------------------------------------------------------------------
create unique index if not exists appointments_coherence_key
  on public.appointments (id, clinic_id, module_id, patient_id);

create table public.charges (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  patient_id uuid not null references public.patients(id),
  appointment_id uuid not null unique references public.appointments(id),
  amount_cents integer not null check (amount_cents >= 0),
  description text,
  due_date date not null,
  status text not null default 'ativa' check (status in ('ativa','cancelada')),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint charges_appointment_coherent
    foreign key (appointment_id, clinic_id, module_id, patient_id)
    references public.appointments (id, clinic_id, module_id, patient_id)
);
create unique index charges_id_clinic_key on public.charges (id, clinic_id);
create index charges_module_due_idx on public.charges (clinic_id, module_id, due_date);

grant select on public.charges to authenticated;
grant all on public.charges to service_role;
alter table public.charges enable row level security;
create policy "charges_select" on public.charges for select to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'financeiro.atendimento_ver'));

create or replace function public.can_see_charge(_charge_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.charges c
     where c.id = _charge_id
       and public.has_module_perm(c.clinic_id, c.module_id, 'financeiro.atendimento_ver')
  );
$$;

create table public.charge_payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  charge_id uuid not null,
  amount_cents integer not null check (amount_cents > 0),
  paid_on date not null,
  method text not null check (method in ('pix','dinheiro','cartao_debito','cartao_credito','transferencia','outro')),
  notes text,
  request_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint charge_payments_charge_fk foreign key (charge_id, clinic_id)
    references public.charges (id, clinic_id)
);
create unique index charge_payments_request_idx on public.charge_payments (charge_id, request_id) where request_id is not null;
create index charge_payments_charge_idx on public.charge_payments (charge_id);
create unique index charge_payments_id_clinic_key on public.charge_payments (id, clinic_id);

grant select on public.charge_payments to authenticated;
grant all on public.charge_payments to service_role;
alter table public.charge_payments enable row level security;
create policy "charge_payments_select" on public.charge_payments for select to authenticated
  using (public.can_see_charge(charge_id));

create table public.charge_refunds (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  charge_id uuid not null,
  payment_id uuid not null,
  amount_cents integer not null check (amount_cents > 0),
  reason text not null,
  refunded_on date not null,
  request_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint charge_refunds_charge_fk foreign key (charge_id, clinic_id)
    references public.charges (id, clinic_id),
  constraint charge_refunds_payment_fk foreign key (payment_id, clinic_id)
    references public.charge_payments (id, clinic_id)
);
create unique index charge_refunds_request_idx on public.charge_refunds (payment_id, request_id) where request_id is not null;
create index charge_refunds_charge_idx on public.charge_refunds (charge_id);

grant select on public.charge_refunds to authenticated;
grant all on public.charge_refunds to service_role;
alter table public.charge_refunds enable row level security;
create policy "charge_refunds_select" on public.charge_refunds for select to authenticated
  using (public.can_see_charge(charge_id));

create table public.charge_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  charge_id uuid not null,
  action text not null,
  amount_cents integer,
  detail text,
  actor uuid,
  created_at timestamptz not null default now(),
  constraint charge_events_charge_fk foreign key (charge_id, clinic_id)
    references public.charges (id, clinic_id)
);
create index charge_events_charge_idx on public.charge_events (charge_id, created_at);

grant select on public.charge_events to authenticated;
grant all on public.charge_events to service_role;
alter table public.charge_events enable row level security;
create policy "charge_events_select" on public.charge_events for select to authenticated
  using (public.can_see_charge(charge_id));

-- 3. Imutabilidade e proibição de escrita direta ------------------------------------------------
create or replace function public.forbid_financial_change()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'Lançamentos financeiros não podem ser alterados nem excluídos';
end $$;

create trigger charge_payments_immutable before update or delete on public.charge_payments
  for each row execute function public.forbid_financial_change();
create trigger charge_refunds_immutable before update or delete on public.charge_refunds
  for each row execute function public.forbid_financial_change();
create trigger charge_events_immutable before update or delete on public.charge_events
  for each row execute function public.forbid_financial_change();

create or replace function public.forbid_charge_delete()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'Cobranças não podem ser excluídas';
end $$;
create trigger charges_no_delete before delete on public.charges
  for each row execute function public.forbid_charge_delete();

create or replace function public.guard_charge_scope()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.clinic_id <> old.clinic_id or new.module_id <> old.module_id
     or new.patient_id <> old.patient_id or new.appointment_id <> old.appointment_id then
    raise exception 'A cobrança não muda de clínica, módulo, paciente ou atendimento';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger charges_guard_scope before update on public.charges
  for each row execute function public.guard_charge_scope();

-- 4. Totais --------------------------------------------------------------------------------------
create or replace function public.charge_received_cents(_charge_id uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select coalesce((select sum(p.amount_cents) from public.charge_payments p where p.charge_id = _charge_id), 0)
       - coalesce((select sum(r.amount_cents) from public.charge_refunds r where r.charge_id = _charge_id), 0);
$$;

-- 5. Operações -------------------------------------------------------------------------------------
create or replace function public.log_charge_event(_charge_id uuid, _clinic_id uuid, _action text, _amount integer, _detail text)
returns void language sql security definer set search_path to 'public' as $$
  insert into public.charge_events (charge_id, clinic_id, action, amount_cents, detail, actor)
  values (_charge_id, _clinic_id, _action, _amount, nullif(btrim(coalesce(_detail,'')), ''), auth.uid());
$$;

create or replace function public.save_charge(
  _appointment_id uuid, _amount_cents integer, _description text default null,
  _due_date date default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype; _c public.charges%rowtype; _net integer; _id uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _amount_cents is null or _amount_cents < 0 then raise exception 'Valor inválido'; end if;

  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'financeiro.cobranca_gerenciar') then
    raise exception 'Sem permissão para gerenciar a cobrança neste módulo';
  end if;

  select * into _c from public.charges where appointment_id = _appointment_id for update;

  if _c.id is null then
    insert into public.charges (clinic_id, module_id, patient_id, appointment_id, amount_cents, description, due_date, created_by)
    values (_a.clinic_id, _a.module_id, _a.patient_id, _a.id, _amount_cents,
            nullif(btrim(coalesce(_description,'')), ''),
            coalesce(_due_date, (_a.starts_at at time zone public.clinic_timezone(_a.clinic_id))::date),
            auth.uid())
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
  if _amount_cents < _net then
    raise exception 'O valor não pode ficar abaixo do total já recebido';
  end if;

  update public.charges
     set amount_cents = _amount_cents,
         description = nullif(btrim(coalesce(_description,'')), ''),
         due_date = coalesce(_due_date, _c.due_date)
   where id = _c.id;
  if _amount_cents <> _c.amount_cents then
    perform public.log_charge_event(_c.id, _c.clinic_id, 'valor_alterado', _amount_cents, _description);
  end if;
  return _c.id;
end $$;

create or replace function public.register_charge_payment(
  _charge_id uuid, _amount_cents integer, _paid_on date, _method text,
  _notes text default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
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
  _saldo := _c.amount_cents - public.charge_received_cents(_c.id);
  if _amount_cents > _saldo then raise exception 'Valor acima do saldo pendente'; end if;

  insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method, notes, request_id, created_by)
  values (_c.clinic_id, _c.id, _amount_cents, coalesce(_paid_on, current_date), _method,
          nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid())
  returning id into _id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'recebimento', _amount_cents, _method);
  return _id;
end $$;

create or replace function public.refund_charge_payment(
  _payment_id uuid, _amount_cents integer, _reason text,
  _refunded_on date default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _p public.charge_payments%rowtype; _c public.charges%rowtype; _disponivel integer; _id uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _p from public.charge_payments where id = _payment_id;
  if _p.id is null then raise exception 'Recebimento não encontrado'; end if;
  select * into _c from public.charges where id = _p.charge_id for update;
  if not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Recebimento não encontrado';
  end if;
  if not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.estornar') then
    raise exception 'Sem permissão para estornar neste módulo';
  end if;
  if nullif(btrim(coalesce(_reason,'')), '') is null then raise exception 'Informe o motivo do estorno'; end if;

  if _request_id is not null then
    select id into _id from public.charge_refunds where payment_id = _payment_id and request_id = _request_id;
    if _id is not null then return _id; end if;
  end if;

  select _p.amount_cents - coalesce(sum(r.amount_cents), 0) into _disponivel
    from public.charge_refunds r where r.payment_id = _payment_id;
  if _amount_cents is null or _amount_cents <= 0 then raise exception 'Valor inválido'; end if;
  if _amount_cents > _disponivel then raise exception 'Valor acima do que ainda pode ser estornado'; end if;

  insert into public.charge_refunds (clinic_id, charge_id, payment_id, amount_cents, reason, refunded_on, request_id, created_by)
  values (_c.clinic_id, _c.id, _payment_id, _amount_cents, btrim(_reason), coalesce(_refunded_on, current_date), _request_id, auth.uid())
  returning id into _id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'estorno', _amount_cents, _reason);
  return _id;
end $$;

create or replace function public.cancel_charge(_charge_id uuid, _reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _c public.charges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _c from public.charges where id = _charge_id for update;
  if _c.id is null or not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Cobrança não encontrada';
  end if;
  if not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.cobranca_cancelar') then
    raise exception 'Sem permissão para cancelar a cobrança neste módulo';
  end if;
  if nullif(btrim(coalesce(_reason,'')), '') is null then raise exception 'Informe o motivo do cancelamento'; end if;
  if _c.status = 'cancelada' then return; end if;
  update public.charges
     set status = 'cancelada', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(_reason)
   where id = _c.id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'cobranca_cancelada', _c.amount_cents, _reason);
end $$;

-- 6. Leitura para o painel e para a lista ---------------------------------------------------------
create or replace function public.get_appointment_finance(_appointment_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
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
      'cancelledAt', _c.cancelled_at, 'receivedCents', public.charge_received_cents(_c.id)),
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

create or replace function public.list_charges(
  _clinic_id uuid, _module_ids uuid[] default null, _from date default null, _to date default null,
  _situacao text default null, _search text default null, _limit integer default 20, _offset integer default 0)
returns table (
  charge_id uuid, appointment_id uuid, module_id uuid, module_name text, patient_name text,
  professional_name text, starts_at timestamptz, amount_cents integer, received_cents integer,
  due_date date, status text, total_count bigint)
language sql stable security definer set search_path to 'public' as $$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), base as (
    select c.*, public.charge_received_cents(c.id) as recebido
      from public.charges c
     where c.clinic_id = _clinic_id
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
$$;

-- 7. Execuções mínimas ------------------------------------------------------------------------------
revoke all on function public.can_see_charge(uuid) from public, anon;
revoke all on function public.charge_received_cents(uuid) from public, anon;
revoke all on function public.log_charge_event(uuid, uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.save_charge(uuid, integer, text, date, uuid) from public, anon;
revoke all on function public.register_charge_payment(uuid, integer, date, text, text, uuid) from public, anon;
revoke all on function public.refund_charge_payment(uuid, integer, text, date, uuid) from public, anon;
revoke all on function public.cancel_charge(uuid, text) from public, anon;
revoke all on function public.get_appointment_finance(uuid) from public, anon;
revoke all on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) from public, anon;

grant execute on function public.can_see_charge(uuid) to authenticated;
grant execute on function public.charge_received_cents(uuid) to authenticated;
grant execute on function public.save_charge(uuid, integer, text, date, uuid) to authenticated;
grant execute on function public.register_charge_payment(uuid, integer, date, text, text, uuid) to authenticated;
grant execute on function public.refund_charge_payment(uuid, integer, text, date, uuid) to authenticated;
grant execute on function public.cancel_charge(uuid, text) to authenticated;
grant execute on function public.get_appointment_finance(uuid) to authenticated;
grant execute on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) to authenticated;

-- 8. Padrões para membros já existentes ---------------------------------------------------------------
insert into public.clinic_member_permissions (clinic_id, member_id, permission)
select m.clinic_id, m.id, p.permission
  from public.clinic_members m
  cross join lateral (
    select unnest(case m.role
      when 'reception' then array['financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber']::public.app_permission[]
      when 'finance' then array['financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber','financeiro.ver']::public.app_permission[]
      else '{}'::public.app_permission[] end) as permission
  ) p
 where m.active
   and m.role in ('reception','finance')
   and exists (select 1 from public.clinic_member_modules mm where mm.member_id = m.id)
on conflict do nothing;