-- ============================ Etapa 5A — financeiro da clínica ============================

-- 1. teto por função ------------------------------------------------------------------------
create or replace function public.role_max_permissions(_role text)
returns app_permission[]
language sql
immutable
set search_path to 'public'
as $function$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array['modulo.ver','pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar','agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber']::public.app_permission[]
    when 'professional' then array['modulo.ver','pacientes.ver','agenda.ver','agenda.criar','agenda.chegada','prontuario.ver','prontuario.evoluir']::public.app_permission[]
    when 'finance' then array['modulo.ver','agenda.ver','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber','financeiro.ver','financeiro.estornar','financeiro.cobranca_cancelar','financeiro.lancamentos_gerenciar','financeiro.contas_pagar_gerenciar','financeiro.categorias_gerenciar']::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$function$;

-- 2. tabelas --------------------------------------------------------------------------------
create table if not exists public.finance_categories (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 80),
  kind text not null check (kind in ('entrada','saida')),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, clinic_id, module_id, kind),
  foreign key (module_id, clinic_id) references public.clinic_modules(id, clinic_id)
);
create unique index if not exists finance_categories_nome_key
  on public.finance_categories (module_id, kind, lower(btrim(name)));

create table if not exists public.finance_payables (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  category_id uuid not null,
  description text not null check (length(btrim(description)) between 1 and 160),
  supplier text check (length(btrim(supplier)) <= 120),
  kind text not null default 'saida' check (kind = 'saida'),
  amount_cents integer not null check (amount_cents > 0),
  due_date date not null,
  status text not null default 'pendente' check (status in ('pendente','paga','cancelada')),
  paid_on date,
  notes text check (length(notes) <= 2000),
  cancel_reason text check (length(cancel_reason) <= 300),
  request_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, clinic_id, module_id),
  foreign key (module_id, clinic_id) references public.clinic_modules(id, clinic_id),
  foreign key (category_id, clinic_id, module_id, kind) references public.finance_categories(id, clinic_id, module_id, kind),
  check ((status = 'paga') = (paid_on is not null))
);

create table if not exists public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  kind text not null check (kind in ('entrada','saida')),
  category_id uuid not null,
  description text not null check (length(btrim(description)) between 1 and 160),
  amount_cents integer not null check (amount_cents > 0),
  competence_date date not null,
  effective_date date not null,
  status text not null default 'previsto' check (status in ('previsto','realizado','cancelado')),
  notes text check (length(notes) <= 2000),
  cancel_reason text check (length(cancel_reason) <= 300),
  payable_id uuid references public.finance_payables(id),
  request_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (module_id, clinic_id) references public.clinic_modules(id, clinic_id),
  foreign key (category_id, clinic_id, module_id, kind) references public.finance_categories(id, clinic_id, module_id, kind)
);
create unique index if not exists finance_entries_request_key
  on public.finance_entries (clinic_id, request_id);
create unique index if not exists finance_entries_payable_key
  on public.finance_entries (payable_id) where payable_id is not null and status <> 'cancelado';
create unique index if not exists finance_payables_request_key
  on public.finance_payables (clinic_id, request_id);
create index if not exists finance_entries_scope_idx on public.finance_entries (clinic_id, module_id, effective_date);
create index if not exists finance_payables_scope_idx on public.finance_payables (clinic_id, module_id, due_date);

create table if not exists public.finance_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  entity text not null check (entity in ('categoria','lancamento','conta')),
  entity_id uuid not null,
  action text not null check (length(action) <= 40),
  amount_cents integer,
  actor uuid,
  created_at timestamptz not null default now()
);

grant all on public.finance_categories to service_role;
grant all on public.finance_payables to service_role;
grant all on public.finance_entries to service_role;
grant all on public.finance_events to service_role;

alter table public.finance_categories enable row level security;
alter table public.finance_payables enable row level security;
alter table public.finance_entries enable row level security;
alter table public.finance_events enable row level security;

drop trigger if exists finance_categories_updated on public.finance_categories;
create trigger finance_categories_updated before update on public.finance_categories
  for each row execute function public.set_updated_at();
drop trigger if exists finance_payables_updated on public.finance_payables;
create trigger finance_payables_updated before update on public.finance_payables
  for each row execute function public.set_updated_at();
drop trigger if exists finance_entries_updated on public.finance_entries;
create trigger finance_entries_updated before update on public.finance_entries
  for each row execute function public.set_updated_at();

-- 3. guarda de integridade -------------------------------------------------------------------
create or replace function public.forbid_finance_delete()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'Registros financeiros não podem ser excluídos.';
end;
$$;

drop trigger if exists finance_entries_no_delete on public.finance_entries;
create trigger finance_entries_no_delete before delete on public.finance_entries
  for each row execute function public.forbid_finance_delete();
drop trigger if exists finance_payables_no_delete on public.finance_payables;
create trigger finance_payables_no_delete before delete on public.finance_payables
  for each row execute function public.forbid_finance_delete();
drop trigger if exists finance_events_no_delete on public.finance_events;
create trigger finance_events_no_delete before delete on public.finance_events
  for each row execute function public.forbid_finance_delete();

create or replace function public.guard_payable_change()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.clinic_id <> old.clinic_id then raise exception 'Não é possível mudar a clínica.'; end if;
  if old.status = 'paga' and (new.amount_cents <> old.amount_cents
       or new.module_id <> old.module_id or new.category_id <> old.category_id) then
    raise exception 'Conta paga não permite alterar valor, módulo ou categoria.';
  end if;
  if old.status = 'cancelada' and new.status <> 'cancelada' then
    raise exception 'Conta cancelada não pode voltar atrás.';
  end if;
  if old.status = 'paga' and new.status = 'pendente' then
    raise exception 'Conta paga não volta a pendente.';
  end if;
  return new;
end;
$$;
drop trigger if exists finance_payables_guard on public.finance_payables;
create trigger finance_payables_guard before update on public.finance_payables
  for each row execute function public.guard_payable_change();

create or replace function public.guard_finance_entry_change()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.clinic_id <> old.clinic_id then raise exception 'Não é possível mudar a clínica.'; end if;
  if old.status = 'cancelado' then raise exception 'Lançamento cancelado é definitivo.'; end if;
  if old.status = 'realizado' and new.status <> 'cancelado'
     and (new.amount_cents <> old.amount_cents or new.module_id <> old.module_id
          or new.category_id <> old.category_id or new.kind <> old.kind) then
    raise exception 'Lançamento realizado não permite alterar valor, módulo, tipo ou categoria.';
  end if;
  return new;
end;
$$;
drop trigger if exists finance_entries_guard on public.finance_entries;
create trigger finance_entries_guard before update on public.finance_entries
  for each row execute function public.guard_finance_entry_change();

-- 4. auditoria enxuta -------------------------------------------------------------------------
create or replace function public.log_finance_event(
  _clinic_id uuid, _module_id uuid, _entity text, _entity_id uuid, _action text, _amount_cents integer default null)
returns void language sql security definer set search_path to 'public' as $$
  insert into public.finance_events(clinic_id, module_id, entity, entity_id, action, amount_cents, actor)
  values (_clinic_id, _module_id, _entity, _entity_id, _action, _amount_cents, auth.uid());
$$;
revoke all on function public.log_finance_event(uuid, uuid, text, uuid, text, integer) from public, anon, authenticated;

-- 5. operações --------------------------------------------------------------------------------
create or replace function public.save_finance_category(
  _clinic_id uuid, _module_id uuid, _name text, _kind text,
  _id uuid default null, _active boolean default true)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _res uuid;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.categorias_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _kind not in ('entrada','saida') then raise exception 'Tipo inválido.'; end if;
  if _id is null then
    insert into public.finance_categories(clinic_id, module_id, name, kind, active, created_by)
    values (_clinic_id, _module_id, btrim(_name), _kind, coalesce(_active, true), auth.uid())
    returning id into _res;
    perform public.log_finance_event(_clinic_id, _module_id, 'categoria', _res, 'criada');
  else
    update public.finance_categories
       set name = btrim(_name), active = coalesce(_active, true)
     where id = _id and clinic_id = _clinic_id and module_id = _module_id and kind = _kind
     returning id into _res;
    if _res is null then raise exception 'Categoria não encontrada ou fora do seu acesso.'; end if;
    perform public.log_finance_event(_clinic_id, _module_id, 'categoria', _res, 'editada');
  end if;
  return _res;
end;
$$;
revoke all on function public.save_finance_category(uuid, uuid, text, text, uuid, boolean) from public, anon;
grant execute on function public.save_finance_category(uuid, uuid, text, text, uuid, boolean) to authenticated;

create or replace function public.list_finance_categories(
  _clinic_id uuid, _module_ids uuid[] default null, _kind text default null, _only_active boolean default false)
returns table(id uuid, module_id uuid, module_name text, name text, kind text, active boolean, in_use boolean)
language sql stable security definer set search_path to 'public' as $$
  select c.id, c.module_id, m.name, c.name, c.kind, c.active,
         exists (select 1 from public.finance_entries e where e.category_id = c.id)
      or exists (select 1 from public.finance_payables p where p.category_id = c.id)
    from public.finance_categories c
    join public.clinic_modules m on m.id = c.module_id
   where c.clinic_id = _clinic_id
     and (_module_ids is null or c.module_id = any(_module_ids))
     and (_kind is null or c.kind = _kind)
     and (not coalesce(_only_active, false) or c.active)
     and public.has_module_perm(_clinic_id, c.module_id, 'financeiro.ver')
   order by c.kind, c.name;
$$;
revoke all on function public.list_finance_categories(uuid, uuid[], text, boolean) from public, anon;
grant execute on function public.list_finance_categories(uuid, uuid[], text, boolean) to authenticated;

create or replace function public.save_finance_entry(
  _clinic_id uuid, _module_id uuid, _kind text, _category_id uuid, _description text,
  _amount_cents integer, _competence_date date, _effective_date date, _status text,
  _request_id uuid, _notes text default null, _id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _res uuid; _cat record;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.lancamentos_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _amount_cents is null or _amount_cents <= 0 then raise exception 'Valor deve ser maior que zero.'; end if;
  if _kind not in ('entrada','saida') then raise exception 'Tipo inválido.'; end if;
  if _status not in ('previsto','realizado') then raise exception 'Situação inválida.'; end if;
  select * into _cat from public.finance_categories
   where id = _category_id and clinic_id = _clinic_id and module_id = _module_id;
  if _cat is null then raise exception 'Categoria não encontrada neste módulo.'; end if;
  if _cat.kind <> _kind then raise exception 'Categoria incompatível com o tipo do lançamento.'; end if;

  if _id is null then
    select id into _res from public.finance_entries
     where clinic_id = _clinic_id and request_id = _request_id;
    if _res is not null then return _res; end if;
    insert into public.finance_entries(clinic_id, module_id, kind, category_id, description,
      amount_cents, competence_date, effective_date, status, notes, request_id, created_by)
    values (_clinic_id, _module_id, _kind, _category_id, btrim(_description), _amount_cents,
      _competence_date, _effective_date, _status, nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid())
    returning id into _res;
    perform public.log_finance_event(_clinic_id, _module_id, 'lancamento', _res, 'criado', _amount_cents);
  else
    update public.finance_entries
       set module_id = _module_id, kind = _kind, category_id = _category_id,
           description = btrim(_description), amount_cents = _amount_cents,
           competence_date = _competence_date, effective_date = _effective_date,
           status = _status, notes = nullif(btrim(coalesce(_notes,'')), '')
     where id = _id and clinic_id = _clinic_id and status = 'previsto' and payable_id is null
     returning id into _res;
    if _res is null then raise exception 'Só é possível editar lançamento previsto criado manualmente.'; end if;
    perform public.log_finance_event(_clinic_id, _module_id, 'lancamento', _res, 'editado', _amount_cents);
  end if;
  return _res;
end;
$$;
revoke all on function public.save_finance_entry(uuid, uuid, text, uuid, text, integer, date, date, text, uuid, text, uuid) from public, anon;
grant execute on function public.save_finance_entry(uuid, uuid, text, uuid, text, integer, date, date, text, uuid, text, uuid) to authenticated;

create or replace function public.cancel_finance_entry(_id uuid, _reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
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
  update public.finance_entries set status = 'cancelado', cancel_reason = btrim(_reason) where id = _id;
  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'lancamento', _id, 'cancelado', _row.amount_cents);
end;
$$;
revoke all on function public.cancel_finance_entry(uuid, text) from public, anon;
grant execute on function public.cancel_finance_entry(uuid, text) to authenticated;

create or replace function public.save_payable(
  _clinic_id uuid, _module_id uuid, _category_id uuid, _description text, _amount_cents integer,
  _due_date date, _request_id uuid, _supplier text default null, _notes text default null, _id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _res uuid; _cat record;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _amount_cents is null or _amount_cents <= 0 then raise exception 'Valor deve ser maior que zero.'; end if;
  select * into _cat from public.finance_categories
   where id = _category_id and clinic_id = _clinic_id and module_id = _module_id;
  if _cat is null then raise exception 'Categoria não encontrada neste módulo.'; end if;
  if _cat.kind <> 'saida' then raise exception 'Conta a pagar exige categoria de saída.'; end if;

  if _id is null then
    select id into _res from public.finance_payables where clinic_id = _clinic_id and request_id = _request_id;
    if _res is not null then return _res; end if;
    insert into public.finance_payables(clinic_id, module_id, category_id, description, supplier,
      amount_cents, due_date, notes, request_id, created_by)
    values (_clinic_id, _module_id, _category_id, btrim(_description), nullif(btrim(coalesce(_supplier,'')), ''),
      _amount_cents, _due_date, nullif(btrim(coalesce(_notes,'')), ''), _request_id, auth.uid())
    returning id into _res;
    perform public.log_finance_event(_clinic_id, _module_id, 'conta', _res, 'criada', _amount_cents);
  else
    update public.finance_payables
       set module_id = _module_id, category_id = _category_id, description = btrim(_description),
           supplier = nullif(btrim(coalesce(_supplier,'')), ''), amount_cents = _amount_cents,
           due_date = _due_date, notes = nullif(btrim(coalesce(_notes,'')), '')
     where id = _id and clinic_id = _clinic_id and status = 'pendente'
     returning id into _res;
    if _res is null then raise exception 'Só é possível editar conta pendente.'; end if;
    perform public.log_finance_event(_clinic_id, _module_id, 'conta', _res, 'editada', _amount_cents);
  end if;
  return _res;
end;
$$;
revoke all on function public.save_payable(uuid, uuid, uuid, text, integer, date, uuid, text, text, uuid) from public, anon;
grant execute on function public.save_payable(uuid, uuid, uuid, text, integer, date, uuid, text, text, uuid) to authenticated;

create or replace function public.pay_payable(_id uuid, _paid_on date, _request_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _row public.finance_payables; _entry uuid;
begin
  select * into _row from public.finance_payables where id = _id for update;
  if _row is null then raise exception 'Conta não encontrada.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelada' then raise exception 'Conta cancelada não pode ser paga.'; end if;

  select id into _entry from public.finance_entries
   where payable_id = _id and status <> 'cancelado';
  if _entry is not null then return _entry; end if;

  insert into public.finance_entries(clinic_id, module_id, kind, category_id, description,
    amount_cents, competence_date, effective_date, status, payable_id, request_id, created_by)
  values (_row.clinic_id, _row.module_id, 'saida', _row.category_id, _row.description,
    _row.amount_cents, _row.due_date, coalesce(_paid_on, current_date), 'realizado', _id, _request_id, auth.uid())
  returning id into _entry;

  update public.finance_payables
     set status = 'paga', paid_on = coalesce(_paid_on, current_date)
   where id = _id;
  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _id, 'paga', _row.amount_cents);
  return _entry;
end;
$$;
revoke all on function public.pay_payable(uuid, date, uuid) from public, anon;
grant execute on function public.pay_payable(uuid, date, uuid) to authenticated;

create or replace function public.cancel_payable(_id uuid, _reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _row public.finance_payables;
begin
  select * into _row from public.finance_payables where id = _id for update;
  if _row is null then raise exception 'Conta não encontrada.'; end if;
  if not public.has_module_perm(_row.clinic_id, _row.module_id, 'financeiro.contas_pagar_gerenciar') then
    raise exception 'Sem permissão para esta ação neste módulo.';
  end if;
  if _row.status = 'cancelada' then return; end if;
  if _row.status = 'paga' then raise exception 'Conta já paga não pode ser cancelada; registre a correção financeira.'; end if;
  update public.finance_payables set status = 'cancelada', cancel_reason = btrim(_reason) where id = _id;
  perform public.log_finance_event(_row.clinic_id, _row.module_id, 'conta', _id, 'cancelada', _row.amount_cents);
end;
$$;
revoke all on function public.cancel_payable(uuid, text) from public, anon;
grant execute on function public.cancel_payable(uuid, text) to authenticated;

-- 6. listagens --------------------------------------------------------------------------------
create or replace function public.list_payables(
  _clinic_id uuid, _module_ids uuid[] default null, _from date default null, _to date default null,
  _situacao text default null, _search text default null, _limit integer default 20, _offset integer default 0)
returns table(id uuid, module_id uuid, module_name text, category_name text, description text, supplier text,
              amount_cents integer, due_date date, status text, paid_on date, notes text, total_count bigint)
language sql stable security definer set search_path to 'public' as $$
  with base as (
    select p.*, m.name as module_name, c.name as category_name
      from public.finance_payables p
      join public.clinic_modules m on m.id = p.module_id
      join public.finance_categories c on c.id = p.category_id
     where p.clinic_id = _clinic_id
       and (_module_ids is null or p.module_id = any(_module_ids))
       and public.has_module_perm(_clinic_id, p.module_id, 'financeiro.ver')
       and (_from is null or p.due_date >= _from)
       and (_to is null or p.due_date <= _to)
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
         (select count(*) from filtrada) as total_count
    from filtrada f
   order by f.due_date desc, f.created_at desc
   limit greatest(coalesce(_limit, 20), 1) offset greatest(coalesce(_offset, 0), 0);
$$;
revoke all on function public.list_payables(uuid, uuid[], date, date, text, text, integer, integer) from public, anon;
grant execute on function public.list_payables(uuid, uuid[], date, date, text, text, integer, integer) to authenticated;

create or replace function public.finance_flow(
  _clinic_id uuid, _module_ids uuid[] default null, _from date default null, _to date default null,
  _tipo text default null, _situacao text default null, _origem text default null,
  _limit integer default 30, _offset integer default 0)
returns table(id uuid, occurred_on date, module_id uuid, module_name text, origin text, kind text,
              status text, description text, category_name text, amount_cents integer, total_count bigint)
language sql stable security definer set search_path to 'public' as $$
  with escopo as (
    select cm.id, cm.name from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), tudo as (
    select e.id, e.effective_date as occurred_on, e.module_id, s.name as module_name,
           case when e.payable_id is null then 'manual' else 'conta' end as origin,
           e.kind, e.status, e.description, c.name as category_name, e.amount_cents
      from public.finance_entries e
      join escopo s on s.id = e.module_id
      join public.finance_categories c on c.id = e.category_id
     where e.clinic_id = _clinic_id
    union all
    select p.id, p.paid_on as occurred_on, ch.module_id, s.name,
           'atendimento', 'entrada', 'realizado',
           'Recebimento do atendimento', 'Atendimentos', p.amount_cents
      from public.charge_payments p
      join public.charges ch on ch.id = p.charge_id
      join escopo s on s.id = ch.module_id
     where p.clinic_id = _clinic_id
    union all
    select r.id, r.refunded_on as occurred_on, ch.module_id, s.name,
           'atendimento', 'saida', 'realizado',
           'Estorno de recebimento', 'Atendimentos', r.amount_cents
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
  )
  select f.id, f.occurred_on, f.module_id, f.module_name, f.origin, f.kind, f.status,
         f.description, f.category_name, f.amount_cents,
         (select count(*) from filtrada) as total_count
    from filtrada f
   order by f.occurred_on desc, f.description
   limit greatest(coalesce(_limit, 30), 1) offset greatest(coalesce(_offset, 0), 0);
$$;
revoke all on function public.finance_flow(uuid, uuid[], date, date, text, text, text, integer, integer) from public, anon;
grant execute on function public.finance_flow(uuid, uuid[], date, date, text, text, text, integer, integer) to authenticated;

create or replace function public.finance_summary(
  _clinic_id uuid, _module_ids uuid[] default null, _from date default null, _to date default null)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), fluxo as (
    select e.kind, e.status, e.amount_cents, e.effective_date as d
      from public.finance_entries e where e.clinic_id = _clinic_id and e.module_id in (select id from escopo)
    union all
    select 'entrada', 'realizado', p.amount_cents, p.paid_on
      from public.charge_payments p join public.charges ch on ch.id = p.charge_id
     where p.clinic_id = _clinic_id and ch.module_id in (select id from escopo)
    union all
    select 'saida', 'realizado', r.amount_cents, r.refunded_on
      from public.charge_refunds r join public.charges ch on ch.id = r.charge_id
     where r.clinic_id = _clinic_id and ch.module_id in (select id from escopo)
  ), periodo as (
    select * from fluxo f
     where (_from is null or f.d >= _from) and (_to is null or f.d <= _to)
  )
  select jsonb_build_object(
    'entradasRealizadas', coalesce((select sum(amount_cents) from periodo where kind='entrada' and status='realizado'), 0),
    'saidasRealizadas',   coalesce((select sum(amount_cents) from periodo where kind='saida' and status='realizado'), 0),
    'saldoRealizado',
      coalesce((select sum(amount_cents) from periodo where kind='entrada' and status='realizado'), 0)
      - coalesce((select sum(amount_cents) from periodo where kind='saida' and status='realizado'), 0),
    'entradasPrevistas',  coalesce((select sum(amount_cents) from periodo where kind='entrada' and status='previsto'), 0),
    'saidasPrevistas',    coalesce((select sum(amount_cents) from periodo where kind='saida' and status='previsto'), 0),
    'contasVencidasCents', coalesce((select sum(p.amount_cents) from public.finance_payables p
                                      where p.clinic_id = _clinic_id and p.module_id in (select id from escopo)
                                        and p.status = 'pendente' and p.due_date < current_date), 0),
    'contasVencidasCount', coalesce((select count(*) from public.finance_payables p
                                      where p.clinic_id = _clinic_id and p.module_id in (select id from escopo)
                                        and p.status = 'pendente' and p.due_date < current_date), 0)
  );
$$;
revoke all on function public.finance_summary(uuid, uuid[], date, date) from public, anon;
grant execute on function public.finance_summary(uuid, uuid[], date, date) to authenticated;

-- 7. concessões idempotentes ---------------------------------------------------------------------
insert into public.clinic_member_permissions (clinic_id, member_id, permission)
select m.clinic_id, m.id, p.perm
  from public.clinic_members m
 cross join (values ('financeiro.lancamentos_gerenciar'::public.app_permission),
                    ('financeiro.contas_pagar_gerenciar'::public.app_permission),
                    ('financeiro.categorias_gerenciar'::public.app_permission)) as p(perm)
 where m.active
   and m.role in ('admin','finance')
   and p.perm = any(public.role_max_permissions(m.role))
   and exists (select 1 from public.clinic_member_modules mm where mm.member_id = m.id)
on conflict do nothing;

insert into public.clinic_invite_permissions (clinic_id, invite_id, permission)
select i.clinic_id, i.id, p.perm
  from public.clinic_invites i
 cross join (values ('financeiro.lancamentos_gerenciar'::public.app_permission),
                    ('financeiro.contas_pagar_gerenciar'::public.app_permission),
                    ('financeiro.categorias_gerenciar'::public.app_permission)) as p(perm)
 where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
   and i.role in ('admin','finance')
   and p.perm = any(public.role_max_permissions(i.role))
   and exists (select 1 from public.clinic_invite_modules im where im.invite_id = i.id)
on conflict do nothing;