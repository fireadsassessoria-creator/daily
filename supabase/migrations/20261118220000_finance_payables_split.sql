-- Contas a pagar: rateio de uma conta entre vários módulos.
--
-- Uma conta rateada vira uma conta por módulo, cada uma com a sua parte do
-- valor, todas com o mesmo split_group_id. Assim cada módulo continua com o
-- seu caixa: pagar, cancelar, editar, fechamento do mês e permissões seguem
-- por módulo, como em qualquer conta. A divisão é em partes iguais; os
-- centavos que sobram vão para os primeiros módulos (ordem alfabética).

alter table public.finance_payables add column split_group_id uuid;
create index finance_payables_split_idx on public.finance_payables (split_group_id)
  where split_group_id is not null;

-- Cria as partes. Cada parte passa por save_payable (permissão, mês aberto,
-- categoria vinculada ao módulo). Idempotente pelo _request_id, que também é
-- o identificador do rateio.
create or replace function public.save_payable_split(
  _clinic_id uuid, _module_ids uuid[], _category_id uuid, _description text,
  _amount_cents integer, _due_date date, _request_id uuid,
  _supplier text default null, _notes text default null,
  _cost_type text default 'variavel', _is_recurring boolean default false)
returns uuid
language plpgsql security definer set search_path to 'public'
as $$
declare _mods uuid[]; _n int; _base int; _resto int; _i int; _parte int; _id uuid;
begin
  if _request_id is null then raise exception 'Requisição inválida.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('payable_split:' || _request_id::text, 0));
  if exists (select 1 from public.finance_payables where clinic_id = _clinic_id and split_group_id = _request_id) then
    return _request_id;
  end if;

  select coalesce(array_agg(cm.id order by cm.name, cm.id), '{}') into _mods
    from public.clinic_modules cm
   where cm.clinic_id = _clinic_id and cm.id = any(_module_ids);
  _n := cardinality(_mods);
  if _n < 2 then raise exception 'Escolha ao menos dois módulos para dividir a conta.'; end if;
  if _n <> (select count(distinct x) from unnest(_module_ids) x where x is not null) then
    raise exception 'Módulo não encontrado nesta clínica.';
  end if;
  if _amount_cents is null or _amount_cents < _n then raise exception 'Valor deve ser maior que zero.'; end if;

  _base := _amount_cents / _n;
  _resto := _amount_cents - _base * _n;
  for _i in 1.._n loop
    _parte := _base + case when _i <= _resto then 1 else 0 end;
    _id := public.save_payable(_clinic_id, _mods[_i], _category_id, _description, _parte, _due_date,
      md5(_request_id::text || ':' || _mods[_i]::text)::uuid,
      _supplier, _notes, null, _cost_type, _is_recurring);
    update public.finance_payables set split_group_id = _request_id where id = _id;
  end loop;
  return _request_id;
end $$;
revoke all on function public.save_payable_split(uuid, uuid[], uuid, text, integer, date, uuid, text, text, text, boolean) from public, anon;
grant execute on function public.save_payable_split(uuid, uuid[], uuid, text, integer, date, uuid, text, text, text, boolean) to authenticated;

-- Listagem: informa rateio (quantas partes e o total de todas as partes).
drop function public.list_payables(uuid, uuid[], date, date, text, text, integer, integer, text, text);
create function public.list_payables(_clinic_id uuid, _module_ids uuid[] DEFAULT NULL::uuid[], _from date DEFAULT NULL::date, _to date DEFAULT NULL::date, _situacao text DEFAULT NULL::text, _search text DEFAULT NULL::text, _limit integer DEFAULT 20, _offset integer DEFAULT 0, _custo text DEFAULT NULL::text, _recorrencia text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, module_id uuid, module_name text, category_name text, description text, supplier text, amount_cents integer, due_date date, status text, paid_on date, notes text, cost_type text, is_recurring boolean, replicated_from_id uuid, has_replica boolean, total_count bigint,
               split_group_id uuid, split_parts integer, split_total_cents bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
         (select count(*) from filtrada) as total_count,
         f.split_group_id, g.partes, g.total
    from filtrada f
    left join lateral (
      select count(*)::int as partes, sum(s.amount_cents)::bigint as total
        from public.finance_payables s
       where f.split_group_id is not null and s.clinic_id = _clinic_id and s.split_group_id = f.split_group_id
    ) g on true
   order by f.due_date desc, f.created_at desc
   limit greatest(coalesce(_limit, 20), 1) offset greatest(coalesce(_offset, 0), 0);
$function$;
revoke all on function public.list_payables(uuid, uuid[], date, date, text, text, integer, integer, text, text) from public, anon;
grant execute on function public.list_payables(uuid, uuid[], date, date, text, text, integer, integer, text, text) to authenticated;

-- Replicação para o próximo mês: as réplicas das partes de um mesmo rateio
-- continuam agrupadas (novo identificador derivado do rateio e do vencimento).
create or replace function public.replicate_payable(_id uuid, _request_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    amount_cents, due_date, notes, request_id, created_by, cost_type, is_recurring, replicated_from_id, status,
    split_group_id)
  values (_row.clinic_id, _row.module_id, _row.category_id, _row.description, _row.supplier,
    _row.amount_cents, _dest, _row.notes,
    coalesce(_request_id, gen_random_uuid()), auth.uid(),
    coalesce(_row.cost_type,'variavel'), _row.is_recurring, _id, 'pendente',
    case when _row.split_group_id is null then null
         else md5(_row.split_group_id::text || ':' || _dest::text)::uuid end)
  returning id into _new;

  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _new, 'replicada', _row.amount_cents);
  return _new;
end;
$function$;

create or replace function public.replicate_payables(_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        amount_cents, due_date, notes, request_id, created_by, cost_type, is_recurring, replicated_from_id, status,
        split_group_id)
      values (_row.clinic_id, _row.module_id, _row.category_id, _row.description, _row.supplier,
        _row.amount_cents, public.next_month_due(_row.due_date), _row.notes,
        gen_random_uuid(), auth.uid(), coalesce(_row.cost_type,'variavel'), _row.is_recurring, _i, 'pendente',
        case when _row.split_group_id is null then null
             else md5(_row.split_group_id::text || ':' || public.next_month_due(_row.due_date)::text)::uuid end)
      returning id into _new;
      perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _new, 'replicada', _row.amount_cents);
      _criadas := _criadas + 1;
    end if;
  end loop;

  return jsonb_build_object('criadas', _criadas, 'existentes', _existentes);
end;
$function$;
