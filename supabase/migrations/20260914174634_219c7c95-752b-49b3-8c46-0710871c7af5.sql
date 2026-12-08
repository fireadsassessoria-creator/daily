-- 1) colunas aditivas
alter table public.finance_payables
  add column if not exists cost_type text not null default 'variavel',
  add column if not exists is_recurring boolean not null default false,
  add column if not exists replicated_from_id uuid references public.finance_payables(id);

alter table public.finance_entries
  add column if not exists cost_type text;

update public.finance_entries set cost_type = 'variavel' where kind = 'saida' and cost_type is null;
update public.finance_entries set cost_type = null where kind = 'entrada' and cost_type is not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'finance_payables_cost_type_check') then
    alter table public.finance_payables add constraint finance_payables_cost_type_check
      check (cost_type in ('fixo','variavel'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'finance_entries_cost_type_check') then
    alter table public.finance_entries add constraint finance_entries_cost_type_check
      check ((kind = 'saida' and cost_type in ('fixo','variavel')) or (kind = 'entrada' and cost_type is null));
  end if;
end $$;

create unique index if not exists finance_payables_replica_unq
  on public.finance_payables(replicated_from_id) where replicated_from_id is not null;
create index if not exists finance_payables_recurring_idx
  on public.finance_payables(clinic_id, module_id, is_recurring, due_date);

-- 2) save_payable com tipo de custo, recorrência e checagem no módulo original
drop function if exists public.save_payable(uuid,uuid,uuid,text,integer,date,uuid,text,text,uuid);
create function public.save_payable(_clinic_id uuid, _module_id uuid, _category_id uuid, _description text,
  _amount_cents integer, _due_date date, _request_id uuid, _supplier text default null,
  _notes text default null, _id uuid default null,
  _cost_type text default 'variavel', _is_recurring boolean default false)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _res uuid; _cat record; _atual public.finance_payables;
begin
  if _id is not null then
    select * into _atual from public.finance_payables where id = _id;
    if _atual is null or _atual.clinic_id <> _clinic_id then raise exception 'Conta não encontrada.'; end if;
    if not public.has_module_perm(_atual.clinic_id, _atual.module_id, 'financeiro.contas_pagar_gerenciar') then
      raise exception 'Sem permissão para esta ação neste módulo.';
    end if;
  end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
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
revoke all on function public.save_payable(uuid,uuid,uuid,text,integer,date,uuid,text,text,uuid,text,boolean) from public, anon;
grant execute on function public.save_payable(uuid,uuid,uuid,text,integer,date,uuid,text,text,uuid,text,boolean) to authenticated;

-- 3) save_finance_entry com tipo de custo e checagem no módulo original
drop function if exists public.save_finance_entry(uuid,uuid,text,uuid,text,integer,date,date,text,uuid,text,uuid);
create function public.save_finance_entry(_clinic_id uuid, _module_id uuid, _kind text, _category_id uuid,
  _description text, _amount_cents integer, _competence_date date, _effective_date date, _status text,
  _request_id uuid, _notes text default null, _id uuid default null, _cost_type text default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _res uuid; _cat record; _ct text; _atual public.finance_entries;
begin
  if _id is not null then
    select * into _atual from public.finance_entries where id = _id;
    if _atual is null or _atual.clinic_id <> _clinic_id then raise exception 'Lançamento não encontrado.'; end if;
    if not public.has_module_perm(_atual.clinic_id, _atual.module_id, 'financeiro.lancamentos_gerenciar') then
      raise exception 'Sem permissão para esta ação neste módulo.';
    end if;
  end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.lancamentos_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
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
revoke all on function public.save_finance_entry(uuid,uuid,text,uuid,text,integer,date,date,text,uuid,text,uuid,text) from public, anon;
grant execute on function public.save_finance_entry(uuid,uuid,text,uuid,text,integer,date,date,text,uuid,text,uuid,text) to authenticated;

-- 4) baixa herda o tipo de custo
create or replace function public.pay_payable(_id uuid, _paid_on date, _request_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_payables; _entry uuid;
begin
  select * into _row from public.finance_payables where id = _id for update;
  if _row is null then raise exception 'Conta não encontrada.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelada' then raise exception 'Conta cancelada não pode ser paga.'; end if;

  select id into _entry from public.finance_entries where payable_id = _id and status <> 'cancelado';
  if _entry is not null then return _entry; end if;

  insert into public.finance_entries(clinic_id, module_id, kind, category_id, description,
    amount_cents, competence_date, effective_date, status, payable_id, request_id, created_by, cost_type)
  values (_row.clinic_id, _row.module_id, 'saida', _row.category_id, _row.description,
    _row.amount_cents, _row.due_date, coalesce(_paid_on, current_date), 'realizado', _id, _request_id, auth.uid(),
    coalesce(_row.cost_type, 'variavel'))
  returning id into _entry;

  update public.finance_payables set status = 'paga', paid_on = coalesce(_paid_on, current_date) where id = _id;
  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _id, 'paga', _row.amount_cents);
  return _entry;
end;
$function$;

-- 5) helper interno de vencimento no mês seguinte
create or replace function public.next_month_due(_d date)
returns date language sql immutable set search_path to 'public' as $function$
  select (date_trunc('month', _d) + interval '1 month')::date
       + (least(extract(day from _d)::int,
                extract(day from (date_trunc('month', _d) + interval '2 month - 1 day'))::int) - 1);
$function$;
revoke all on function public.next_month_due(date) from public, anon, authenticated;

-- 6) listagem de contas com custo/recorrência/réplica
drop function if exists public.list_payables(uuid,uuid[],date,date,text,text,integer,integer);
create function public.list_payables(_clinic_id uuid, _module_ids uuid[] default null, _from date default null,
  _to date default null, _situacao text default null, _search text default null,
  _limit integer default 20, _offset integer default 0,
  _custo text default null, _recorrencia text default null)
returns table(id uuid, module_id uuid, module_name text, category_name text, description text, supplier text,
  amount_cents integer, due_date date, status text, paid_on date, notes text,
  cost_type text, is_recurring boolean, replicated_from_id uuid, has_replica boolean, total_count bigint)
language sql stable security definer set search_path to 'public' as $function$
  with base as (
    select p.*, m.name as module_name, c.name as category_name,
           exists(select 1 from public.finance_payables r where r.replicated_from_id = p.id) as has_replica
      from public.finance_payables p
      join public.clinic_modules m on m.id = p.module_id
      join public.finance_categories c on c.id = p.category_id
     where p.clinic_id = _clinic_id
       and (_module_ids is null or p.module_id = any(_module_ids))
       and public.has_module_perm(_clinic_id, p.module_id, 'financeiro.ver')
       and (_from is null or p.due_date >= _from)
       and (_to is null or p.due_date <= _to)
       and (_custo is null or _custo = 'todos' or p.cost_type = _custo)
       and (_recorrencia is null or _recorrencia = 'todas'
            or (_recorrencia = 'recorrentes' and p.is_recurring)
            or (_recorrencia = 'nao_recorrentes' and not p.is_recurring))
       and (nullif(btrim(coalesce(_search,'')), '') is null
            or p.description ilike '%' || btrim(_search) || '%'
            or coalesce(p.supplier,'') ilike '%' || btrim(_search) || '%')
  ), filtrada as (
    select * from base b
     where _situacao is null or _situacao = 'todas'
        or (_situacao = 'pendente' and b.status = 'pendente')
        or (_situacao = 'paga' and b.status = 'paga')
        or (_situacao = 'cancelada' and b.status = 'cancelada')
        or (_situacao = 'vencida' and b.status = 'pendente' and b.due_date < current_date)
  )
  select f.id, f.module_id, f.module_name, f.category_name, f.description, f.supplier,
         f.amount_cents, f.due_date, f.status, f.paid_on, f.notes,
         f.cost_type, f.is_recurring, f.replicated_from_id, f.has_replica,
         (select count(*) from filtrada) as total_count
    from filtrada f
   order by f.due_date desc, f.created_at desc
   limit greatest(coalesce(_limit, 20), 1) offset greatest(coalesce(_offset, 0), 0);
$function$;
revoke all on function public.list_payables(uuid,uuid[],date,date,text,text,integer,integer,text,text) from public, anon;
grant execute on function public.list_payables(uuid,uuid[],date,date,text,text,integer,integer,text,text) to authenticated;

-- 7) fluxo com tipo de custo
drop function if exists public.finance_flow(uuid,uuid[],date,date,text,text,text,integer,integer);
create function public.finance_flow(_clinic_id uuid, _module_ids uuid[] default null, _from date default null,
  _to date default null, _tipo text default null, _situacao text default null, _origem text default null,
  _limit integer default 30, _offset integer default 0, _custo text default null)
returns table(id uuid, occurred_on date, module_id uuid, module_name text, origin text, kind text, status text,
  description text, category_name text, amount_cents integer, cost_type text, total_count bigint)
language sql stable security definer set search_path to 'public' as $function$
  with escopo as (
    select cm.id, cm.name from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), tudo as (
    select e.id, e.effective_date as occurred_on, e.module_id, s.name as module_name,
           case when e.payable_id is null then 'manual' else 'conta' end as origin,
           e.kind, e.status, e.description, c.name as category_name, e.amount_cents, e.cost_type
      from public.finance_entries e
      join escopo s on s.id = e.module_id
      join public.finance_categories c on c.id = e.category_id
     where e.clinic_id = _clinic_id
    union all
    select pa.id, pa.due_date, pa.module_id, s.name,
           'conta', 'saida', 'previsto', pa.description, c.name, pa.amount_cents, pa.cost_type
      from public.finance_payables pa
      join escopo s on s.id = pa.module_id
      join public.finance_categories c on c.id = pa.category_id
     where pa.clinic_id = _clinic_id and pa.status = 'pendente'
    union all
    select p.id, p.paid_on, ch.module_id, s.name,
           'atendimento', 'entrada', 'realizado',
           'Recebimento do atendimento', 'Atendimentos', p.amount_cents, null
      from public.charge_payments p
      join public.charges ch on ch.id = p.charge_id
      join escopo s on s.id = ch.module_id
     where p.clinic_id = _clinic_id
    union all
    select r.id, r.refunded_on, ch.module_id, s.name,
           'atendimento', 'saida', 'realizado',
           'Estorno de recebimento', 'Atendimentos', r.amount_cents, null
      from public.charge_refunds r
      join public.charges ch on ch.id = r.charge_id
      join escopo s on s.id = ch.module_id
     where r.clinic_id = _clinic_id
  ), filtrada as (
    select * from tudo t
     where (_from is null or t.occurred_on >= _from)
       and (_to is null or t.occurred_on <= _to)
       and (_tipo is null or _tipo = 'todos' or t.kind = _tipo)
       and (_situacao is null or _situacao = 'todas' or t.status = _situacao)
       and (_origem is null or _origem = 'todas' or t.origin = _origem)
       and (_custo is null or _custo = 'todos' or t.cost_type = _custo)
  )
  select f.id, f.occurred_on, f.module_id, f.module_name, f.origin, f.kind, f.status,
         f.description, f.category_name, f.amount_cents, f.cost_type,
         (select count(*) from filtrada) as total_count
    from filtrada f
   order by f.occurred_on desc, f.description
   limit greatest(coalesce(_limit, 30), 1) offset greatest(coalesce(_offset, 0), 0);
$function$;
revoke all on function public.finance_flow(uuid,uuid[],date,date,text,text,text,integer,integer,text) from public, anon;
grant execute on function public.finance_flow(uuid,uuid[],date,date,text,text,text,integer,integer,text) to authenticated;

-- 8) resumo com saídas fixas/variáveis e vencidas dentro do período
create or replace function public.finance_summary(_clinic_id uuid, _module_ids uuid[] default null,
  _from date default null, _to date default null)
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), fluxo as (
    select e.kind, e.status, e.amount_cents, e.effective_date as d, e.cost_type
      from public.finance_entries e where e.clinic_id = _clinic_id and e.module_id in (select id from escopo)
    union all
    select 'saida', 'previsto', pa.amount_cents, pa.due_date, pa.cost_type
      from public.finance_payables pa
     where pa.clinic_id = _clinic_id and pa.module_id in (select id from escopo) and pa.status = 'pendente'
    union all
    select 'entrada', 'realizado', p.amount_cents, p.paid_on, null
      from public.charge_payments p join public.charges ch on ch.id = p.charge_id
     where p.clinic_id = _clinic_id and ch.module_id in (select id from escopo)
    union all
    select 'saida', 'realizado', r.amount_cents, r.refunded_on, null
      from public.charge_refunds r join public.charges ch on ch.id = r.charge_id
     where r.clinic_id = _clinic_id and ch.module_id in (select id from escopo)
  ), periodo as (
    select * from fluxo f where (_from is null or f.d >= _from) and (_to is null or f.d <= _to)
  ), vencidas as (
    select p.amount_cents from public.finance_payables p
     where p.clinic_id = _clinic_id and p.module_id in (select id from escopo)
       and p.status = 'pendente' and p.due_date < current_date
       and (_from is null or p.due_date >= _from)
       and (_to is null or p.due_date <= _to)
  )
  select jsonb_build_object(
    'entradasRealizadas', coalesce((select sum(amount_cents) from periodo where kind='entrada' and status='realizado'), 0),
    'saidasRealizadas',   coalesce((select sum(amount_cents) from periodo where kind='saida' and status='realizado'), 0),
    'saldoRealizado',
      coalesce((select sum(amount_cents) from periodo where kind='entrada' and status='realizado'), 0)
      - coalesce((select sum(amount_cents) from periodo where kind='saida' and status='realizado'), 0),
    'entradasPrevistas',  coalesce((select sum(amount_cents) from periodo where kind='entrada' and status='previsto'), 0),
    'saidasPrevistas',    coalesce((select sum(amount_cents) from periodo where kind='saida' and status='previsto'), 0),
    'saidasFixas', coalesce((select sum(amount_cents) from periodo where kind='saida' and status='realizado' and cost_type='fixo'), 0),
    'saidasVariaveis', coalesce((select sum(amount_cents) from periodo where kind='saida' and status='realizado' and cost_type='variavel'), 0),
    'contasVencidasCents', coalesce((select sum(amount_cents) from vencidas), 0),
    'contasVencidasCount', coalesce((select count(*) from vencidas), 0)
  );
$function$;

-- 9) replicação individual
create or replace function public.replicate_payable(_id uuid, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_payables; _new uuid;
begin
  select * into _row from public.finance_payables where id = _id;
  if _row is null then raise exception 'Conta não encontrada.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelada' then raise exception 'Conta cancelada não pode ser replicada.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(_id::text, 0));

  select id into _new from public.finance_payables where replicated_from_id = _id;
  if _new is not null then return _new; end if;

  insert into public.finance_payables(clinic_id, module_id, category_id, description, supplier,
    amount_cents, due_date, notes, request_id, created_by, cost_type, is_recurring, replicated_from_id, status)
  values (_row.clinic_id, _row.module_id, _row.category_id, _row.description, _row.supplier,
    _row.amount_cents, public.next_month_due(_row.due_date), _row.notes,
    coalesce(_request_id, gen_random_uuid()), auth.uid(),
    coalesce(_row.cost_type,'variavel'), _row.is_recurring, _id, 'pendente')
  returning id into _new;

  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _new, 'replicada', _row.amount_cents);
  return _new;
end;
$function$;
revoke all on function public.replicate_payable(uuid,uuid) from public, anon;
grant execute on function public.replicate_payable(uuid,uuid) to authenticated;

-- 10) replicação coletiva atômica, somente recorrentes
create or replace function public.replicate_payables(_ids uuid[])
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare _row public.finance_payables; _i uuid; _criadas int := 0; _existentes int := 0; _new uuid;
begin
  if _ids is null or array_length(_ids,1) is null then raise exception 'Selecione ao menos uma conta.'; end if;
  -- valida tudo antes de inserir qualquer item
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
revoke all on function public.replicate_payables(uuid[]) from public, anon;
grant execute on function public.replicate_payables(uuid[]) to authenticated;