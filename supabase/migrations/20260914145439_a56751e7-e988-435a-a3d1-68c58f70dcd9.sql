-- 1. Campos aditivos -------------------------------------------------------
alter table public.charges
  add column if not exists plan_requested_on date,
  add column if not exists plan_protocol text,
  add column if not exists plan_received_cents integer not null default 0,
  add column if not exists plan_last_received_on date;

alter table public.charges drop constraint if exists charges_plan_billing_check;
alter table public.charges add constraint charges_plan_billing_check
  check (plan_billing_status = any (array['nao_aplicavel','aguardando_faturamento','faturado','recebido_parcial','recebido']));

alter table public.charges drop constraint if exists charges_payer_coherence;
alter table public.charges add constraint charges_payer_coherence
  check (
    (payer = 'particular' and patient_plan_id is null and plan_id is null
      and plan_expected_cents = 0 and plan_billing_status = 'nao_aplicavel'
      and plan_received_cents = 0 and plan_requested_on is null and plan_protocol is null)
    or
    (payer = 'convenio' and patient_plan_id is not null and plan_id is not null
      and plan_expected_cents >= 0 and plan_expected_cents <= amount_cents
      and plan_billing_status in ('aguardando_faturamento','faturado','recebido_parcial','recebido')
      and plan_received_cents >= 0 and plan_received_cents <= plan_expected_cents)
  );

create index if not exists charges_plan_billing_idx
  on public.charges (clinic_id, module_id, payer, plan_billing_status);

alter table public.charge_payments
  add column if not exists source text not null default 'particular';
alter table public.charge_payments drop constraint if exists charge_payments_source_check;
alter table public.charge_payments add constraint charge_payments_source_check
  check (source in ('particular','convenio'));

-- 2. Helpers internos (sem EXECUTE para authenticated) ----------------------
create or replace function public.charge_received_particular_cents(_charge_id uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select coalesce((select sum(p.amount_cents) from public.charge_payments p
                    where p.charge_id = _charge_id and p.source = 'particular'), 0)
       - coalesce((select sum(r.amount_cents) from public.charge_refunds r
                     join public.charge_payments p on p.id = r.payment_id
                    where r.charge_id = _charge_id and p.source = 'particular'), 0);
$$;

create or replace function public.charge_received_plan_cents(_charge_id uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select coalesce((select sum(p.amount_cents) from public.charge_payments p
                    where p.charge_id = _charge_id and p.source = 'convenio'), 0)
       - coalesce((select sum(r.amount_cents) from public.charge_refunds r
                     join public.charge_payments p on p.id = r.payment_id
                    where r.charge_id = _charge_id and p.source = 'convenio'), 0);
$$;

revoke all on function public.charge_received_particular_cents(uuid) from public, anon, authenticated;
revoke all on function public.charge_received_plan_cents(uuid) from public, anon, authenticated;

-- 3. Recebimento particular usa apenas o saldo do paciente ------------------
create or replace function public.register_charge_payment(_charge_id uuid, _amount_cents integer, _paid_on date, _method text, _notes text default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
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
  _saldo := (_c.amount_cents - _c.plan_expected_cents) - public.charge_received_particular_cents(_c.id);
  if _amount_cents > _saldo then raise exception 'Valor acima do saldo pendente'; end if;

  insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method, notes, request_id, created_by, source)
  values (_c.clinic_id, _c.id, _amount_cents, coalesce(_paid_on, current_date), _method,
          nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid(), 'particular')
  returning id into _id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'recebimento', _amount_cents, _method);
  return _id;
end $function$;

create or replace function public.register_charge_payments(_charge_id uuid, _paid_on date, _lines jsonb, _notes text default null, _request_id uuid default null)
returns integer language plpgsql security definer set search_path to 'public' as $function$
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

  _saldo := (_c.amount_cents - _c.plan_expected_cents) - public.charge_received_particular_cents(_c.id);
  if _total > _saldo then raise exception 'Valor acima do saldo pendente'; end if;

  _n := 0;
  for _linha in select * from jsonb_array_elements(_lines) loop
    insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method,
                                        notes, request_id, created_by, source)
    values (_c.clinic_id, _c.id, (_linha->>'amount_cents')::integer, coalesce(_paid_on, current_date),
            _linha->>'method', nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid(), 'particular');
    perform public.log_charge_event(_c.id, _c.clinic_id, 'recebimento',
                                    (_linha->>'amount_cents')::integer, _linha->>'method');
    _n := _n + 1;
  end loop;
  return _n;
end $function$;

-- 4. Marcar como solicitado (sem caixa) -------------------------------------
create or replace function public.mark_charge_plan_billed(_charge_id uuid, _requested_on date default null, _protocol text default null, _request_id uuid default null)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare _c public.charges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _c from public.charges where id = _charge_id for update;
  if _c.id is null or not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.atendimento_ver') then
    raise exception 'Cobrança não encontrada';
  end if;
  if not public.has_module_perm(_c.clinic_id, _c.module_id, 'financeiro.cobranca_gerenciar') then
    raise exception 'Sem permissão para faturar convênio neste módulo';
  end if;
  if _c.payer <> 'convenio' then raise exception 'Cobrança particular não é faturada ao convênio'; end if;
  if _c.status <> 'ativa' then raise exception 'Cobrança cancelada não aceita faturamento'; end if;

  if _c.plan_billing_status <> 'aguardando_faturamento' then
    return false; -- já solicitada: reenvio não duplica nada
  end if;

  update public.charges
     set plan_billing_status = 'faturado',
         plan_requested_on = coalesce(_requested_on, (now() at time zone public.clinic_timezone(_c.clinic_id))::date),
         plan_protocol = nullif(btrim(coalesce(_protocol,'')), ''),
         updated_at = now()
   where id = _c.id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'convenio_faturado', _c.plan_expected_cents,
                                  nullif(btrim(coalesce(_protocol,'')), ''));
  return true;
end $function$;

-- 5. Repasse do convênio (entra no caixa, só após solicitação) --------------
create or replace function public.register_plan_payment(_charge_id uuid, _amount_cents integer, _paid_on date default null, _method text default 'transferencia', _notes text default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _c public.charges%rowtype; _saldo integer; _id uuid; _recebido integer; _data date;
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

  select id into _id from public.charge_payments
   where charge_id = _charge_id and request_id = _request_id;
  if _id is not null then return _id; end if;

  if _c.payer <> 'convenio' then raise exception 'Cobrança particular não recebe repasse de convênio'; end if;
  if _c.status <> 'ativa' then raise exception 'Cobrança cancelada não aceita novos recebimentos'; end if;
  if _c.plan_billing_status not in ('faturado','recebido_parcial') then
    raise exception 'Marque a solicitação ao convênio antes de registrar o repasse';
  end if;
  if _amount_cents is null or _amount_cents <= 0 then raise exception 'Valor inválido'; end if;
  if _method is null or btrim(_method) = '' then raise exception 'Informe a forma de pagamento'; end if;

  _saldo := _c.plan_expected_cents - public.charge_received_plan_cents(_c.id);
  if _amount_cents > _saldo then raise exception 'Valor acima do saldo esperado do convênio'; end if;

  _data := coalesce(_paid_on, (now() at time zone public.clinic_timezone(_c.clinic_id))::date);

  insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method, notes, request_id, created_by, source)
  values (_c.clinic_id, _c.id, _amount_cents, _data, _method,
          nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid(), 'convenio')
  returning id into _id;

  _recebido := public.charge_received_plan_cents(_c.id);
  update public.charges
     set plan_received_cents = _recebido,
         plan_last_received_on = _data,
         plan_billing_status = case when _recebido >= _c.plan_expected_cents then 'recebido' else 'recebido_parcial' end,
         updated_at = now()
   where id = _c.id;

  perform public.log_charge_event(_c.id, _c.clinic_id, 'convenio_repasse', _amount_cents, _method);
  return _id;
end $function$;

-- 6. Lista de convênios ------------------------------------------------------
create or replace function public.list_plan_charges(_clinic_id uuid, _module_ids uuid[] default null, _plan_id uuid default null, _from date default null, _to date default null, _situacao text default null, _search text default null, _limit integer default 20, _offset integer default 0)
returns table(charge_id uuid, appointment_id uuid, module_id uuid, module_name text, patient_name text,
              plan_name text, plan_operator text, starts_at timestamp with time zone, due_date date,
              amount_cents integer, plan_expected_cents integer, plan_received_cents integer,
              plan_billing_status text, plan_requested_on date, plan_protocol text,
              plan_last_received_on date, status text, total_count bigint)
language sql stable security definer set search_path to 'public' as $function$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), base as (
    select c.* from public.charges c
     where c.clinic_id = _clinic_id
       and c.payer = 'convenio'
       and c.module_id in (select id from escopo)
       and (_plan_id is null or c.plan_id = _plan_id)
       and (_from is null or c.due_date >= _from)
       and (_to is null or c.due_date <= _to)
       and (nullif(btrim(coalesce(_search,'')), '') is null
            or exists (select 1 from public.patients pa where pa.id = c.patient_id
                        and pa.name ilike '%' || btrim(_search) || '%'))
  ), filtrada as (
    select * from base b
     where _situacao is null or _situacao = 'todas' or b.plan_billing_status = _situacao
  )
  select f.id, f.appointment_id, f.module_id, m.name, pa.name, bp.name, bp.operator,
         a.starts_at, f.due_date, f.amount_cents, f.plan_expected_cents, f.plan_received_cents,
         f.plan_billing_status, f.plan_requested_on, f.plan_protocol, f.plan_last_received_on, f.status,
         (select count(*) from filtrada) as total_count
    from filtrada f
    join public.clinic_modules m on m.id = f.module_id
    join public.patients pa on pa.id = f.patient_id
    join public.budget_plans bp on bp.id = f.plan_id
    left join public.appointments a on a.id = f.appointment_id
   order by f.due_date desc, f.created_at desc
   limit greatest(coalesce(_limit, 20), 1) offset greatest(coalesce(_offset, 0), 0);
$function$;

-- 7. Resumo por responsável e operadora --------------------------------------
create or replace function public.plan_finance_summary(_clinic_id uuid, _module_ids uuid[] default null, _from date default null, _to date default null)
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), cob as (
    select c.*, public.charge_received_particular_cents(c.id) as rec_part
      from public.charges c
     where c.clinic_id = _clinic_id and c.status = 'ativa'
       and c.module_id in (select id from escopo)
       and (_from is null or c.due_date >= _from)
       and (_to is null or c.due_date <= _to)
  ), pag as (
    select p.source,
           sum(p.amount_cents)
             - coalesce((select sum(r.amount_cents) from public.charge_refunds r where r.payment_id = p.id), 0) as liquido
      from public.charge_payments p
      join public.charges c on c.id = p.charge_id
     where c.clinic_id = _clinic_id and c.module_id in (select id from escopo)
       and (_from is null or p.paid_on >= _from)
       and (_to is null or p.paid_on <= _to)
     group by p.id, p.source
  ), operadora as (
    select coalesce(bp.operator, 'Sem operadora') as operador, bp.name as plano,
           sum(c.plan_expected_cents) as esperado,
           sum(c.plan_received_cents) as recebido
      from cob c join public.budget_plans bp on bp.id = c.plan_id
     where c.payer = 'convenio'
     group by 1, 2
     order by 3 desc
  )
  select jsonb_build_object(
    'particularRecebido', coalesce((select sum(liquido) from pag where source = 'particular'), 0),
    'particularAberto', coalesce((select sum(greatest((c.amount_cents - c.plan_expected_cents) - c.rec_part, 0)) from cob c), 0),
    'convenioAguardando', coalesce((select sum(c.plan_expected_cents - c.plan_received_cents) from cob c
                                     where c.payer = 'convenio' and c.plan_billing_status = 'aguardando_faturamento'), 0),
    'convenioSolicitado', coalesce((select sum(c.plan_expected_cents - c.plan_received_cents) from cob c
                                     where c.payer = 'convenio' and c.plan_billing_status in ('faturado','recebido_parcial')), 0),
    'convenioRecebido', coalesce((select sum(liquido) from pag where source = 'convenio'), 0),
    'convenioSaldoEsperado', coalesce((select sum(c.plan_expected_cents - c.plan_received_cents) from cob c
                                        where c.payer = 'convenio'), 0),
    'porOperadora', coalesce((select jsonb_agg(jsonb_build_object(
                                'operador', operador, 'plano', plano,
                                'esperadoCents', esperado, 'recebidoCents', recebido,
                                'saldoCents', esperado - recebido)) from operadora), '[]'::jsonb)
  );
$function$;

revoke all on function public.mark_charge_plan_billed(uuid, date, text, uuid) from public, anon;
revoke all on function public.register_plan_payment(uuid, integer, date, text, text, uuid) from public, anon;
revoke all on function public.list_plan_charges(uuid, uuid[], uuid, date, date, text, text, integer, integer) from public, anon;
revoke all on function public.plan_finance_summary(uuid, uuid[], date, date) from public, anon;

grant execute on function public.mark_charge_plan_billed(uuid, date, text, uuid) to authenticated;
grant execute on function public.register_plan_payment(uuid, integer, date, text, text, uuid) to authenticated;
grant execute on function public.list_plan_charges(uuid, uuid[], uuid, date, date, text, text, integer, integer) to authenticated;
grant execute on function public.plan_finance_summary(uuid, uuid[], date, date) to authenticated;