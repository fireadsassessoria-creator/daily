-- Indicadores: recebido líquido por forma de pagamento.
-- Somente leitura. Mesma base do "recebidoLiquido" de indicators_summary
-- (pagamentos menos estornos com data no período), separada pela forma do
-- pagamento; o estorno conta na forma do pagamento que ele devolveu.
create or replace function public.indicators_payment_methods(
  _clinic_id uuid, _module_ids uuid[] default null,
  _from date default null, _to date default null, _professional_id uuid default null)
returns table(method text, received_cents bigint, refunded_cents bigint)
language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if _from is null or _to is null or _to < _from then
    raise exception 'Período inválido';
  end if;

  return query
  with esc as (
    select s.id from public.indicators_scope(_clinic_id, _module_ids) as s(id)
     where public.has_module_perm(_clinic_id, s.id, 'financeiro.ver')
  ),
  pagos as (
    select p.method, sum(p.amount_cents)::bigint v
      from public.charge_payments p
      join public.charges c on c.id = p.charge_id
     where c.clinic_id = _clinic_id and c.module_id in (select id from esc)
       and p.paid_on between _from and _to
       and (_professional_id is null or exists (select 1 from public.appointments a where a.id = c.appointment_id and a.professional_id = _professional_id))
     group by p.method
  ),
  estornos as (
    select p.method, sum(r.amount_cents)::bigint v
      from public.charge_refunds r
      join public.charge_payments p on p.id = r.payment_id
      join public.charges c on c.id = r.charge_id
     where c.clinic_id = _clinic_id and c.module_id in (select id from esc)
       and r.refunded_on between _from and _to
       and (_professional_id is null or exists (select 1 from public.appointments a where a.id = c.appointment_id and a.professional_id = _professional_id))
     group by p.method
  )
  select coalesce(pg.method, es.method), coalesce(pg.v, 0), coalesce(es.v, 0)
    from pagos pg full join estornos es on es.method = pg.method;
end $$;

revoke all on function public.indicators_payment_methods(uuid, uuid[], date, date, uuid) from public, anon;
grant execute on function public.indicators_payment_methods(uuid, uuid[], date, date, uuid) to authenticated;
