create or replace function public.finance_flow(_clinic_id uuid, _module_ids uuid[] default null::uuid[], _from date default null::date, _to date default null::date, _tipo text default null::text, _situacao text default null::text, _origem text default null::text, _limit integer default 30, _offset integer default 0)
 returns table(id uuid, occurred_on date, module_id uuid, module_name text, origin text, kind text, status text, description text, category_name text, amount_cents integer, total_count bigint)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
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
    select pa.id, pa.due_date, pa.module_id, s.name,
           'conta', 'saida', 'previsto', pa.description, c.name, pa.amount_cents
      from public.finance_payables pa
      join escopo s on s.id = pa.module_id
      join public.finance_categories c on c.id = pa.category_id
     where pa.clinic_id = _clinic_id
       and pa.status = 'pendente'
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
$function$;

create or replace function public.finance_summary(_clinic_id uuid, _module_ids uuid[] default null::uuid[], _from date default null::date, _to date default null::date)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), fluxo as (
    select e.kind, e.status, e.amount_cents, e.effective_date as d
      from public.finance_entries e where e.clinic_id = _clinic_id and e.module_id in (select id from escopo)
    union all
    select 'saida', 'previsto', pa.amount_cents, pa.due_date
      from public.finance_payables pa
     where pa.clinic_id = _clinic_id and pa.module_id in (select id from escopo)
       and pa.status = 'pendente'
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
$function$;

revoke all on function public.finance_flow(uuid, uuid[], date, date, text, text, text, integer, integer) from public, anon;
revoke all on function public.finance_summary(uuid, uuid[], date, date) from public, anon;
grant execute on function public.finance_flow(uuid, uuid[], date, date, text, text, text, integer, integer) to authenticated;
grant execute on function public.finance_summary(uuid, uuid[], date, date) to authenticated;