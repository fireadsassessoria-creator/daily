create or replace function public.set_budget_status(_budget_id uuid, _status text, _reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare _b public.budgets%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  _b := public.budget_load(_budget_id);
  if _status = 'cancelado' then
    if not public.has_module_perm(_b.clinic_id,_b.module_id,'orcamentos.cancelar') then raise exception 'Sem permissão para cancelar orçamentos'; end if;
    if nullif(btrim(coalesce(_reason,'')),'') is null then raise exception 'Informe o motivo'; end if;
    update public.budgets set status='cancelado', cancel_reason=btrim(_reason), updated_at=now() where id=_b.id returning * into _b;
  elsif _status = 'recusado' then
    if not public.has_module_perm(_b.clinic_id,_b.module_id,'orcamentos.gerenciar') then raise exception 'Sem permissão para alterar orçamentos'; end if;
    if nullif(btrim(coalesce(_reason,'')),'') is null then raise exception 'Informe o motivo'; end if;
    update public.budgets set status='recusado', reject_reason=btrim(_reason), updated_at=now() where id=_b.id returning * into _b;
  elsif _status = 'enviado' then
    if not public.has_module_perm(_b.clinic_id,_b.module_id,'orcamentos.gerenciar') then raise exception 'Sem permissão para alterar orçamentos'; end if;
    update public.budgets set status='enviado', updated_at=now() where id=_b.id returning * into _b;
  else raise exception 'Situação inválida'; end if;
  perform public.budget_log(_b,'situacao_'||_status,_reason);
end;
$$;