drop function if exists public.list_charges(uuid, uuid[], date, date, text, text, integer, integer);
create or replace function public.list_charges(
  _clinic_id uuid, _module_ids uuid[] default null, _from date default null, _to date default null,
  _situacao text default null, _search text default null, _limit integer default 20, _offset integer default 0,
  _professional_id uuid default null
)
returns table(charge_id uuid, appointment_id uuid, module_id uuid, module_name text,
  patient_name text, professional_name text, starts_at timestamptz,
  amount_cents integer, received_cents integer, due_date date, status text, total_count bigint)
language sql stable security definer set search_path to 'public'
as $function$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), base as (
    select c.*, public.charge_received_cents(c.id) as recebido
      from public.charges c join public.appointments ap on ap.id = c.appointment_id
     where c.clinic_id = _clinic_id and c.origin = 'atendimento' and c.appointment_id is not null
       and c.module_id in (select id from escopo)
       and (_professional_id is null or ap.professional_id = _professional_id)
       and (_from is null or c.due_date >= _from) and (_to is null or c.due_date <= _to)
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
         f.amount_cents, f.recebido, f.due_date, f.status, (select count(*) from filtrada)
    from filtrada f
    join public.clinic_modules m on m.id = f.module_id
    join public.patients pa on pa.id = f.patient_id
    join public.appointments a on a.id = f.appointment_id
    join public.professionals pr on pr.id = a.professional_id
   order by f.due_date desc, a.starts_at desc
   limit greatest(coalesce(_limit, 20), 1) offset greatest(coalesce(_offset, 0), 0);
$function$;
revoke all on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer, uuid) from public, anon;
grant execute on function public.list_charges(uuid, uuid[], date, date, text, text, integer, integer, uuid) to authenticated;

create or replace function public.charges_by_professional(
  _clinic_id uuid, _module_ids uuid[] default null, _from date default null, _to date default null,
  _professional_id uuid default null
)
returns table(professional_id uuid, professional_name text, appointments_count bigint,
  generated_cents bigint, received_cents bigint, pending_cents bigint)
language sql stable security definer set search_path to 'public'
as $function$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), base as (
    select ap.professional_id, c.appointment_id, c.amount_cents, public.charge_received_cents(c.id) as recebido
      from public.charges c join public.appointments ap on ap.id = c.appointment_id
     where c.clinic_id = _clinic_id and c.origin = 'atendimento' and c.status = 'ativa'
       and c.module_id in (select id from escopo)
       and (_professional_id is null or ap.professional_id = _professional_id)
       and (_from is null or c.due_date >= _from) and (_to is null or c.due_date <= _to)
  )
  select b.professional_id, pr.name, count(distinct b.appointment_id),
         sum(b.amount_cents)::bigint, sum(b.recebido)::bigint,
         sum(greatest(b.amount_cents - b.recebido, 0))::bigint
    from base b join public.professionals pr on pr.id = b.professional_id
   group by b.professional_id, pr.name
   order by sum(b.amount_cents) desc;
$function$;
revoke all on function public.charges_by_professional(uuid, uuid[], date, date, uuid) from public, anon;
grant execute on function public.charges_by_professional(uuid, uuid[], date, date, uuid) to authenticated;