-- Financeiro: uma categoria pode ser vinculada a um ou mais módulos da clínica.
--
-- Antes: cada categoria pertencia a um único módulo (finance_categories.module_id)
-- e lançamentos/contas exigiam, por chave composta, que a categoria fosse do
-- mesmo módulo e tipo. Agora os vínculos ficam em finance_category_modules;
-- lançamentos e contas guardam só a categoria (mesma clínica) e o banco
-- confere tipo e vínculo com o módulo ao escolher a categoria.
--
-- Histórico: desvincular um módulo não altera lançamentos/contas já feitos;
-- só impede escolher a categoria em novos registros daquele módulo.
-- finance_categories.module_id é mantido apenas por compatibilidade
-- (preenchido com o primeiro módulo vinculado) e não é mais usado nas regras.

-- 1) Tabela de vínculos ----------------------------------------------------
alter table public.finance_categories
  add constraint finance_categories_id_clinic_id_key unique (id, clinic_id);

create table public.finance_category_modules (
  category_id uuid not null,
  clinic_id uuid not null,
  module_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (category_id, module_id),
  foreign key (category_id, clinic_id) references public.finance_categories(id, clinic_id),
  foreign key (module_id, clinic_id) references public.clinic_modules(id, clinic_id)
);
create index finance_category_modules_module_idx on public.finance_category_modules (module_id);

alter table public.finance_category_modules enable row level security;
revoke all on public.finance_category_modules from public, anon, authenticated;
grant all on public.finance_category_modules to service_role;

insert into public.finance_category_modules (category_id, clinic_id, module_id)
select c.id, c.clinic_id, c.module_id from public.finance_categories c;

-- 2) Lançamentos e contas: categoria da mesma clínica + tipo conferido -------
alter table public.finance_entries
  drop constraint finance_entries_category_id_clinic_id_module_id_kind_fkey,
  add constraint finance_entries_category_id_clinic_id_fkey
    foreign key (category_id, clinic_id) references public.finance_categories(id, clinic_id);

alter table public.finance_payables
  drop constraint finance_payables_category_id_clinic_id_module_id_kind_fkey,
  add constraint finance_payables_category_id_clinic_id_fkey
    foreign key (category_id, clinic_id) references public.finance_categories(id, clinic_id);

create or replace function public.guard_finance_category_kind()
returns trigger language plpgsql set search_path to 'public'
as $$
declare _kind text;
begin
  select c.kind into _kind from public.finance_categories c where c.id = new.category_id;
  if _kind is distinct from new.kind then
    raise exception 'Categoria incompatível com o tipo do lançamento.';
  end if;
  return new;
end $$;

create trigger finance_entries_category_kind
  before insert or update of category_id, kind on public.finance_entries
  for each row execute function public.guard_finance_category_kind();
create trigger finance_payables_category_kind
  before insert or update of category_id, kind on public.finance_payables
  for each row execute function public.guard_finance_category_kind();

-- 3) Categoria deixa de ser por módulo ---------------------------------------
alter table public.finance_categories
  drop constraint finance_categories_id_clinic_id_module_id_kind_key;
alter table public.finance_categories alter column module_id drop not null;
comment on column public.finance_categories.module_id is
  'Obsoleto: vínculos em finance_category_modules. Mantido por compatibilidade.';

drop index public.finance_categories_nome_key;
create unique index finance_categories_nome_key
  on public.finance_categories (clinic_id, kind, lower(btrim(name)));

-- 4) Listagem -------------------------------------------------------------------
drop function public.list_finance_categories(uuid, uuid[], text, boolean);
create function public.list_finance_categories(
  _clinic_id uuid, _module_ids uuid[] default null, _kind text default null, _only_active boolean default false)
returns table(id uuid, module_id uuid, module_name text, name text, kind text, active boolean, in_use boolean,
              module_ids uuid[], module_names text[])
language sql stable security definer set search_path to 'public'
as $$
  with vis as (
    select c.*,
           array_agg(l.module_id order by m.name) as mids,
           array_agg(m.name order by m.name) as mnames,
           (array_agg(l.module_id order by m.name) filter (
              where _module_ids is null or l.module_id = any(_module_ids)))[1] as mid
      from public.finance_categories c
      join public.finance_category_modules l on l.category_id = c.id
      join public.clinic_modules m on m.id = l.module_id
     where c.clinic_id = _clinic_id
       and (_kind is null or c.kind = _kind)
       and (not coalesce(_only_active, false) or c.active)
     group by c.id
  )
  select v.id, v.mid, array_to_string(v.mnames, ', '), v.name, v.kind, v.active,
         exists (select 1 from public.finance_entries e where e.category_id = v.id)
      or exists (select 1 from public.finance_payables p where p.category_id = v.id),
         v.mids, v.mnames
    from vis v
   where exists (
     select 1 from public.finance_category_modules l
      where l.category_id = v.id
        and (_module_ids is null or l.module_id = any(_module_ids))
        and public.has_module_perm(_clinic_id, l.module_id, 'financeiro.ver'))
   order by v.kind, v.name;
$$;
revoke all on function public.list_finance_categories(uuid, uuid[], text, boolean) from public, anon;
grant execute on function public.list_finance_categories(uuid, uuid[], text, boolean) to authenticated;

-- 5) Criar/editar com vários módulos -------------------------------------------
-- Para criar, é preciso gerenciar categorias em todos os módulos escolhidos.
-- Para editar (nome, situação ou vínculos), em todos os módulos vinculados
-- antes e depois da edição. O tipo não muda depois de criada.
create or replace function public.save_finance_category_modules(
  _clinic_id uuid, _module_ids uuid[], _name text, _kind text,
  _id uuid default null, _active boolean default true)
returns uuid
language plpgsql security definer set search_path to 'public'
as $$
declare _res uuid; _mods uuid[]; _atuais uuid[] := '{}'; _m uuid;
begin
  select coalesce(array_agg(distinct x), '{}') into _mods from unnest(_module_ids) x where x is not null;
  if cardinality(_mods) = 0 then raise exception 'Escolha ao menos um módulo.'; end if;
  if exists (select 1 from unnest(_mods) x
              where not exists (select 1 from public.clinic_modules cm where cm.id = x and cm.clinic_id = _clinic_id)) then
    raise exception 'Módulo não encontrado nesta clínica.';
  end if;
  if _kind not in ('entrada','saida') then raise exception 'Tipo inválido.'; end if;

  if _id is not null then
    perform 1 from public.finance_categories
     where id = _id and clinic_id = _clinic_id and kind = _kind for update;
    if not found then raise exception 'Categoria não encontrada ou fora do seu acesso.'; end if;
    select coalesce(array_agg(module_id), '{}') into _atuais
      from public.finance_category_modules where category_id = _id;
  end if;

  foreach _m in array (select array(select distinct y from unnest(_mods || _atuais) y)) loop
    if not public.has_module_perm(_clinic_id, _m, 'financeiro.categorias_gerenciar') then
      raise exception 'Sem permissão para esta ação neste módulo.';
    end if;
  end loop;

  if _id is null then
    insert into public.finance_categories(clinic_id, module_id, name, kind, active, created_by)
    values (_clinic_id, _mods[1], btrim(_name), _kind, coalesce(_active, true), auth.uid())
    returning id into _res;
    insert into public.finance_category_modules(category_id, clinic_id, module_id)
    select _res, _clinic_id, x from unnest(_mods) x;
    foreach _m in array _mods loop
      perform public.log_finance_event(_clinic_id, _m, 'categoria', _res, 'criada');
    end loop;
  else
    update public.finance_categories
       set name = btrim(_name), active = coalesce(_active, true),
           module_id = case when module_id = any(_mods) then module_id else _mods[1] end
     where id = _id
     returning id into _res;
    delete from public.finance_category_modules
     where category_id = _id and not (module_id = any(_mods));
    insert into public.finance_category_modules(category_id, clinic_id, module_id)
    select _id, _clinic_id, x from unnest(_mods) x
    on conflict (category_id, module_id) do nothing;
    foreach _m in array (select array(select distinct y from unnest(_mods || _atuais) y)) loop
      perform public.log_finance_event(_clinic_id, _m, 'categoria', _res, 'editada');
    end loop;
  end if;
  return _res;
end $$;
revoke all on function public.save_finance_category_modules(uuid, uuid[], text, text, uuid, boolean) from public, anon;
grant execute on function public.save_finance_category_modules(uuid, uuid[], text, text, uuid, boolean) to authenticated;

-- Versão antiga (um módulo), mantida para a tela publicada continuar
-- funcionando até a nova versão ser publicada.
create or replace function public.save_finance_category(
  _clinic_id uuid, _module_id uuid, _name text, _kind text,
  _id uuid default null, _active boolean default true)
returns uuid
language plpgsql security definer set search_path to 'public'
as $$
declare _mods uuid[];
begin
  if _id is null then
    _mods := array[_module_id];
  else
    select coalesce(array_agg(module_id), array[_module_id]) into _mods
      from public.finance_category_modules where category_id = _id;
  end if;
  return public.save_finance_category_modules(_clinic_id, _mods, _name, _kind, _id, _active);
end $$;

-- 6) Lançamentos e contas: categoria precisa estar vinculada ao módulo ---------
-- Mantém a categoria já gravada num registro em edição, mesmo se o módulo
-- tiver sido desvinculado depois.
create or replace function public.save_finance_entry(_clinic_id uuid, _module_id uuid, _kind text, _category_id uuid, _description text, _amount_cents integer, _competence_date date, _effective_date date, _status text, _request_id uuid, _notes text DEFAULT NULL::text, _id uuid DEFAULT NULL::uuid, _cost_type text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  select c.* into _cat from public.finance_categories c
   where c.id = _category_id and c.clinic_id = _clinic_id
     and (exists (select 1 from public.finance_category_modules l where l.category_id = c.id and l.module_id = _module_id)
          or (_atual.id is not null and _atual.category_id = _category_id and _atual.module_id = _module_id));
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

create or replace function public.save_payable(_clinic_id uuid, _module_id uuid, _category_id uuid, _description text, _amount_cents integer, _due_date date, _request_id uuid, _supplier text DEFAULT NULL::text, _notes text DEFAULT NULL::text, _id uuid DEFAULT NULL::uuid, _cost_type text DEFAULT 'variavel'::text, _is_recurring boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  select c.* into _cat from public.finance_categories c
   where c.id = _category_id and c.clinic_id = _clinic_id
     and (exists (select 1 from public.finance_category_modules l where l.category_id = c.id and l.module_id = _module_id)
          or (_atual.id is not null and _atual.category_id = _category_id and _atual.module_id = _module_id));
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
