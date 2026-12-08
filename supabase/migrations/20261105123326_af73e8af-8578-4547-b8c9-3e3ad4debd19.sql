create table if not exists public.patient_authorizations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  patient_id uuid not null,
  patient_plan_id uuid not null,
  plan_id uuid not null,
  specialty_id uuid references public.specialties(id),
  number text not null,
  valid_from date not null,
  valid_until date not null,
  total_sessions integer not null check (total_sessions > 0),
  prior_used_sessions integer not null default 0 check (prior_used_sessions >= 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  status text not null default 'ativa' check (status in ('ativa','cancelada')),
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pa_prior_le_total check (prior_used_sessions <= total_sessions),
  constraint pa_dates check (valid_until >= valid_from),
  constraint pa_patient_plan_fk foreign key (patient_plan_id, clinic_id, module_id, patient_id)
    references public.patient_plans(id, clinic_id, module_id, patient_id)
);
create index if not exists pa_patient_idx on public.patient_authorizations (patient_id, status);
grant select on public.patient_authorizations to authenticated;
grant all on public.patient_authorizations to service_role;
alter table public.patient_authorizations enable row level security;
drop policy if exists pa_select on public.patient_authorizations;
create policy pa_select on public.patient_authorizations for select to authenticated
  using (public.can_see_patient_row(clinic_id, module_id, patient_id));
drop trigger if exists pa_updated_at on public.patient_authorizations;
create trigger pa_updated_at before update on public.patient_authorizations
  for each row execute function public.set_updated_at();

create table if not exists public.plan_invoices (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  patient_id uuid not null,
  plan_id uuid not null references public.budget_plans(id),
  number text not null,
  competence date not null,
  issued_on date not null,
  expected_on date,
  amount_cents integer not null default 0,
  status text not null default 'emitida' check (status in ('emitida','recebida_parcial','recebida','cancelada')),
  request_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists plan_invoices_req on public.plan_invoices (clinic_id, request_id) where request_id is not null;
create index if not exists plan_invoices_scope on public.plan_invoices (clinic_id, module_id, competence);
grant select on public.plan_invoices to authenticated;
grant all on public.plan_invoices to service_role;
alter table public.plan_invoices enable row level security;
drop policy if exists plan_invoices_select on public.plan_invoices;
create policy plan_invoices_select on public.plan_invoices for select to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'financeiro.atendimento_ver'));
drop trigger if exists plan_invoices_updated_at on public.plan_invoices;
create trigger plan_invoices_updated_at before update on public.plan_invoices
  for each row execute function public.set_updated_at();

alter table public.charges add column if not exists authorization_id uuid references public.patient_authorizations(id);
alter table public.charges add column if not exists plan_invoice_id uuid references public.plan_invoices(id);
create index if not exists charges_authorization_idx on public.charges (authorization_id);
create index if not exists charges_plan_invoice_idx on public.charges (plan_invoice_id);

-- Sessões consumidas no sistema (cobranças ativas vinculadas, exceto atendimentos cancelados/faltas)
create or replace function public.authorization_used_sessions(_auth_id uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select coalesce((select prior_used_sessions from public.patient_authorizations where id = _auth_id), 0)
       + (select count(*)::int from public.charges c
           left join public.appointments a on a.id = c.appointment_id
          where c.authorization_id = _auth_id and c.status = 'ativa'
            and coalesce(a.status, '') not in ('cancelado','faltou'));
$$;
revoke all on function public.authorization_used_sessions(uuid) from public, anon, authenticated;

-- Vínculo automático da cobrança de convênio à autorização ativa
create or replace function public.link_charge_authorization()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _d date; _a uuid;
begin
  if new.payer <> 'convenio' or new.patient_plan_id is null then
    new.authorization_id := null; return new;
  end if;
  if new.authorization_id is not null then
    if not exists (select 1 from public.patient_authorizations pa
                    where pa.id = new.authorization_id and pa.patient_plan_id = new.patient_plan_id) then
      new.authorization_id := null;
    else return new; end if;
  end if;
  select coalesce((a.starts_at at time zone public.clinic_timezone(new.clinic_id))::date, new.due_date)
    into _d from public.appointments a where a.id = new.appointment_id;
  _d := coalesce(_d, new.due_date);
  select pa.id into _a from public.patient_authorizations pa
   where pa.patient_plan_id = new.patient_plan_id and pa.status = 'ativa'
     and _d between pa.valid_from and pa.valid_until
     and public.authorization_used_sessions(pa.id) < pa.total_sessions
   order by pa.valid_until, pa.created_at limit 1;
  new.authorization_id := _a;
  return new;
end $$;
revoke all on function public.link_charge_authorization() from public, anon, authenticated;
drop trigger if exists charges_link_authorization on public.charges;
create trigger charges_link_authorization before insert or update of payer, patient_plan_id, authorization_id on public.charges
  for each row execute function public.link_charge_authorization();

create or replace function public.save_patient_authorization(
  _patient_plan_id uuid, _number text, _valid_from date, _valid_until date,
  _total_sessions integer, _prior_used_sessions integer, _unit_price_cents integer,
  _specialty_id uuid default null, _notes text default null, _status text default 'ativa', _id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _pp public.patient_plans%rowtype; _r uuid; _used int;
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
  if coalesce(_total_sessions,0) <= 0 then raise exception 'Informe a quantidade de sessões liberadas'; end if;
  if coalesce(_prior_used_sessions,0) < 0 or _prior_used_sessions > _total_sessions then
    raise exception 'Sessões já realizadas não podem passar do total liberado';
  end if;
  if coalesce(_unit_price_cents,-1) < 0 then raise exception 'Valor por sessão inválido'; end if;
  if _status not in ('ativa','cancelada') then raise exception 'Situação inválida'; end if;
  if _specialty_id is not null and not exists (select 1 from public.specialties s where s.id = _specialty_id and s.clinic_id = _pp.clinic_id) then
    raise exception 'Especialidade inválida';
  end if;
  if _id is null then
    insert into public.patient_authorizations (clinic_id, module_id, patient_id, patient_plan_id, plan_id, specialty_id,
      number, valid_from, valid_until, total_sessions, prior_used_sessions, unit_price_cents, status, notes, created_by)
    values (_pp.clinic_id, _pp.module_id, _pp.patient_id, _pp.id, _pp.plan_id, _specialty_id, btrim(_number),
      _valid_from, _valid_until, _total_sessions, coalesce(_prior_used_sessions,0), _unit_price_cents, _status,
      nullif(btrim(coalesce(_notes,'')),''), auth.uid())
    returning id into _r;
  else
    if not exists (select 1 from public.patient_authorizations where id = _id and patient_plan_id = _pp.id) then
      raise exception 'Autorização não encontrada';
    end if;
    _used := public.authorization_used_sessions(_id) - (select prior_used_sessions from public.patient_authorizations where id = _id);
    if coalesce(_prior_used_sessions,0) + _used > _total_sessions then
      raise exception 'O total liberado não pode ficar abaixo das sessões já utilizadas';
    end if;
    update public.patient_authorizations set specialty_id = _specialty_id, number = btrim(_number),
      valid_from = _valid_from, valid_until = _valid_until, total_sessions = _total_sessions,
      prior_used_sessions = coalesce(_prior_used_sessions,0), unit_price_cents = _unit_price_cents,
      status = _status, notes = nullif(btrim(coalesce(_notes,'')),'')
    where id = _id;
    _r := _id;
  end if;
  return _r;
end $$;

create or replace function public.list_patient_authorizations(_patient_id uuid)
returns table(id uuid, patient_plan_id uuid, plan_id uuid, plan_name text, specialty_id uuid, specialty_name text,
  number text, valid_from date, valid_until date, total_sessions int, prior_used_sessions int, used_sessions int,
  remaining_sessions int, unit_price_cents int, total_cents bigint, status text, notes text, invoiced_sessions int)
language sql stable security definer set search_path to 'public' as $$
  select pa.id, pa.patient_plan_id, pa.plan_id, bp.name, pa.specialty_id, s.name,
         pa.number, pa.valid_from, pa.valid_until, pa.total_sessions, pa.prior_used_sessions,
         public.authorization_used_sessions(pa.id),
         pa.total_sessions - public.authorization_used_sessions(pa.id),
         pa.unit_price_cents, pa.total_sessions::bigint * pa.unit_price_cents, pa.status, pa.notes,
         (select count(*)::int from public.charges c where c.authorization_id = pa.id and c.plan_invoice_id is not null and c.status = 'ativa')
    from public.patient_authorizations pa
    join public.budget_plans bp on bp.id = pa.plan_id
    left join public.specialties s on s.id = pa.specialty_id
   where pa.patient_id = _patient_id
     and public.can_see_patient_row(pa.clinic_id, pa.module_id, pa.patient_id)
     and (public.has_module_perm(pa.clinic_id, pa.module_id, 'pacientes.ver')
          or public.has_module_perm(pa.clinic_id, pa.module_id, 'financeiro.atendimento_ver'))
   order by (pa.status = 'ativa') desc, pa.valid_until desc;
$$;

-- Sessões de convênio realizadas na competência e ainda sem nota, por paciente
create or replace function public.list_plan_closing(_clinic_id uuid, _module_ids uuid[], _competence date, _plan_id uuid default null)
returns table(charge_id uuid, module_id uuid, module_name text, patient_id uuid, patient_name text, plan_id uuid,
  plan_name text, authorization_id uuid, authorization_number text, session_date date, amount_cents int, appointment_status text)
language sql stable security definer set search_path to 'public' as $$
  select c.id, c.module_id, m.name, c.patient_id, p.name, c.plan_id, bp.name, c.authorization_id, pa.number,
         coalesce((a.starts_at at time zone public.clinic_timezone(c.clinic_id))::date, c.due_date),
         c.plan_expected_cents, a.status
    from public.charges c
    join public.patients p on p.id = c.patient_id
    join public.clinic_modules m on m.id = c.module_id
    join public.budget_plans bp on bp.id = c.plan_id
    left join public.appointments a on a.id = c.appointment_id
    left join public.patient_authorizations pa on pa.id = c.authorization_id
   where c.clinic_id = _clinic_id and c.payer = 'convenio' and c.status = 'ativa'
     and c.plan_invoice_id is null and c.plan_billing_status = 'aguardando_faturamento'
     and (_module_ids is null or c.module_id = any(_module_ids))
     and (_plan_id is null or c.plan_id = _plan_id)
     and coalesce(a.status,'') not in ('cancelado','faltou')
     and date_trunc('month', coalesce((a.starts_at at time zone public.clinic_timezone(c.clinic_id))::date, c.due_date))
         = date_trunc('month', _competence)
     and public.has_module_perm(c.clinic_id, c.module_id, 'financeiro.cobranca_gerenciar')
   order by p.name, 10;
$$;

create or replace function public.create_plan_invoice(_charge_ids uuid[], _number text, _competence date,
  _issued_on date, _expected_on date default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _first public.charges%rowtype; _id uuid; _n int; _total int; _cid uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Operação inválida'; end if;
  if _charge_ids is null or array_length(_charge_ids,1) is null then raise exception 'Selecione ao menos uma sessão'; end if;
  if btrim(coalesce(_number,'')) = '' then raise exception 'Informe o número da nota'; end if;
  select * into _first from public.charges where id = _charge_ids[1];
  if _first.id is null then raise exception 'Cobrança não encontrada'; end if;
  select id into _id from public.plan_invoices where clinic_id = _first.clinic_id and request_id = _request_id;
  if _id is not null then return _id; end if;
  if not public.has_module_perm(_first.clinic_id, _first.module_id, 'financeiro.cobranca_gerenciar') then
    raise exception 'Sem permissão para emitir nota neste módulo';
  end if;
  perform 1 from public.charges where id = any(_charge_ids) for update;
  select count(*), coalesce(sum(plan_expected_cents),0) into _n, _total from public.charges
   where id = any(_charge_ids) and clinic_id = _first.clinic_id and module_id = _first.module_id
     and patient_id = _first.patient_id and plan_id = _first.plan_id and payer = 'convenio'
     and status = 'ativa' and plan_invoice_id is null and plan_billing_status = 'aguardando_faturamento';
  if _n <> array_length(_charge_ids,1) then
    raise exception 'Algumas sessões já foram faturadas, foram canceladas ou são de outro paciente/convênio';
  end if;
  insert into public.plan_invoices (clinic_id, module_id, patient_id, plan_id, number, competence, issued_on,
    expected_on, amount_cents, request_id, created_by)
  values (_first.clinic_id, _first.module_id, _first.patient_id, _first.plan_id, btrim(_number),
    date_trunc('month', _competence)::date, coalesce(_issued_on, current_date), _expected_on, _total, _request_id, auth.uid())
  returning id into _id;
  update public.charges set plan_invoice_id = _id where id = any(_charge_ids);
  foreach _cid in array _charge_ids loop
    perform public.mark_charge_plan_billed(_cid, coalesce(_issued_on, current_date), btrim(_number), _request_id);
  end loop;
  return _id;
end $$;

create or replace function public.plan_invoice_received_cents(_invoice_id uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(public.charge_received_plan_cents(c.id)),0)::int from public.charges c where c.plan_invoice_id = _invoice_id;
$$;
revoke all on function public.plan_invoice_received_cents(uuid) from public, anon, authenticated;

create or replace function public.list_plan_invoices(_clinic_id uuid, _module_ids uuid[], _situacao text default null)
returns table(id uuid, module_id uuid, module_name text, patient_name text, plan_name text, number text,
  competence date, issued_on date, expected_on date, amount_cents int, received_cents int, sessions int, status text)
language sql stable security definer set search_path to 'public' as $$
  select i.id, i.module_id, m.name, p.name, bp.name, i.number, i.competence, i.issued_on, i.expected_on,
         i.amount_cents, public.plan_invoice_received_cents(i.id),
         (select count(*)::int from public.charges c where c.plan_invoice_id = i.id), i.status
    from public.plan_invoices i
    join public.patients p on p.id = i.patient_id
    join public.clinic_modules m on m.id = i.module_id
    join public.budget_plans bp on bp.id = i.plan_id
   where i.clinic_id = _clinic_id and (_module_ids is null or i.module_id = any(_module_ids))
     and public.has_module_perm(i.clinic_id, i.module_id, 'financeiro.atendimento_ver')
     and (_situacao is null or (_situacao = 'aberta' and i.status in ('emitida','recebida_parcial'))
          or (_situacao = 'recebida' and i.status = 'recebida'))
   order by i.issued_on desc, i.created_at desc limit 200;
$$;

create or replace function public.register_plan_invoice_payment(_invoice_id uuid, _amount_cents integer,
  _paid_on date, _method text default 'transferencia', _notes text default null, _request_id uuid default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare _i public.plan_invoices%rowtype; _rest int; _c record; _part int; _rec int;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Operação inválida'; end if;
  select * into _i from public.plan_invoices where id = _invoice_id for update;
  if _i.id is null or not public.has_module_perm(_i.clinic_id, _i.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Nota não encontrada';
  end if;
  if not public.has_module_perm(_i.clinic_id, _i.module_id, 'financeiro.receber') then
    raise exception 'Sem permissão para registrar recebimento neste módulo';
  end if;
  if exists (select 1 from public.charge_payments cp join public.charges c on c.id = cp.charge_id
              where c.plan_invoice_id = _i.id
                and cp.request_id = md5(_request_id::text || c.id::text)::uuid) then
    return 0;
  end if;
  if _i.status = 'cancelada' then raise exception 'Nota cancelada'; end if;
  if coalesce(_amount_cents,0) <= 0 then raise exception 'Valor inválido'; end if;
  if _amount_cents > _i.amount_cents - public.plan_invoice_received_cents(_i.id) then
    raise exception 'Valor acima do saldo da nota';
  end if;
  _rest := _amount_cents;
  for _c in select c.id, c.plan_expected_cents - public.charge_received_plan_cents(c.id) as saldo
              from public.charges c where c.plan_invoice_id = _i.id and c.status = 'ativa' order by c.due_date, c.id loop
    exit when _rest <= 0;
    continue when _c.saldo <= 0;
    _part := least(_rest, _c.saldo);
    perform public.register_plan_payment(_c.id, _part, _paid_on, _method,
      coalesce(nullif(btrim(coalesce(_notes,'')),''), 'Nota ' || _i.number), md5(_request_id::text || _c.id::text)::uuid);
    _rest := _rest - _part;
  end loop;
  _rec := public.plan_invoice_received_cents(_i.id);
  update public.plan_invoices set status = case when _rec >= amount_cents then 'recebida' else 'recebida_parcial' end
   where id = _i.id;
  return _amount_cents - _rest;
end $$;

revoke all on function public.save_patient_authorization(uuid,text,date,date,integer,integer,integer,uuid,text,text,uuid) from public, anon;
revoke all on function public.list_patient_authorizations(uuid) from public, anon;
revoke all on function public.list_plan_closing(uuid,uuid[],date,uuid) from public, anon;
revoke all on function public.create_plan_invoice(uuid[],text,date,date,date,uuid) from public, anon;
revoke all on function public.list_plan_invoices(uuid,uuid[],text) from public, anon;
revoke all on function public.register_plan_invoice_payment(uuid,integer,date,text,text,uuid) from public, anon;
grant execute on function public.save_patient_authorization(uuid,text,date,date,integer,integer,integer,uuid,text,text,uuid) to authenticated;
grant execute on function public.list_patient_authorizations(uuid) to authenticated;
grant execute on function public.list_plan_closing(uuid,uuid[],date,uuid) to authenticated;
grant execute on function public.create_plan_invoice(uuid[],text,date,date,date,uuid) to authenticated;
grant execute on function public.list_plan_invoices(uuid,uuid[],text) to authenticated;
grant execute on function public.register_plan_invoice_payment(uuid,integer,date,text,text,uuid) to authenticated;