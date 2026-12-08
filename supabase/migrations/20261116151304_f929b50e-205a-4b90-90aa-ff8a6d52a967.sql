alter table public.charge_payments add column if not exists request_line_index integer not null default 0;
drop index if exists public.charge_payments_request_idx;
create unique index charge_payments_request_idx on public.charge_payments (charge_id, request_id, request_line_index) where request_id is not null;

create or replace function public.register_charge_payments(_charge_id uuid, _paid_on date, _lines jsonb, _notes text default null, _request_id uuid default null)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare _c public.charges%rowtype; _saldo integer; _total integer := 0; _n integer := 0;
        _linha jsonb; _valor integer; _metodo text; _idx integer;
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
  for _linha, _idx in select e.value, (e.ord - 1)::integer from jsonb_array_elements(_lines) with ordinality as e(value, ord) loop
    insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method,
                                        notes, request_id, request_line_index, created_by, source)
    values (_c.clinic_id, _c.id, (_linha->>'amount_cents')::integer, coalesce(_paid_on, current_date),
            _linha->>'method', nullif(btrim(coalesce(_notes,'')), ''), _request_id, _idx, auth.uid(), 'particular');
    perform public.log_charge_event(_c.id, _c.clinic_id, 'recebimento',
                                    (_linha->>'amount_cents')::integer, _linha->>'method');
    _n := _n + 1;
  end loop;
  return _n;
end $function$;