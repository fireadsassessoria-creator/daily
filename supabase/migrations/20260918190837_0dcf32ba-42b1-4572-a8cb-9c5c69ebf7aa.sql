create or replace function public.save_budget(_patient_id uuid, _payer text, _items jsonb, _plan_id uuid default null, _valid_until date default null, _notes text default null, _discount_cents integer default 0, _id uuid default null, _request_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _pa public.patients%rowtype; _b public.budgets%rowtype; _id2 uuid;
  _bruto integer := 0; _total integer; _n integer; _it jsonb; _pos integer := 0;
  _q integer; _u integer;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _pa from public.patients where id = _patient_id;
  if _pa.id is null
     or not public.has_module_perm(_pa.clinic_id, _pa.module_id, 'orcamentos.ver')
     or not public.can_access_individual_patient(_pa.clinic_id, _pa.module_id, _pa.id) then
    raise exception 'Paciente não encontrado';
  end if;
  if not public.has_module_perm(_pa.clinic_id, _pa.module_id, 'orcamentos.gerenciar') then raise exception 'Sem permissão para gerenciar orçamentos neste módulo'; end if;
  if _payer not in ('paciente','convenio','ambos') then raise exception 'Pagador inválido'; end if;
  if _payer in ('convenio','ambos') then
    if _plan_id is null then raise exception 'Informe o plano ou convênio'; end if;
    if not exists (select 1 from public.budget_plans p where p.id = _plan_id and p.module_id = _pa.module_id) then raise exception 'Plano fora deste módulo'; end if;
  else _plan_id := null; end if;
  if _discount_cents is null or _discount_cents < 0 then raise exception 'Desconto inválido'; end if;
  for _it in select * from jsonb_array_elements(coalesce(_items, '[]'::jsonb)) loop
    _q := (_it->>'quantity')::integer; _u := (_it->>'unitCents')::integer;
    if nullif(btrim(coalesce(_it->>'description','')), '') is null then raise exception 'Informe a descrição do item'; end if;
    if _q is null or _q <= 0 then raise exception 'Quantidade inválida'; end if;
    if _u is null or _u < 0 then raise exception 'Valor unitário inválido'; end if;
    _bruto := _bruto + _q * _u;
  end loop;
  if _bruto > 2147483647 then raise exception 'Valor inválido'; end if;
  if _discount_cents > _bruto then raise exception 'O desconto não pode ser maior que o total dos itens'; end if;
  _total := _bruto - _discount_cents;
  if _id is null and _request_id is not null then
    select id into _id2 from public.budgets where module_id = _pa.module_id and request_id = _request_id;
    if _id2 is not null then return _id2; end if;
  end if;
  if _id is null then
    perform pg_advisory_xact_lock(hashtext(_pa.module_id::text));
    select coalesce(max(number), 0) + 1 into _n from public.budgets where module_id = _pa.module_id;
    insert into public.budgets (clinic_id, module_id, patient_id, number, status, payer, plan_id, valid_until, notes, discount_cents, gross_cents, total_cents, request_id, created_by)
    values (_pa.clinic_id, _pa.module_id, _pa.id, _n, 'rascunho', _payer, _plan_id, _valid_until, nullif(btrim(coalesce(_notes,'')), ''), _discount_cents, _bruto, _total, _request_id, auth.uid())
    returning * into _b;
  else
    select * into _b from public.budgets where id = _id for update;
    if _b.id is null
       or not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.ver')
       or not public.can_access_individual_patient(_b.clinic_id, _b.module_id, _b.patient_id) then raise exception 'Orçamento não encontrado'; end if;
    if _b.patient_id <> _patient_id then raise exception 'O orçamento não muda de paciente'; end if;
    if _b.status not in ('rascunho','enviado') then raise exception 'Orçamento aprovado, recusado ou cancelado não pode ser alterado'; end if;
    update public.budgets set payer=_payer, plan_id=_plan_id, valid_until=_valid_until, notes=nullif(btrim(coalesce(_notes,'')), ''), discount_cents=_discount_cents, gross_cents=_bruto, total_cents=_total, updated_at=now() where id=_b.id returning * into _b;
    delete from public.budget_items where budget_id = _b.id;
  end if;
  for _it in select * from jsonb_array_elements(coalesce(_items, '[]'::jsonb)) loop
    _pos := _pos + 1; _q := (_it->>'quantity')::integer; _u := (_it->>'unitCents')::integer;
    insert into public.budget_items (clinic_id,module_id,budget_id,position,description,quantity,unit_cents,subtotal_cents)
    values (_b.clinic_id,_b.module_id,_b.id,_pos,btrim(_it->>'description'),_q,_u,_q*_u);
  end loop;
  perform public.budget_log(_b, case when _id is null then 'criado' else 'editado' end, null);
  return _b.id;
end;
$$;