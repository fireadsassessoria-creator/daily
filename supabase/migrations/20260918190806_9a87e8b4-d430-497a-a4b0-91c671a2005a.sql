create or replace function public.get_budget(_budget_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare _b public.budgets%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  _b := public.budget_load(_budget_id);
  return jsonb_build_object(
    'budget', to_jsonb(_b),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.position) from public.budget_items i where i.budget_id = _b.id), '[]'::jsonb),
    'installments', coalesce((select jsonb_agg(to_jsonb(bi) order by bi.number) from public.budget_installments bi where bi.budget_id = _b.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc) from public.budget_events e where e.budget_id = _b.id), '[]'::jsonb)
  );
end;
$$;