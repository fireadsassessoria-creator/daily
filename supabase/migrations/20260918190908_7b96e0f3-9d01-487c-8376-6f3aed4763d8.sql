create or replace function public.approve_budget(_budget_id uuid, _first_due date, _installments integer, _request_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare _b public.budgets%rowtype; _itens integer; _base integer; _resto integer; _i integer; _valor integer; _venc date; _charge uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Requisição inválida'; end if;
  _b := public.budget_load(_budget_id);
  select * into _b from public.budgets where id = _b.id for update;
  if not public.has_module_perm(_b.clinic_id,_b.module_id,'orcamentos.aprovar') then raise exception 'Sem permissão para aprovar orçamentos neste módulo'; end if;
  if _b.status='aprovado' then
    if _b.approve_request_id=_request_id then return (select count(*)::integer from public.budget_installments where budget_id=_b.id); end if;
    raise exception 'Orçamento já aprovado';
  end if;
  if _b.status not in ('rascunho','enviado') then raise exception 'Situação atual não permite aprovação'; end if;
  select count(*) into _itens from public.budget_items where budget_id=_b.id;
  if _itens=0 then raise exception 'Inclua ao menos um item antes de aprovar'; end if;
  if _installments is null or _installments<1 or _installments>24 then raise exception 'Quantidade de parcelas inválida'; end if;
  if _first_due is null then raise exception 'Informe a data da primeira parcela'; end if;
  if _b.total_cents>0 and _installments>_b.total_cents then raise exception 'Parcelas demais para este valor: o total não pode ser dividido em % parcelas sem gerar parcela de valor zero',_installments; end if;
  update public.budgets set status='aprovado',approved_at=now(),approve_request_id=_request_id,updated_at=now() where id=_b.id returning * into _b;
  if _b.total_cents=0 then perform public.budget_log(_b,'aprovado_sem_cobranca','Total zero: nenhuma cobrança foi criada'); return 0; end if;
  _base:=_b.total_cents/_installments; _resto:=_b.total_cents-(_base*_installments);
  for _i in 1.._installments loop
    _valor:=_base+case when _i<=_resto then 1 else 0 end; _venc:=(_first_due+make_interval(months=>_i-1))::date;
    insert into public.charges(clinic_id,module_id,patient_id,appointment_id,origin,amount_cents,description,due_date,created_by)
    values(_b.clinic_id,_b.module_id,_b.patient_id,null,'orcamento',_valor,'Orçamento nº '||_b.number||' — parcela '||_i||'/'||_installments,_venc,auth.uid()) returning id into _charge;
    insert into public.budget_installments(clinic_id,module_id,budget_id,number,amount_cents,due_date,charge_id) values(_b.clinic_id,_b.module_id,_b.id,_i,_valor,_venc,_charge);
    perform public.log_charge_event(_charge,_b.clinic_id,'cobranca_criada',_valor,'Parcela de orçamento');
  end loop;
  perform public.budget_log(_b,'aprovado',_installments||' parcela(s)'); return _installments;
end;
$$;