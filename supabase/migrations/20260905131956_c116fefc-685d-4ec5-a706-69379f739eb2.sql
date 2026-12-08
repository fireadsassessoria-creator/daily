
-- Teto por função: indicadores.ver para owner/admin (enum_range) e finance.
create or replace function public.role_max_permissions(_role text)
 returns app_permission[] language sql immutable set search_path to 'public'
as $function$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array['modulo.ver','pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar','agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber']::public.app_permission[]
    when 'professional' then array['modulo.ver','pacientes.ver','agenda.ver','agenda.criar','agenda.chegada','prontuario.ver','prontuario.evoluir']::public.app_permission[]
    when 'finance' then array['modulo.ver','agenda.ver','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber','financeiro.ver','financeiro.estornar','financeiro.cobranca_cancelar','financeiro.lancamentos_gerenciar','financeiro.contas_pagar_gerenciar','financeiro.categorias_gerenciar','indicadores.ver']::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$function$;

-- Concessão idempotente: membros ativos admin/finance que já têm módulos.
insert into public.clinic_member_permissions (clinic_id, member_id, permission)
select m.clinic_id, m.id, 'indicadores.ver'::public.app_permission
  from public.clinic_members m
 where m.active and m.role in ('admin','finance')
   and exists (select 1 from public.clinic_member_modules mm where mm.member_id = m.id)
on conflict do nothing;

-- Convites pendentes admin/finance.
insert into public.clinic_invite_permissions (clinic_id, invite_id, permission)
select i.clinic_id, i.id, 'indicadores.ver'::public.app_permission
  from public.clinic_invites i
 where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
   and i.role in ('admin','finance')
   and exists (select 1 from public.clinic_invite_modules im where im.invite_id = i.id)
on conflict do nothing;

-- Escopo: módulos da clínica que a conta pode ver em indicadores.
create or replace function public.indicators_scope(_clinic_id uuid, _module_ids uuid[] default null)
returns setof uuid language sql stable security definer set search_path to 'public'
as $$
  select cm.id from public.clinic_modules cm
   where cm.clinic_id = _clinic_id
     and (_module_ids is null or cm.id = any(_module_ids))
     and public.has_module_perm(_clinic_id, cm.id, 'indicadores.ver');
$$;
revoke all on function public.indicators_scope(uuid, uuid[]) from public, anon, authenticated;

-- Resumo dos indicadores.
create or replace function public.indicators_summary(
  _clinic_id uuid, _module_ids uuid[] default null,
  _from date default null, _to date default null, _professional_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare
  tz text; ini timestamptz; fim timestamptz;
  disp numeric := 0; ocup numeric := 0; res jsonb;
begin
  if _from is null or _to is null or _to < _from then
    raise exception 'Período inválido';
  end if;
  tz := public.clinic_timezone(_clinic_id);
  ini := (_from::timestamp) at time zone tz;
  fim := ((_to + 1)::timestamp) at time zone tz;

  with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
  dias as (select d::date as d from generate_series(_from, _to, interval '1 day') d),
  av as (
    select distinct pa.professional_id as p,
           (dias.d + make_interval(mins => pa.start_minute)) at time zone tz as s,
           (dias.d + make_interval(mins => pa.end_minute)) at time zone tz as e
      from public.professional_availability pa
      join dias on extract(dow from dias.d) = pa.weekday
     where pa.clinic_id = _clinic_id
       and pa.module_id in (select id from esc)
       and (_professional_id is null or pa.professional_id = _professional_id)
  ),
  avo as (select p, s, e, max(e) over (partition by p order by s rows between unbounded preceding and 1 preceding) pm from av),
  avg1 as (select p, s, e, count(*) filter (where pm is null or s > pm) over (partition by p order by s rows unbounded preceding) g from avo),
  mav as (select p, min(s) s, max(e) e from avg1 group by p, g),
  bl as (
    select pb.professional_id p, greatest(pb.starts_at, ini) s, least(pb.ends_at, fim) e
      from public.professional_blocks pb
     where pb.clinic_id = _clinic_id and pb.starts_at < fim and pb.ends_at > ini
       and pb.professional_id in (select p from mav)
  ),
  blo as (select p, s, e, max(e) over (partition by p order by s rows between unbounded preceding and 1 preceding) pm from bl),
  blg as (select p, s, e, count(*) filter (where pm is null or s > pm) over (partition by p order by s rows unbounded preceding) g from blo),
  mb as (select p, min(s) s, max(e) e from blg group by p, g),
  ap as (
    select a.professional_id p, a.starts_at s, a.ends_at e
      from public.appointments a
     where a.clinic_id = _clinic_id and a.module_id in (select id from esc)
       and a.status <> 'cancelado' and a.starts_at < fim and a.ends_at > ini
       and (_professional_id is null or a.professional_id = _professional_id)
  ),
  apo as (select p, s, e, max(e) over (partition by p order by s rows between unbounded preceding and 1 preceding) pm from ap),
  apg as (select p, s, e, count(*) filter (where pm is null or s > pm) over (partition by p order by s rows unbounded preceding) g from apo),
  mp as (select p, min(s) s, max(e) e from apg group by p, g),
  disp_total as (
    select coalesce(sum(greatest(0, extract(epoch from least(v.e, fim) - greatest(v.s, ini)) / 60)), 0) m from mav v
  ),
  disp_bloq as (
    select coalesce(sum(greatest(0, extract(epoch from least(least(v.e, fim), b.e) - greatest(greatest(v.s, ini), b.s)) / 60)), 0) m
      from mav v join mb b on b.p = v.p and b.s < least(v.e, fim) and b.e > greatest(v.s, ini)
  ),
  ocup_bruta as (
    select coalesce(sum(greatest(0, extract(epoch from least(least(a.e, v.e), fim) - greatest(greatest(a.s, v.s), ini)) / 60)), 0) m
      from mp a join mav v on v.p = a.p and v.s < a.e and v.e > a.s
  ),
  ocup_bloq as (
    select coalesce(sum(greatest(0, extract(epoch from least(least(least(a.e, v.e), fim), b.e) - greatest(greatest(greatest(a.s, v.s), ini), b.s)) / 60)), 0) m
      from mp a
      join mav v on v.p = a.p and v.s < a.e and v.e > a.s
      join mb b on b.p = a.p and b.s < least(a.e, v.e) and b.e > greatest(a.s, v.s)
  )
  select (select m from disp_total) - (select m from disp_bloq),
         (select m from ocup_bruta) - (select m from ocup_bloq)
    into disp, ocup;

  with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
  ags as (
    select a.* from public.appointments a
     where a.clinic_id = _clinic_id and a.module_id in (select id from esc)
       and a.starts_at >= ini and a.starts_at < fim
       and (_professional_id is null or a.professional_id = _professional_id)
  ),
  ch as (
    select c.* from public.charges c join ags a on a.id = c.appointment_id
     where c.clinic_id = _clinic_id
  ),
  pagos as (
    select coalesce(sum(p.amount_cents), 0) v
      from public.charge_payments p
      join public.charges c on c.id = p.charge_id
     where c.clinic_id = _clinic_id and c.module_id in (select id from esc)
       and p.paid_on between _from and _to
       and (_professional_id is null or exists (select 1 from public.appointments a where a.id = c.appointment_id and a.professional_id = _professional_id))
  ),
  estornos as (
    select coalesce(sum(r.amount_cents), 0) v
      from public.charge_refunds r
      join public.charges c on c.id = r.charge_id
     where c.clinic_id = _clinic_id and c.module_id in (select id from esc)
       and r.refunded_on between _from and _to
       and (_professional_id is null or exists (select 1 from public.appointments a where a.id = c.appointment_id and a.professional_id = _professional_id))
  ),
  abertas as (
    select c.id, c.due_date, c.amount_cents - public.charge_received_cents(c.id) saldo
      from public.charges c
     where c.clinic_id = _clinic_id and c.module_id in (select id from esc)
       and c.status = 'ativa' and c.amount_cents > 0
       and (_professional_id is null or exists (select 1 from public.appointments a where a.id = c.appointment_id and a.professional_id = _professional_id))
  ),
  fluxo as (
    select e.kind, e.status, e.amount_cents, e.effective_date d
      from public.finance_entries e
     where e.clinic_id = _clinic_id and e.module_id in (select id from esc)
    union all
    select 'entrada', 'realizado', p.amount_cents, p.paid_on
      from public.charge_payments p join public.charges c on c.id = p.charge_id
     where p.clinic_id = _clinic_id and c.module_id in (select id from esc)
    union all
    select 'saida', 'realizado', r.amount_cents, r.refunded_on
      from public.charge_refunds r join public.charges c on c.id = r.charge_id
     where r.clinic_id = _clinic_id and c.module_id in (select id from esc)
  ),
  fper as (select * from fluxo f where f.d between _from and _to and f.status = 'realizado')
  select jsonb_build_object(
    'total', (select count(*) from ags),
    'porEstado', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from ags group by status) t),
    'faltas', (select count(*) from ags where status = 'faltou'),
    'baseFaltas', (select count(*) from ags where status in ('faltou','chegou','em_atendimento','concluido')),
    'minutosDisponiveis', round(disp),
    'minutosOcupados', round(least(ocup, disp)),
    'recebidoLiquido', (select v from pagos) - (select v from estornos),
    'aReceberCents', (select coalesce(sum(saldo), 0) from abertas where saldo > 0),
    'vencidoCents', (select coalesce(sum(saldo), 0) from abertas where saldo > 0 and due_date < (now() at time zone tz)::date),
    'saidasRealizadas', (select coalesce(sum(amount_cents), 0) from fper where kind = 'saida'),
    'entradasRealizadas', (select coalesce(sum(amount_cents), 0) from fper where kind = 'entrada'),
    'resultadoCents', (select coalesce(sum(amount_cents), 0) from fper where kind = 'entrada')
                      - (select coalesce(sum(amount_cents), 0) from fper where kind = 'saida'),
    'retornos', (select count(*) from ags where origin_appointment_id is not null),
    'remarcacoes', (select count(*) from public.appointment_events ev
                     join public.appointments a on a.id = ev.appointment_id
                    where ev.clinic_id = _clinic_id and a.module_id in (select id from esc)
                      and ev.action = 'remarcado' and ev.created_at >= ini and ev.created_at < fim
                      and (_professional_id is null or a.professional_id = _professional_id))
  ) into res;

  return res;
end $$;
revoke all on function public.indicators_summary(uuid, uuid[], date, date, uuid) from public, anon;
grant execute on function public.indicators_summary(uuid, uuid[], date, date, uuid) to authenticated;

-- Produção por profissional.
create or replace function public.indicators_by_professional(
  _clinic_id uuid, _module_ids uuid[] default null,
  _from date default null, _to date default null, _professional_id uuid default null)
returns table(professional_id uuid, professional_name text, concluidos bigint, cobrado_cents bigint, recebido_cents bigint)
language plpgsql stable security definer set search_path to 'public'
as $$
declare tz text; ini timestamptz; fim timestamptz;
begin
  if _from is null or _to is null or _to < _from then raise exception 'Período inválido'; end if;
  tz := public.clinic_timezone(_clinic_id);
  ini := (_from::timestamp) at time zone tz;
  fim := ((_to + 1)::timestamp) at time zone tz;

  return query
  with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
  ags as (
    select a.id, a.professional_id, a.status from public.appointments a
     where a.clinic_id = _clinic_id and a.module_id in (select id from esc)
       and a.starts_at >= ini and a.starts_at < fim
       and (_professional_id is null or a.professional_id = _professional_id)
  ),
  ch as (
    select c.id, c.amount_cents, a.professional_id
      from public.charges c join ags a on a.id = c.appointment_id
     where c.status = 'ativa'
  )
  select p.id, p.name,
         (select count(*) from ags where ags.professional_id = p.id and ags.status = 'concluido'),
         coalesce((select sum(c.amount_cents) from ch c where c.professional_id = p.id), 0)::bigint,
         coalesce((select sum(public.charge_received_cents(c.id)) from ch c where c.professional_id = p.id), 0)::bigint
    from public.professionals p
   where p.clinic_id = _clinic_id
     and exists (select 1 from ags where ags.professional_id = p.id)
   order by p.name;
end $$;
revoke all on function public.indicators_by_professional(uuid, uuid[], date, date, uuid) from public, anon;
grant execute on function public.indicators_by_professional(uuid, uuid[], date, date, uuid) to authenticated;

-- Detalhamento paginado.
create or replace function public.indicators_details(
  _clinic_id uuid, _kind text, _module_ids uuid[] default null,
  _from date default null, _to date default null, _professional_id uuid default null,
  _limit integer default 20, _offset integer default 0)
returns table(occurred text, titulo text, subtitulo text, modulo text, situacao text,
              amount_cents integer, total_cents integer, total_count bigint)
language plpgsql stable security definer set search_path to 'public'
as $$
declare tz text; ini timestamptz; fim timestamptz;
begin
  if _from is null or _to is null or _to < _from then raise exception 'Período inválido'; end if;
  if _limit is null or _limit < 1 or _limit > 50 then _limit := 20; end if;
  tz := public.clinic_timezone(_clinic_id);
  ini := (_from::timestamp) at time zone tz;
  fim := ((_to + 1)::timestamp) at time zone tz;

  if _kind in ('atendimentos','faltas','ocupacao','retornos') then
    return query
    with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
    base as (
      select to_char(a.starts_at at time zone tz, 'YYYY-MM-DD"T"HH24:MI') o,
             pt.name pac, pr.name pro, cm.name mo, a.status st, a.starts_at ord
        from public.appointments a
        join public.patients pt on pt.id = a.patient_id
        join public.professionals pr on pr.id = a.professional_id
        join public.clinic_modules cm on cm.id = a.module_id
       where a.clinic_id = _clinic_id and a.module_id in (select id from esc)
         and a.starts_at >= ini and a.starts_at < fim
         and (_professional_id is null or a.professional_id = _professional_id)
         and (_kind <> 'faltas' or a.status = 'faltou')
         and (_kind <> 'ocupacao' or a.status <> 'cancelado')
         and (_kind <> 'retornos' or a.origin_appointment_id is not null)
    )
    select b.o, b.pac, b.pro, b.mo, b.st, null::integer, null::integer, (select count(*) from base)
      from base b order by b.ord desc limit _limit offset _offset;

  elsif _kind in ('recebimentos','saidas','resultado') then
    return query
    with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
    fluxo as (
      select e.effective_date d, e.description desc_, 'Manual'::text org, cm.name mo, e.kind k, e.amount_cents amt
        from public.finance_entries e join public.clinic_modules cm on cm.id = e.module_id
       where e.clinic_id = _clinic_id and e.module_id in (select id from esc) and e.status = 'realizado'
      union all
      select p.paid_on, coalesce(c.description, 'Recebimento de atendimento'), 'Atendimento', cm.name, 'entrada', p.amount_cents
        from public.charge_payments p join public.charges c on c.id = p.charge_id
        join public.clinic_modules cm on cm.id = c.module_id
       where p.clinic_id = _clinic_id and c.module_id in (select id from esc)
      union all
      select r.refunded_on, 'Estorno de recebimento', 'Atendimento', cm.name, 'saida', r.amount_cents
        from public.charge_refunds r join public.charges c on c.id = r.charge_id
        join public.clinic_modules cm on cm.id = c.module_id
       where r.clinic_id = _clinic_id and c.module_id in (select id from esc)
    ),
    base as (
      select * from fluxo f
       where f.d between _from and _to
         and (_kind <> 'recebimentos' or (f.k = 'entrada' and f.org = 'Atendimento'))
         and (_kind <> 'saidas' or f.k = 'saida')
    )
    select to_char(b.d, 'YYYY-MM-DD'), b.desc_, b.org, b.mo, b.k, b.amt, null::integer, (select count(*) from base)
      from base b order by b.d desc limit _limit offset _offset;

  elsif _kind in ('a_receber','vencido') then
    return query
    with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
    base as (
      select to_char(c.due_date, 'YYYY-MM-DD') o, pt.name pac,
             to_char(a.starts_at at time zone tz, 'YYYY-MM-DD"T"HH24:MI') at_, cm.name mo,
             c.amount_cents tot, c.amount_cents - public.charge_received_cents(c.id) saldo, c.due_date dd
        from public.charges c
        join public.appointments a on a.id = c.appointment_id
        join public.patients pt on pt.id = c.patient_id
        join public.clinic_modules cm on cm.id = c.module_id
       where c.clinic_id = _clinic_id and c.module_id in (select id from esc)
         and c.status = 'ativa' and c.amount_cents > 0
         and (_professional_id is null or a.professional_id = _professional_id)
         and c.amount_cents - public.charge_received_cents(c.id) > 0
         and (_kind <> 'vencido' or c.due_date < (now() at time zone tz)::date)
    )
    select b.o, b.pac, b.at_, b.mo, 'saldo'::text, b.saldo, b.tot, (select count(*) from base)
      from base b order by b.dd asc limit _limit offset _offset;
  else
    raise exception 'Detalhamento desconhecido';
  end if;
end $$;
revoke all on function public.indicators_details(uuid, text, uuid[], date, date, uuid, integer, integer) from public, anon;
grant execute on function public.indicators_details(uuid, text, uuid[], date, date, uuid, integer, integer) to authenticated;
