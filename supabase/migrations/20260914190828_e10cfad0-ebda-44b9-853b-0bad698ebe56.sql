-- ============================================================ FINANCEIRO B --
-- Fechamento mensal por clínica + módulo, saldo inicial/final, bloqueio e histórico.

create table if not exists public.finance_periods (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  competence date not null,
  status text not null default 'aberto' check (status in ('aberto','fechado')),
  opening_cents bigint not null default 0,
  income_cents bigint not null default 0,
  expense_cents bigint not null default 0,
  result_cents bigint not null default 0,
  closing_cents bigint not null default 0,
  closings integer not null default 0,
  closed_by uuid,
  closed_at timestamptz,
  reopened_by uuid,
  reopened_at timestamptz,
  reopen_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_periods_competence_first_day check (competence = date_trunc('month', competence)::date),
  constraint finance_periods_unq unique (clinic_id, module_id, competence)
);

grant select, insert, update on public.finance_periods to authenticated;
grant all on public.finance_periods to service_role;
alter table public.finance_periods enable row level security;
-- sem policies: leitura/escrita somente pelas RPCs SECURITY DEFINER abaixo.

create index if not exists finance_periods_scope_idx
  on public.finance_periods (clinic_id, module_id, competence);

drop trigger if exists finance_periods_updated_at on public.finance_periods;
create trigger finance_periods_updated_at
  before update on public.finance_periods
  for each row execute function public.set_updated_at();

-- auditoria: um registro por fechamento/reabertura, nunca sobrescrito
create table if not exists public.finance_period_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  period_id uuid not null references public.finance_periods(id),
  competence date not null,
  action text not null check (action in ('saldo_inicial','fechado','reaberto')),
  version integer not null default 0,
  opening_cents bigint,
  income_cents bigint,
  expense_cents bigint,
  result_cents bigint,
  closing_cents bigint,
  reason text,
  actor uuid,
  created_at timestamptz not null default now()
);

grant select, insert on public.finance_period_events to authenticated;
grant all on public.finance_period_events to service_role;
alter table public.finance_period_events enable row level security;
-- sem policies: leitura somente pela RPC autorizada abaixo.

create index if not exists finance_period_events_scope_idx
  on public.finance_period_events (clinic_id, module_id, competence, created_at desc);

-- ------------------------------------------------------------- helpers ------

create or replace function public.finance_period_is_closed(_clinic_id uuid, _module_id uuid, _d date)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.finance_periods p
     where p.clinic_id = _clinic_id and p.module_id = _module_id
       and p.competence = date_trunc('month', _d)::date
       and p.status = 'fechado'
  );
$$;
revoke all on function public.finance_period_is_closed(uuid, uuid, date) from public, anon, authenticated;

create or replace function public.assert_period_open(_clinic_id uuid, _module_id uuid, _d date)
returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  if _d is not null and public.finance_period_is_closed(_clinic_id, _module_id, _d) then
    raise exception 'Mês já fechado neste módulo (%): reabra o mês para alterar valores dessa data.',
      to_char(_d, 'MM/YYYY');
  end if;
end $$;
revoke all on function public.assert_period_open(uuid, uuid, date) from public, anon, authenticated;

-- último mês fechado do módulo (null quando nunca houve fechamento)
create or replace function public.finance_last_closed(_clinic_id uuid, _module_id uuid)
returns date language sql stable security definer set search_path to 'public' as $$
  select max(p.competence) from public.finance_periods p
   where p.clinic_id = _clinic_id and p.module_id = _module_id and p.status = 'fechado';
$$;
revoke all on function public.finance_last_closed(uuid, uuid) from public, anon, authenticated;

-- totais realizados de UM módulo no mês (sem checagem de permissão: uso interno)
create or replace function public.finance_period_totals(_clinic_id uuid, _module_id uuid, _competence date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with lim as (
    select date_trunc('month', _competence)::date as ini,
           (date_trunc('month', _competence) + interval '1 month - 1 day')::date as fim
  ), mov as (
    select e.kind, e.amount_cents, e.effective_date as d
      from public.finance_entries e
     where e.clinic_id = _clinic_id and e.module_id = _module_id and e.status = 'realizado'
    union all
    select 'entrada', p.amount_cents, p.paid_on
      from public.charge_payments p join public.charges ch on ch.id = p.charge_id
     where ch.clinic_id = _clinic_id and ch.module_id = _module_id
    union all
    select 'saida', r.amount_cents, r.refunded_on
      from public.charge_refunds r join public.charges ch on ch.id = r.charge_id
     where ch.clinic_id = _clinic_id and ch.module_id = _module_id
  ), per as (
    select m.* from mov m, lim l where m.d >= l.ini and m.d <= l.fim
  )
  select jsonb_build_object(
    'entradas', coalesce((select sum(amount_cents)::bigint from per where kind = 'entrada'), 0),
    'saidas',   coalesce((select sum(amount_cents)::bigint from per where kind = 'saida'), 0)
  );
$$;
revoke all on function public.finance_period_totals(uuid, uuid, date) from public, anon, authenticated;

-- saldo inicial: do mês anterior quando fechado, senão o valor informado
create or replace function public.finance_period_opening(_clinic_id uuid, _module_id uuid, _competence date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _ant public.finance_periods; _atual public.finance_periods; _c date;
begin
  _c := date_trunc('month', _competence)::date;
  select * into _ant from public.finance_periods
   where clinic_id = _clinic_id and module_id = _module_id
     and competence = (_c - interval '1 month')::date;
  if _ant.id is not null and _ant.status = 'fechado' then
    return jsonb_build_object('cents', _ant.closing_cents, 'locked', true);
  end if;
  select * into _atual from public.finance_periods
   where clinic_id = _clinic_id and module_id = _module_id and competence = _c;
  return jsonb_build_object('cents', coalesce(_atual.opening_cents, 0), 'locked', false);
end $$;
revoke all on function public.finance_period_opening(uuid, uuid, date) from public, anon, authenticated;

-- ------------------------------------------------------------- leituras -----

create or replace function public.finance_period_get(_clinic_id uuid, _module_id uuid, _competence date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _c date; _mes_atual date; _row public.finance_periods; _t jsonb; _ab jsonb; _ult date;
        _ent bigint; _sai bigint; _ini bigint; _pend_c bigint; _pend_v bigint; _venc_c bigint; _venc_v bigint;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.ver') then
    raise exception 'Sem permissão para ver o financeiro deste módulo.';
  end if;
  _c := date_trunc('month', _competence)::date;
  _mes_atual := date_trunc('month', (now() at time zone public.clinic_timezone(_clinic_id))::date)::date;
  _ult := public.finance_last_closed(_clinic_id, _module_id);
  select * into _row from public.finance_periods
   where clinic_id = _clinic_id and module_id = _module_id and competence = _c;

  select count(*), coalesce(sum(amount_cents)::bigint, 0) into _pend_c, _pend_v
    from public.finance_payables
   where clinic_id = _clinic_id and module_id = _module_id and status = 'pendente'
     and due_date >= _c and due_date < (_c + interval '1 month')::date;
  select count(*), coalesce(sum(amount_cents)::bigint, 0) into _venc_c, _venc_v
    from public.finance_payables
   where clinic_id = _clinic_id and module_id = _module_id and status = 'pendente'
     and due_date >= _c and due_date < least(current_date, (_c + interval '1 month')::date);

  if _row.id is not null and _row.status = 'fechado' then
    return jsonb_build_object(
      'status', 'fechado',
      'openingCents', _row.opening_cents, 'openingLocked', true,
      'entradasCents', _row.income_cents, 'saidasCents', _row.expense_cents,
      'resultadoCents', _row.result_cents, 'saldoFinalCents', _row.closing_cents,
      'closings', _row.closings, 'closedAt', _row.closed_at,
      'reopenReason', _row.reopen_reason, 'reopenedAt', _row.reopened_at,
      'pendentesCount', _pend_c, 'pendentesCents', _pend_v,
      'vencidasCount', _venc_c, 'vencidasCents', _venc_v,
      'futuro', _c > _mes_atual,
      'podeFechar', false,
      'podeReabrir', (_ult is not null and _c = _ult),
      'proximoFechavel', to_char(coalesce(_ult + interval '1 month', _c), 'YYYY-MM')
    );
  end if;

  _t := public.finance_period_totals(_clinic_id, _module_id, _c);
  _ab := public.finance_period_opening(_clinic_id, _module_id, _c);
  _ent := (_t->>'entradas')::bigint;
  _sai := (_t->>'saidas')::bigint;
  _ini := (_ab->>'cents')::bigint;

  return jsonb_build_object(
    'status', 'aberto',
    'openingCents', _ini, 'openingLocked', (_ab->>'locked')::boolean,
    'entradasCents', _ent, 'saidasCents', _sai,
    'resultadoCents', _ent - _sai, 'saldoFinalCents', _ini + _ent - _sai,
    'closings', coalesce(_row.closings, 0), 'closedAt', null,
    'reopenReason', _row.reopen_reason, 'reopenedAt', _row.reopened_at,
    'pendentesCount', _pend_c, 'pendentesCents', _pend_v,
    'vencidasCount', _venc_c, 'vencidasCents', _venc_v,
    'futuro', _c > _mes_atual,
    'podeFechar', (_c <= _mes_atual and (_ult is null or _c = (_ult + interval '1 month')::date)),
    'podeReabrir', false,
    'proximoFechavel', to_char(coalesce((_ult + interval '1 month')::date, _c), 'YYYY-MM')
  );
end $$;
revoke all on function public.finance_period_get(uuid, uuid, date) from public, anon;
grant execute on function public.finance_period_get(uuid, uuid, date) to authenticated;

create or replace function public.finance_period_history(_clinic_id uuid, _module_ids uuid[] default null, _months integer default 12)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _out jsonb := '[]'::jsonb; _m record; _i integer; _c date; _row public.finance_periods;
        _t jsonb; _ab jsonb; _ent bigint; _sai bigint; _ini bigint; _n integer; _base date;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  _n := least(greatest(coalesce(_months, 12), 1), 12);
  _base := date_trunc('month', (now() at time zone public.clinic_timezone(_clinic_id))::date)::date;
  for _m in
    select cm.id, cm.name from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
     order by cm.name
  loop
    for _i in reverse (_n - 1)..0 loop
      _c := (_base - make_interval(months => _i))::date;
      select * into _row from public.finance_periods
       where clinic_id = _clinic_id and module_id = _m.id and competence = _c;
      if _row.id is not null and _row.status = 'fechado' then
        _ini := _row.opening_cents; _ent := _row.income_cents; _sai := _row.expense_cents;
      else
        _t := public.finance_period_totals(_clinic_id, _m.id, _c);
        _ab := public.finance_period_opening(_clinic_id, _m.id, _c);
        _ent := (_t->>'entradas')::bigint; _sai := (_t->>'saidas')::bigint; _ini := (_ab->>'cents')::bigint;
      end if;
      _out := _out || jsonb_build_object(
        'competence', to_char(_c, 'YYYY-MM'),
        'moduleId', _m.id, 'moduleName', _m.name,
        'status', coalesce(_row.status, 'aberto'),
        'openingCents', _ini, 'entradasCents', _ent, 'saidasCents', _sai,
        'resultadoCents', _ent - _sai, 'saldoFinalCents', _ini + _ent - _sai
      );
    end loop;
  end loop;
  return _out;
end $$;
revoke all on function public.finance_period_history(uuid, uuid[], integer) from public, anon;
grant execute on function public.finance_period_history(uuid, uuid[], integer) to authenticated;

-- histórico de auditoria do período (somente por RPC autorizada)
create or replace function public.list_finance_period_events(_clinic_id uuid, _module_id uuid, _competence date default null, _limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _out jsonb;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.ver') then
    raise exception 'Sem permissão para ver o financeiro deste módulo.';
  end if;
  select coalesce(jsonb_agg(x order by x->>'createdAt' desc), '[]'::jsonb) into _out from (
    select jsonb_build_object(
      'id', e.id,
      'competence', to_char(e.competence, 'YYYY-MM'),
      'action', e.action,
      'version', e.version,
      'openingCents', e.opening_cents,
      'entradasCents', e.income_cents,
      'saidasCents', e.expense_cents,
      'resultadoCents', e.result_cents,
      'saldoFinalCents', e.closing_cents,
      'reason', e.reason,
      'createdAt', e.created_at
    ) as x
      from public.finance_period_events e
     where e.clinic_id = _clinic_id and e.module_id = _module_id
       and (_competence is null or e.competence = date_trunc('month', _competence)::date)
     order by e.created_at desc
     limit least(greatest(coalesce(_limit, 50), 1), 200)
  ) s;
  return _out;
end $$;
revoke all on function public.list_finance_period_events(uuid, uuid, date, integer) from public, anon;
grant execute on function public.list_finance_period_events(uuid, uuid, date, integer) to authenticated;

-- ------------------------------------------------------------- mutações -----

create or replace function public.finance_period_set_opening(_clinic_id uuid, _module_id uuid, _competence date, _opening_cents bigint)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare _c date; _ab jsonb; _row public.finance_periods;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.lancamentos_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _opening_cents is null then raise exception 'Informe o saldo inicial.'; end if;
  _c := date_trunc('month', _competence)::date;
  if public.finance_period_is_closed(_clinic_id, _module_id, _c) then
    raise exception 'Mês fechado: reabra o mês para alterar o saldo inicial.';
  end if;
  _ab := public.finance_period_opening(_clinic_id, _module_id, _c);
  if (_ab->>'locked')::boolean then
    raise exception 'O saldo inicial vem do saldo final do mês anterior já fechado.';
  end if;

  insert into public.finance_periods (clinic_id, module_id, competence, opening_cents)
  values (_clinic_id, _module_id, _c, _opening_cents)
  on conflict (clinic_id, module_id, competence)
  do update set opening_cents = excluded.opening_cents, updated_at = now();

  select * into _row from public.finance_periods
   where clinic_id = _clinic_id and module_id = _module_id and competence = _c;

  insert into public.finance_period_events (clinic_id, module_id, period_id, competence, action,
    version, opening_cents, actor)
  values (_clinic_id, _module_id, _row.id, _c, 'saldo_inicial', _row.closings, _opening_cents, auth.uid());

  perform public.log_finance_event(_clinic_id, _module_id, 'periodo', _row.id, 'saldo_inicial', null);
  return public.finance_period_get(_clinic_id, _module_id, _c);
end $$;
revoke all on function public.finance_period_set_opening(uuid, uuid, date, bigint) from public, anon;
grant execute on function public.finance_period_set_opening(uuid, uuid, date, bigint) to authenticated;

create or replace function public.close_finance_period(_clinic_id uuid, _module_id uuid, _competence date)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare _c date; _mes_atual date; _t jsonb; _ab jsonb; _ent bigint; _sai bigint; _ini bigint;
        _id uuid; _row public.finance_periods; _ult date; _versao integer;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.lancamentos_gerenciar') then
    raise exception 'Sem permissão para fechar o mês neste módulo.';
  end if;
  if not exists (select 1 from public.clinic_modules cm
                  where cm.id = _module_id and cm.clinic_id = _clinic_id and cm.active) then
    raise exception 'Módulo inativo ou fora desta clínica.';
  end if;
  _c := date_trunc('month', _competence)::date;
  _mes_atual := date_trunc('month', (now() at time zone public.clinic_timezone(_clinic_id))::date)::date;
  if _c > _mes_atual then raise exception 'Não é possível fechar um mês futuro.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(_clinic_id::text || _module_id::text, 0));

  select * into _row from public.finance_periods
   where clinic_id = _clinic_id and module_id = _module_id and competence = _c for update;
  if _row.id is not null and _row.status = 'fechado' then
    return public.finance_period_get(_clinic_id, _module_id, _c);
  end if;

  if exists (select 1 from public.finance_periods p
              where p.clinic_id = _clinic_id and p.module_id = _module_id
                and p.status = 'fechado' and p.competence > _c) then
    raise exception 'Existe mês posterior já fechado: reabra os meses seguintes antes de fechar este.';
  end if;

  _ult := public.finance_last_closed(_clinic_id, _module_id);
  if _ult is not null and _c <> (_ult + interval '1 month')::date then
    raise exception 'Os meses devem ser fechados em sequência: o próximo é %.',
      to_char((_ult + interval '1 month')::date, 'MM/YYYY');
  end if;

  _t := public.finance_period_totals(_clinic_id, _module_id, _c);
  _ab := public.finance_period_opening(_clinic_id, _module_id, _c);
  _ent := (_t->>'entradas')::bigint; _sai := (_t->>'saidas')::bigint; _ini := (_ab->>'cents')::bigint;

  insert into public.finance_periods (clinic_id, module_id, competence, status, opening_cents,
    income_cents, expense_cents, result_cents, closing_cents, closings, closed_by, closed_at)
  values (_clinic_id, _module_id, _c, 'fechado', _ini, _ent, _sai, _ent - _sai, _ini + _ent - _sai,
    1, auth.uid(), now())
  on conflict (clinic_id, module_id, competence) do update
    set status = 'fechado', opening_cents = _ini, income_cents = _ent, expense_cents = _sai,
        result_cents = _ent - _sai, closing_cents = _ini + _ent - _sai,
        closings = public.finance_periods.closings + 1,
        closed_by = auth.uid(), closed_at = now(), updated_at = now()
  returning id, closings into _id, _versao;

  insert into public.finance_period_events (clinic_id, module_id, period_id, competence, action,
    version, opening_cents, income_cents, expense_cents, result_cents, closing_cents, actor)
  values (_clinic_id, _module_id, _id, _c, 'fechado', _versao, _ini, _ent, _sai, _ent - _sai, _ini + _ent - _sai, auth.uid());

  perform public.log_finance_event(_clinic_id, _module_id, 'periodo', _id, 'fechado', null);
  return public.finance_period_get(_clinic_id, _module_id, _c);
end $$;
revoke all on function public.close_finance_period(uuid, uuid, date) from public, anon;
grant execute on function public.close_finance_period(uuid, uuid, date) to authenticated;

create or replace function public.reopen_finance_period(_clinic_id uuid, _module_id uuid, _competence date, _reason text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare _c date; _row public.finance_periods; _ult date;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if coalesce(public.clinic_role_of(_clinic_id), '') not in ('owner','admin') then
    raise exception 'Somente proprietário ou administrador da clínica pode reabrir o mês.';
  end if;
  if nullif(btrim(coalesce(_reason,'')), '') is null then
    raise exception 'Informe o motivo da reabertura.';
  end if;
  _c := date_trunc('month', _competence)::date;
  perform pg_advisory_xact_lock(hashtextextended(_clinic_id::text || _module_id::text, 0));
  select * into _row from public.finance_periods
   where clinic_id = _clinic_id and module_id = _module_id and competence = _c for update;
  if _row.id is null then raise exception 'Mês não encontrado.'; end if;
  if _row.status = 'aberto' then return public.finance_period_get(_clinic_id, _module_id, _c); end if;

  _ult := public.finance_last_closed(_clinic_id, _module_id);
  if _ult is not null and _c <> _ult then
    raise exception 'Só é possível reabrir o último mês fechado (%). Reabra de trás para frente.',
      to_char(_ult, 'MM/YYYY');
  end if;

  update public.finance_periods
     set status = 'aberto', reopened_by = auth.uid(), reopened_at = now(),
         reopen_reason = btrim(_reason), updated_at = now()
   where id = _row.id;

  insert into public.finance_period_events (clinic_id, module_id, period_id, competence, action,
    version, opening_cents, income_cents, expense_cents, result_cents, closing_cents, reason, actor)
  values (_clinic_id, _module_id, _row.id, _c, 'reaberto', _row.closings, _row.opening_cents,
    _row.income_cents, _row.expense_cents, _row.result_cents, _row.closing_cents, btrim(_reason), auth.uid());

  perform public.log_finance_event(_clinic_id, _module_id, 'periodo', _row.id, 'reaberto', null);
  return public.finance_period_get(_clinic_id, _module_id, _c);
end $$;
revoke all on function public.reopen_finance_period(uuid, uuid, date, text) from public, anon;
grant execute on function public.reopen_finance_period(uuid, uuid, date, text) to authenticated;

-- ------------------------------------ bloqueio nas RPCs financeiras existentes

create or replace function public.save_finance_entry(_clinic_id uuid, _module_id uuid, _kind text, _category_id uuid, _description text, _amount_cents integer, _competence_date date, _effective_date date, _status text, _request_id uuid, _notes text default null, _id uuid default null, _cost_type text default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _res uuid; _cat record; _ct text; _atual public.finance_entries;
begin
  if _id is not null then
    select * into _atual from public.finance_entries where id = _id;
    if _atual is null or _atual.clinic_id <> _clinic_id then raise exception 'Lançamento não encontrado.'; end if;
    if not public.has_module_perm(_atual.clinic_id, _atual.module_id, 'financeiro.lancamentos_gerenciar') then
      raise exception 'Sem permissão para esta ação neste módulo.';
    end if;
    perform public.assert_period_open(_atual.clinic_id, _atual.module_id, _atual.effective_date);
  end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.lancamentos_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  perform public.assert_period_open(_clinic_id, _module_id, _effective_date);
  if _amount_cents is null or _amount_cents <= 0 then raise exception 'Valor deve ser maior que zero.'; end if;
  if _kind not in ('entrada','saida') then raise exception 'Tipo inválido.'; end if;
  if _status not in ('previsto','realizado') then raise exception 'Situação inválida.'; end if;
  if _kind = 'saida' then
    _ct := coalesce(_cost_type, 'variavel');
    if _ct not in ('fixo','variavel') then raise exception 'Informe se a despesa é fixa ou variável.'; end if;
  else
    _ct := null;
  end if;
  select * into _cat from public.finance_categories
   where id = _category_id and clinic_id = _clinic_id and module_id = _module_id;
  if _cat is null then raise exception 'Categoria não encontrada neste módulo.'; end if;
  if _cat.kind <> _kind then raise exception 'Categoria incompatível com o tipo do lançamento.'; end if;

  if _id is null then
    select id into _res from public.finance_entries where clinic_id = _clinic_id and request_id = _request_id;
    if _res is not null then return _res; end if;
    insert into public.finance_entries(clinic_id, module_id, kind, category_id, description,
      amount_cents, competence_date, effective_date, status, notes, request_id, created_by, cost_type)
    values (_clinic_id, _module_id, _kind, _category_id, btrim(_description), _amount_cents,
      _competence_date, _effective_date, _status, nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid(), _ct)
    returning id into _res;
    perform public.log_finance_event(_clinic_id, _module_id, 'lancamento', _res, 'criado', _amount_cents);
  else
    update public.finance_entries
       set module_id = _module_id, kind = _kind, category_id = _category_id,
           description = btrim(_description), amount_cents = _amount_cents,
           competence_date = _competence_date, effective_date = _effective_date,
           status = _status, notes = nullif(btrim(coalesce(_notes,'')), ''), cost_type = _ct
     where id = _id and clinic_id = _clinic_id and status = 'previsto' and payable_id is null
     returning id into _res;
    if _res is null then raise exception 'Só é possível editar lançamento previsto criado manualmente.'; end if;
    perform public.log_finance_event(_clinic_id, _module_id, 'lancamento', _res, 'editado', _amount_cents);
  end if;
  return _res;
end;
$function$;

create or replace function public.cancel_finance_entry(_id uuid, _reason text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_entries;
begin
  select * into _row from public.finance_entries where id = _id;
  if _row is null then raise exception 'Lançamento não encontrado.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.lancamentos_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelado' then return; end if;
  if _row.payable_id is not null then
    raise exception 'Saída de conta a pagar é cancelada pela própria conta.';
  end if;
  perform public.assert_period_open(_row.clinic_id, _row.module_id, _row.effective_date);
  update public.finance_entries set status = 'cancelado', cancel_reason = btrim(_reason) where id = _id;
  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'lancamento', _id, 'cancelado', _row.amount_cents);
end;
$function$;

create or replace function public.save_payable(_clinic_id uuid, _module_id uuid, _category_id uuid, _description text, _amount_cents integer, _due_date date, _request_id uuid, _supplier text default null, _notes text default null, _id uuid default null, _cost_type text default 'variavel', _is_recurring boolean default false)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _res uuid; _cat record; _atual public.finance_payables;
begin
  if _id is not null then
    select * into _atual from public.finance_payables where id = _id;
    if _atual is null or _atual.clinic_id <> _clinic_id then raise exception 'Conta não encontrada.'; end if;
    if not public.has_module_perm(_atual.clinic_id, _atual.module_id, 'financeiro.contas_pagar_gerenciar') then
      raise exception 'Sem permissão para esta ação neste módulo.';
    end if;
    perform public.assert_period_open(_atual.clinic_id, _atual.module_id, _atual.due_date);
  end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  perform public.assert_period_open(_clinic_id, _module_id, _due_date);
  if _amount_cents is null or _amount_cents <= 0 then raise exception 'Valor deve ser maior que zero.'; end if;
  if coalesce(_cost_type,'') not in ('fixo','variavel') then raise exception 'Informe se a despesa é fixa ou variável.'; end if;
  select * into _cat from public.finance_categories
   where id = _category_id and clinic_id = _clinic_id and module_id = _module_id;
  if _cat is null then raise exception 'Categoria não encontrada neste módulo.'; end if;
  if _cat.kind <> 'saida' then raise exception 'Conta a pagar exige categoria de saída.'; end if;

  if _id is null then
    select id into _res from public.finance_payables where clinic_id = _clinic_id and request_id = _request_id;
    if _res is not null then return _res; end if;
    insert into public.finance_payables(clinic_id, module_id, category_id, description, supplier,
      amount_cents, due_date, notes, request_id, created_by, cost_type, is_recurring)
    values (_clinic_id, _module_id, _category_id, btrim(_description), nullif(btrim(coalesce(_supplier,'')), ''),
      _amount_cents, _due_date, nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid(),
      _cost_type, coalesce(_is_recurring,false))
    returning id into _res;
    perform public.log_finance_event(_clinic_id, _module_id, 'conta', _res, 'criada', _amount_cents);
  else
    update public.finance_payables
       set module_id = _module_id, category_id = _category_id, description = btrim(_description),
           supplier = nullif(btrim(coalesce(_supplier,'')), ''), amount_cents = _amount_cents,
           due_date = _due_date, notes = nullif(btrim(coalesce(_notes,'')), ''),
           cost_type = _cost_type, is_recurring = coalesce(_is_recurring,false)
     where id = _id and clinic_id = _clinic_id and status = 'pendente'
     returning id into _res;
    if _res is null then raise exception 'Só é possível editar conta pendente.'; end if;
    perform public.log_finance_event(_clinic_id, _module_id, 'conta', _res, 'editada', _amount_cents);
  end if;
  return _res;
end;
$function$;

create or replace function public.cancel_payable(_id uuid, _reason text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_payables;
begin
  select * into _row from public.finance_payables where id = _id for update;
  if _row is null then raise exception 'Conta não encontrada.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelada' then return; end if;
  if _row.status = 'paga' then raise exception 'Conta já paga não pode ser cancelada; registre a correção financeira.'; end if;
  perform public.assert_period_open(_row.clinic_id, _row.module_id, _row.due_date);
  update public.finance_payables set status = 'cancelada', cancel_reason = btrim(_reason) where id = _id;
  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _id, 'cancelada', _row.amount_cents);
end;
$function$;

create or replace function public.pay_payable(_id uuid, _paid_on date, _request_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_payables; _entry uuid; _data date;
begin
  select * into _row from public.finance_payables where id = _id for update;
  if _row is null then raise exception 'Conta não encontrada.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelada' then raise exception 'Conta cancelada não pode ser paga.'; end if;

  select id into _entry from public.finance_entries where payable_id = _id and status <> 'cancelado';
  if _entry is not null then return _entry; end if;

  _data := coalesce(_paid_on, current_date);
  perform public.assert_period_open(_row.clinic_id, _row.module_id, _data);

  insert into public.finance_entries(clinic_id, module_id, kind, category_id, description,
    amount_cents, competence_date, effective_date, status, payable_id, request_id, created_by, cost_type)
  values (_row.clinic_id, _row.module_id, 'saida', _row.category_id, _row.description,
    _row.amount_cents, _row.due_date, _data, 'realizado', _id, _request_id, auth.uid(),
    coalesce(_row.cost_type, 'variavel'))
  returning id into _entry;

  update public.finance_payables set status = 'paga', paid_on = _data where id = _id;
  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _id, 'paga', _row.amount_cents);
  return _entry;
end;
$function$;

create or replace function public.replicate_payable(_id uuid, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_payables; _new uuid; _dest date;
begin
  select * into _row from public.finance_payables where id = _id;
  if _row is null then raise exception 'Conta não encontrada.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelada' then raise exception 'Conta cancelada não pode ser replicada.'; end if;

  _dest := public.next_month_due(_row.due_date);
  perform public.assert_period_open(_row.clinic_id, _row.module_id, _dest);

  perform pg_advisory_xact_lock(hashtextextended(_id::text, 0));

  select id into _new from public.finance_payables where replicated_from_id = _id;
  if _new is not null then return _new; end if;

  insert into public.finance_payables(clinic_id, module_id, category_id, description, supplier,
    amount_cents, due_date, notes, request_id, created_by, cost_type, is_recurring, replicated_from_id, status)
  values (_row.clinic_id, _row.module_id, _row.category_id, _row.description, _row.supplier,
    _row.amount_cents, _dest, _row.notes,
    coalesce(_request_id, gen_random_uuid()), auth.uid(),
    coalesce(_row.cost_type,'variavel'), _row.is_recurring, _id, 'pendente')
  returning id into _new;

  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _new, 'replicada', _row.amount_cents);
  return _new;
end;
$function$;

create or replace function public.replicate_payables(_ids uuid[])
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_payables; _i uuid; _criadas int := 0; _existentes int := 0; _new uuid;
begin
  if _ids is null or array_length(_ids,1) is null then raise exception 'Selecione ao menos uma conta.'; end if;
  foreach _i in array _ids loop
    select * into _row from public.finance_payables where id = _i;
    if _row is null then raise exception 'Conta não encontrada.'; end if;
    if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
      raise exception 'Sem permissão para esta ação neste módulo.';
    end if;
    if _row.status = 'cancelada' then raise exception 'Conta cancelada não pode ser replicada.'; end if;
    if not _row.is_recurring then
      raise exception 'A preparação do próximo mês aceita somente contas marcadas como recorrentes.';
    end if;
    perform public.assert_period_open(_row.clinic_id, _row.module_id, public.next_month_due(_row.due_date));
  end loop;

  foreach _i in array _ids loop
    perform pg_advisory_xact_lock(hashtextextended(_i::text, 0));
    select id into _new from public.finance_payables where replicated_from_id = _i;
    if _new is not null then
      _existentes := _existentes + 1;
    else
      select * into _row from public.finance_payables where id = _i;
      insert into public.finance_payables(clinic_id, module_id, category_id, description, supplier,
        amount_cents, due_date, notes, request_id, created_by, cost_type, is_recurring, replicated_from_id, status)
      values (_row.clinic_id, _row.module_id, _row.category_id, _row.description, _row.supplier,
        _row.amount_cents, public.next_month_due(_row.due_date), _row.notes,
        gen_random_uuid(), auth.uid(), coalesce(_row.cost_type,'variavel'), _row.is_recurring, _i, 'pendente')
      returning id into _new;
      perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _new, 'replicada', _row.amount_cents);
      _criadas := _criadas + 1;
    end if;
  end loop;

  return jsonb_build_object('criadas', _criadas, 'existentes', _existentes);
end;
$function$;

create or replace function public.register_charge_payment(_charge_id uuid, _amount_cents integer, _paid_on date, _method text, _notes text default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _c public.charges%rowtype; _saldo integer; _id uuid; _data date;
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
  _data := coalesce(_paid_on, current_date);
  perform public.assert_period_open(_c.clinic_id, _c.module_id, _data);
  _saldo := (_c.amount_cents - _c.plan_expected_cents) - public.charge_received_particular_cents(_c.id);
  if _amount_cents > _saldo then raise exception 'Valor acima do saldo pendente'; end if;

  insert into public.charge_payments (clinic_id, charge_id, amount_cents, paid_on, method, notes, request_id, created_by, source)
  values (_c.clinic_id, _c.id, _amount_cents, _data, _method,
          nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid(), 'particular')
  returning id into _id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'recebimento', _amount_cents, _method);
  return _id;
end $function$;

create or replace function public.refund_charge_payment(_payment_id uuid, _amount_cents integer, _reason text, _refunded_on date default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _p public.charge_payments%rowtype; _c public.charges%rowtype; _disponivel integer; _id uuid; _data date;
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

  _data := coalesce(_refunded_on, current_date);
  perform public.assert_period_open(_c.clinic_id, _c.module_id, _data);

  insert into public.charge_refunds (clinic_id, charge_id, payment_id, amount_cents, reason, refunded_on, request_id, created_by)
  values (_c.clinic_id, _c.id, _payment_id, _amount_cents, btrim(_reason), _data, _request_id, auth.uid())
  returning id into _id;
  perform public.log_charge_event(_c.id, _c.clinic_id, 'estorno', _amount_cents, _reason);
  return _id;
end $function$;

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
  perform public.assert_period_open(_c.clinic_id, _c.module_id, _data);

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
