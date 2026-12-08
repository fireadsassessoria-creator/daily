-- 1) A soma de recebidos é uso interno das RPCs (todas SECURITY DEFINER):
--    nenhum cliente pode consultá-la por ID e vazar total de outra clínica.
revoke all on function public.charge_received_cents(uuid) from public;
revoke all on function public.charge_received_cents(uuid) from anon;
revoke all on function public.charge_received_cents(uuid) from authenticated;

-- 2) Situações da lista alinhadas com a interface, separando cancelada resolvida
--    de cancelada com líquido ainda em poder da clínica (devolução pendente).
create or replace function public.list_charges(
  _clinic_id uuid,
  _module_ids uuid[] default null,
  _from date default null,
  _to date default null,
  _situacao text default null,
  _search text default null,
  _limit integer default 20,
  _offset integer default 0
)
returns table(
  charge_id uuid, appointment_id uuid, module_id uuid, module_name text,
  patient_name text, professional_name text, starts_at timestamptz,
  amount_cents integer, received_cents integer, due_date date, status text,
  total_count bigint
)
language sql
stable
security definer
set search_path to 'public'
as $function$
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
        or (_situacao = 'cancelada_resolvida' and b.status = 'cancelada' and b.recebido <= 0)
        or (_situacao = 'devolucao_pendente' and b.status = 'cancelada' and b.recebido > 0)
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
$function$;

revoke all on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) from public;
revoke all on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) from anon;
grant execute on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer) to authenticated;