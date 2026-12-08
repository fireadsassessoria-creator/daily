-- ============================ 1. tetos por função ============================
CREATE OR REPLACE FUNCTION public.role_max_permissions(_role text)
 RETURNS app_permission[] LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $function$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array['modulo.ver','pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar','agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber','orcamentos.ver','orcamentos.gerenciar']::public.app_permission[]
    when 'professional' then array['modulo.ver','pacientes.ver','agenda.ver','agenda.criar','agenda.chegada','prontuario.ver','prontuario.evoluir']::public.app_permission[]
    when 'finance' then array['modulo.ver','agenda.ver','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber','financeiro.ver','financeiro.estornar','financeiro.cobranca_cancelar','financeiro.lancamentos_gerenciar','financeiro.contas_pagar_gerenciar','financeiro.categorias_gerenciar','indicadores.ver','orcamentos.ver','orcamentos.aprovar','orcamentos.cancelar','planos.gerenciar']::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$function$;

-- concessões idempotentes a membros ativos (mesmos módulos que já possuem)
INSERT INTO public.clinic_member_permissions (clinic_id, member_id, permission)
SELECT m.clinic_id, m.id, p.perm
  FROM public.clinic_members m
  CROSS JOIN LATERAL (
    SELECT unnest(case m.role
      when 'admin' then array['orcamentos.ver','orcamentos.gerenciar','orcamentos.aprovar','orcamentos.cancelar','planos.gerenciar']::public.app_permission[]
      when 'reception' then array['orcamentos.ver','orcamentos.gerenciar']::public.app_permission[]
      when 'finance' then array['orcamentos.ver','orcamentos.aprovar','orcamentos.cancelar','planos.gerenciar']::public.app_permission[]
      else '{}'::public.app_permission[] end) AS perm
  ) p
 WHERE m.active AND m.role in ('admin','reception','finance')
   AND exists (select 1 from public.clinic_member_modules mm where mm.member_id = m.id)
ON CONFLICT DO NOTHING;

INSERT INTO public.clinic_invite_permissions (clinic_id, invite_id, permission)
SELECT i.clinic_id, i.id, p.perm
  FROM public.clinic_invites i
  CROSS JOIN LATERAL (
    SELECT unnest(case i.role
      when 'admin' then array['orcamentos.ver','orcamentos.gerenciar','orcamentos.aprovar','orcamentos.cancelar','planos.gerenciar']::public.app_permission[]
      when 'reception' then array['orcamentos.ver','orcamentos.gerenciar']::public.app_permission[]
      when 'finance' then array['orcamentos.ver','orcamentos.aprovar','orcamentos.cancelar','planos.gerenciar']::public.app_permission[]
      else '{}'::public.app_permission[] end) AS perm
  ) p
 WHERE i.accepted_at is null AND i.revoked_at is null AND i.expires_at > now()
   AND i.role in ('admin','reception','finance')
   AND exists (select 1 from public.clinic_invite_modules im where im.invite_id = i.id)
ON CONFLICT DO NOTHING;

-- ==================== 2. generalização das cobranças ========================
ALTER TABLE public.charges ALTER COLUMN appointment_id DROP NOT NULL;
ALTER TABLE public.charges ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'atendimento';
ALTER TABLE public.charges DROP CONSTRAINT IF EXISTS charges_origin_check;
ALTER TABLE public.charges ADD CONSTRAINT charges_origin_check CHECK (
  (origin = 'atendimento' AND appointment_id IS NOT NULL)
  OR (origin = 'orcamento' AND appointment_id IS NULL)
);

CREATE OR REPLACE FUNCTION public.guard_charge_scope()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
begin
  if new.clinic_id <> old.clinic_id or new.module_id <> old.module_id
     or new.patient_id <> old.patient_id
     or new.appointment_id is distinct from old.appointment_id
     or new.origin <> old.origin then
    raise exception 'A cobrança não muda de clínica, módulo, paciente ou origem';
  end if;
  new.updated_at := now();
  return new;
end $function$;

-- ============================ 3. tabelas novas ==============================
CREATE TABLE public.budget_plans (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  name text not null,
  operator text,
  notes text,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
CREATE UNIQUE INDEX budget_plans_module_name_key ON public.budget_plans (module_id, lower(name));
CREATE UNIQUE INDEX budget_plans_id_module_key ON public.budget_plans (id, module_id);
GRANT ALL ON public.budget_plans TO service_role;
ALTER TABLE public.budget_plans ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.budgets (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  patient_id uuid not null references public.patients(id),
  number integer not null,
  status text not null default 'rascunho' check (status in ('rascunho','enviado','aprovado','recusado','cancelado')),
  payer text not null check (payer in ('paciente','convenio','ambos')),
  plan_id uuid,
  valid_until date,
  notes text,
  discount_cents integer not null default 0 check (discount_cents >= 0),
  gross_cents integer not null default 0 check (gross_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  reject_reason text,
  cancel_reason text,
  approved_at timestamptz,
  approve_request_id uuid,
  request_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint budgets_plan_scope_fkey foreign key (plan_id, module_id) references public.budget_plans (id, module_id)
);
CREATE UNIQUE INDEX budgets_module_number_key ON public.budgets (module_id, number);
CREATE UNIQUE INDEX budgets_module_request_key ON public.budgets (module_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX budgets_patient_idx ON public.budgets (patient_id, created_at DESC);
GRANT ALL ON public.budgets TO service_role;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.budget_items (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  budget_id uuid not null references public.budgets(id) on delete cascade,
  position integer not null,
  description text not null,
  quantity integer not null check (quantity > 0),
  unit_cents integer not null check (unit_cents >= 0),
  subtotal_cents integer not null check (subtotal_cents >= 0)
);
CREATE UNIQUE INDEX budget_items_pos_key ON public.budget_items (budget_id, position);
GRANT ALL ON public.budget_items TO service_role;
ALTER TABLE public.budget_items ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.budget_installments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  budget_id uuid not null references public.budgets(id),
  number integer not null check (number > 0),
  amount_cents integer not null check (amount_cents > 0),
  due_date date not null,
  charge_id uuid unique references public.charges(id),
  created_at timestamptz not null default now()
);
CREATE UNIQUE INDEX budget_installments_number_key ON public.budget_installments (budget_id, number);
GRANT ALL ON public.budget_installments TO service_role;
ALTER TABLE public.budget_installments ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.budget_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null references public.clinic_modules(id),
  budget_id uuid not null references public.budgets(id),
  action text not null,
  status text,
  total_cents integer,
  detail text,
  actor uuid,
  created_at timestamptz not null default now()
);
CREATE INDEX budget_events_budget_idx ON public.budget_events (budget_id, created_at);
GRANT ALL ON public.budget_events TO service_role;
ALTER TABLE public.budget_events ENABLE ROW LEVEL SECURITY;

-- ============================ 4. helpers internos ===========================
CREATE OR REPLACE FUNCTION public.budget_log(_b public.budgets, _action text, _detail text)
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$
  insert into public.budget_events (clinic_id, module_id, budget_id, action, status, total_cents, detail, actor)
  values (_b.clinic_id, _b.module_id, _b.id, _action, _b.status, _b.total_cents,
          nullif(btrim(coalesce(_detail,'')), ''), auth.uid());
$$;
REVOKE ALL ON FUNCTION public.budget_log(public.budgets, text, text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.budget_load(_budget_id uuid)
 RETURNS public.budgets LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
declare _b public.budgets%rowtype;
begin
  select * into _b from public.budgets where id = _budget_id;
  if _b.id is null or not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.ver') then
    raise exception 'Orçamento não encontrado';
  end if;
  return _b;
end $$;
REVOKE ALL ON FUNCTION public.budget_load(uuid) FROM public, anon, authenticated;

-- ============================ 5. planos/convênios ===========================
CREATE OR REPLACE FUNCTION public.list_budget_plans(_clinic_id uuid, _module_ids uuid[] DEFAULT NULL, _only_active boolean DEFAULT false)
 RETURNS TABLE(id uuid, module_id uuid, module_name text, name text, operator text, notes text, active boolean, in_use boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  select p.id, p.module_id, cm.name, p.name, p.operator, p.notes, p.active,
         exists (select 1 from public.budgets b where b.plan_id = p.id)
    from public.budget_plans p
    join public.clinic_modules cm on cm.id = p.module_id
   where p.clinic_id = _clinic_id
     and (_module_ids is null or p.module_id = any(_module_ids))
     and (not _only_active or p.active)
     and public.has_module_perm(p.clinic_id, p.module_id, 'orcamentos.ver')
   order by p.active desc, p.name;
$$;
REVOKE ALL ON FUNCTION public.list_budget_plans(uuid, uuid[], boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.list_budget_plans(uuid, uuid[], boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_budget_plan(_clinic_id uuid, _module_id uuid, _name text, _operator text DEFAULT NULL, _notes text DEFAULT NULL, _active boolean DEFAULT true, _id uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare _r uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'planos.gerenciar') then
    raise exception 'Sem permissão para gerenciar planos neste módulo';
  end if;
  if not exists (select 1 from public.clinic_modules cm where cm.id = _module_id and cm.clinic_id = _clinic_id) then
    raise exception 'Módulo fora desta clínica';
  end if;
  if nullif(btrim(coalesce(_name,'')), '') is null then raise exception 'Informe o nome do plano'; end if;

  if _id is null then
    insert into public.budget_plans (clinic_id, module_id, name, operator, notes, active, created_by)
    values (_clinic_id, _module_id, btrim(_name), nullif(btrim(coalesce(_operator,'')), ''),
            nullif(btrim(coalesce(_notes,'')), ''), coalesce(_active, true), auth.uid())
    returning id into _r;
    return _r;
  end if;

  update public.budget_plans
     set name = btrim(_name), operator = nullif(btrim(coalesce(_operator,'')), ''),
         notes = nullif(btrim(coalesce(_notes,'')), ''), active = coalesce(_active, true), updated_at = now()
   where id = _id and clinic_id = _clinic_id and module_id = _module_id
   returning id into _r;
  if _r is null then raise exception 'Plano não encontrado'; end if;
  return _r;
end $$;
REVOKE ALL ON FUNCTION public.save_budget_plan(uuid, uuid, text, text, text, boolean, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_budget_plan(uuid, uuid, text, text, text, boolean, uuid) TO authenticated;

-- ============================== 6. orçamentos ===============================
CREATE OR REPLACE FUNCTION public.list_budgets(_patient_id uuid)
 RETURNS TABLE(id uuid, number integer, status text, payer text, plan_name text, valid_until date, total_cents integer, created_at timestamptz)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  select b.id, b.number, b.status, b.payer, p.name, b.valid_until, b.total_cents, b.created_at
    from public.budgets b
    left join public.budget_plans p on p.id = b.plan_id
   where b.patient_id = _patient_id
     and public.has_module_perm(b.clinic_id, b.module_id, 'orcamentos.ver')
   order by b.created_at desc;
$$;
REVOKE ALL ON FUNCTION public.list_budgets(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.list_budgets(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_budget(_budget_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
declare _b public.budgets%rowtype;
begin
  _b := public.budget_load(_budget_id);
  return jsonb_build_object(
    'id', _b.id, 'clinicId', _b.clinic_id, 'moduleId', _b.module_id, 'patientId', _b.patient_id,
    'number', _b.number, 'status', _b.status, 'payer', _b.payer, 'planId', _b.plan_id,
    'planName', (select p.name from public.budget_plans p where p.id = _b.plan_id),
    'validUntil', _b.valid_until, 'notes', _b.notes,
    'discountCents', _b.discount_cents, 'grossCents', _b.gross_cents, 'totalCents', _b.total_cents,
    'rejectReason', _b.reject_reason, 'cancelReason', _b.cancel_reason, 'approvedAt', _b.approved_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'position', i.position,
        'description', i.description, 'quantity', i.quantity, 'unitCents', i.unit_cents,
        'subtotalCents', i.subtotal_cents) order by i.position)
      from public.budget_items i where i.budget_id = _b.id), '[]'::jsonb),
    'installments', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'number', n.number,
        'amountCents', n.amount_cents, 'dueDate', n.due_date, 'chargeId', n.charge_id,
        'chargeStatus', (select c.status from public.charges c where c.id = n.charge_id),
        'receivedCents', coalesce(public.charge_received_cents(n.charge_id), 0)) order by n.number)
      from public.budget_installments n where n.budget_id = _b.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('action', e.action, 'status', e.status,
        'totalCents', e.total_cents, 'detail', e.detail, 'createdAt', e.created_at) order by e.created_at)
      from public.budget_events e where e.budget_id = _b.id), '[]'::jsonb)
  );
end $$;
REVOKE ALL ON FUNCTION public.get_budget(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_budget(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_budget(
  _patient_id uuid, _payer text, _items jsonb, _plan_id uuid DEFAULT NULL,
  _valid_until date DEFAULT NULL, _notes text DEFAULT NULL, _discount_cents integer DEFAULT 0,
  _id uuid DEFAULT NULL, _request_id uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare
  _pa public.patients%rowtype; _b public.budgets%rowtype; _id2 uuid;
  _bruto integer := 0; _total integer; _n integer; _it jsonb; _pos integer := 0;
  _q integer; _u integer;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _pa from public.patients where id = _patient_id;
  if _pa.id is null or not public.has_module_perm(_pa.clinic_id, _pa.module_id, 'orcamentos.ver') then
    raise exception 'Paciente não encontrado';
  end if;
  if not public.has_module_perm(_pa.clinic_id, _pa.module_id, 'orcamentos.gerenciar') then
    raise exception 'Sem permissão para gerenciar orçamentos neste módulo';
  end if;
  if _payer not in ('paciente','convenio','ambos') then raise exception 'Pagador inválido'; end if;
  if _payer in ('convenio','ambos') then
    if _plan_id is null then raise exception 'Informe o plano ou convênio'; end if;
    if not exists (select 1 from public.budget_plans p where p.id = _plan_id and p.module_id = _pa.module_id) then
      raise exception 'Plano fora deste módulo';
    end if;
  else
    _plan_id := null;
  end if;
  if _discount_cents is null or _discount_cents < 0 then raise exception 'Desconto inválido'; end if;

  for _it in select * from jsonb_array_elements(coalesce(_items, '[]'::jsonb)) loop
    _q := (_it->>'quantity')::integer;
    _u := (_it->>'unitCents')::integer;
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
    insert into public.budgets (clinic_id, module_id, patient_id, number, status, payer, plan_id,
                                valid_until, notes, discount_cents, gross_cents, total_cents, request_id, created_by)
    values (_pa.clinic_id, _pa.module_id, _pa.id, _n, 'rascunho', _payer, _plan_id, _valid_until,
            nullif(btrim(coalesce(_notes,'')), ''), _discount_cents, _bruto, _total, _request_id, auth.uid())
    returning * into _b;
  else
    select * into _b from public.budgets where id = _id for update;
    if _b.id is null or not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.ver') then
      raise exception 'Orçamento não encontrado';
    end if;
    if _b.patient_id <> _patient_id then raise exception 'O orçamento não muda de paciente'; end if;
    if _b.status not in ('rascunho','enviado') then raise exception 'Orçamento aprovado, recusado ou cancelado não pode ser alterado'; end if;
    update public.budgets
       set payer = _payer, plan_id = _plan_id, valid_until = _valid_until,
           notes = nullif(btrim(coalesce(_notes,'')), ''), discount_cents = _discount_cents,
           gross_cents = _bruto, total_cents = _total, updated_at = now()
     where id = _b.id returning * into _b;
    delete from public.budget_items where budget_id = _b.id;
  end if;

  for _it in select * from jsonb_array_elements(coalesce(_items, '[]'::jsonb)) loop
    _pos := _pos + 1;
    _q := (_it->>'quantity')::integer; _u := (_it->>'unitCents')::integer;
    insert into public.budget_items (clinic_id, module_id, budget_id, position, description, quantity, unit_cents, subtotal_cents)
    values (_b.clinic_id, _b.module_id, _b.id, _pos, btrim(_it->>'description'), _q, _u, _q * _u);
  end loop;

  perform public.budget_log(_b, case when _id is null then 'criado' else 'editado' end, null);
  return _b.id;
end $$;
REVOKE ALL ON FUNCTION public.save_budget(uuid, text, jsonb, uuid, date, text, integer, uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_budget(uuid, text, jsonb, uuid, date, text, integer, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_budget_status(_budget_id uuid, _status text, _reason text DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare _b public.budgets%rowtype; _itens integer; _rec integer;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _b from public.budgets where id = _budget_id for update;
  if _b.id is null or not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.ver') then
    raise exception 'Orçamento não encontrado';
  end if;
  select count(*) into _itens from public.budget_items where budget_id = _b.id;

  if _status in ('rascunho','enviado') then
    if not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.gerenciar') then
      raise exception 'Sem permissão para gerenciar orçamentos neste módulo';
    end if;
    if _b.status not in ('rascunho','enviado') then raise exception 'Situação atual não permite esta mudança'; end if;
    if _status = 'enviado' and _itens = 0 then raise exception 'Inclua ao menos um item antes de marcar como enviado'; end if;

  elsif _status = 'recusado' then
    if not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.gerenciar') then
      raise exception 'Sem permissão para gerenciar orçamentos neste módulo';
    end if;
    if _b.status not in ('rascunho','enviado') then raise exception 'Orçamento aprovado, recusado ou cancelado não pode ser recusado'; end if;
    if nullif(btrim(coalesce(_reason,'')), '') is null then raise exception 'Informe o motivo da recusa'; end if;

  elsif _status = 'cancelado' then
    if not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.cancelar') then
      raise exception 'Sem permissão para cancelar orçamentos neste módulo';
    end if;
    if _b.status = 'cancelado' then return; end if;
    if nullif(btrim(coalesce(_reason,'')), '') is null then raise exception 'Informe o motivo do cancelamento'; end if;
    if _b.status = 'aprovado' then
      select count(*) into _rec from public.budget_installments n
       where n.budget_id = _b.id and n.charge_id is not null
         and (exists (select 1 from public.charge_payments p where p.charge_id = n.charge_id)
              or exists (select 1 from public.charge_refunds r where r.charge_id = n.charge_id));
      if _rec > 0 then
        raise exception 'Há recebimento ou estorno nas parcelas; resolva o financeiro antes de cancelar o orçamento';
      end if;
      update public.charges c
         set status = 'cancelada', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(_reason)
       where c.status = 'ativa'
         and c.id in (select n.charge_id from public.budget_installments n where n.budget_id = _b.id and n.charge_id is not null);
      perform public.log_charge_event(n.charge_id, _b.clinic_id, 'cobranca_cancelada', n.amount_cents, _reason)
         from public.budget_installments n where n.budget_id = _b.id and n.charge_id is not null;
    end if;
  else
    raise exception 'Situação inválida';
  end if;

  update public.budgets
     set status = _status, updated_at = now(),
         reject_reason = case when _status = 'recusado' then btrim(_reason) else reject_reason end,
         cancel_reason = case when _status = 'cancelado' then btrim(_reason) else cancel_reason end
   where id = _b.id returning * into _b;
  perform public.budget_log(_b, 'situacao_' || _status, _reason);
end $$;
REVOKE ALL ON FUNCTION public.set_budget_status(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_budget_status(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_budget(_budget_id uuid, _first_due date, _installments integer, _request_id uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare
  _b public.budgets%rowtype; _itens integer; _base integer; _resto integer;
  _i integer; _valor integer; _venc date; _charge uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Requisição inválida'; end if;
  select * into _b from public.budgets where id = _budget_id for update;
  if _b.id is null or not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.ver') then
    raise exception 'Orçamento não encontrado';
  end if;
  if not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.aprovar') then
    raise exception 'Sem permissão para aprovar orçamentos neste módulo';
  end if;
  if _b.status = 'aprovado' then
    if _b.approve_request_id = _request_id then
      return (select count(*)::integer from public.budget_installments where budget_id = _b.id);
    end if;
    raise exception 'Orçamento já aprovado';
  end if;
  if _b.status not in ('rascunho','enviado') then raise exception 'Situação atual não permite aprovação'; end if;
  select count(*) into _itens from public.budget_items where budget_id = _b.id;
  if _itens = 0 then raise exception 'Inclua ao menos um item antes de aprovar'; end if;
  if _installments is null or _installments < 1 or _installments > 24 then raise exception 'Quantidade de parcelas inválida'; end if;
  if _first_due is null then raise exception 'Informe a data da primeira parcela'; end if;

  update public.budgets
     set status = 'aprovado', approved_at = now(), approve_request_id = _request_id, updated_at = now()
   where id = _b.id returning * into _b;

  if _b.total_cents = 0 then
    perform public.budget_log(_b, 'aprovado_sem_cobranca', 'Total zero: nenhuma cobrança foi criada');
    return 0;
  end if;

  _base := _b.total_cents / _installments;
  _resto := _b.total_cents - (_base * _installments);
  for _i in 1.._installments loop
    _valor := _base + case when _i <= _resto then 1 else 0 end;
    _venc := (_first_due + make_interval(months => _i - 1))::date;
    insert into public.charges (clinic_id, module_id, patient_id, appointment_id, origin, amount_cents, description, due_date, created_by)
    values (_b.clinic_id, _b.module_id, _b.patient_id, null, 'orcamento', _valor,
            'Orçamento nº ' || _b.number || ' — parcela ' || _i || '/' || _installments, _venc, auth.uid())
    returning id into _charge;
    insert into public.budget_installments (clinic_id, module_id, budget_id, number, amount_cents, due_date, charge_id)
    values (_b.clinic_id, _b.module_id, _b.id, _i, _valor, _venc, _charge);
    perform public.log_charge_event(_charge, _b.clinic_id, 'cobranca_criada', _valor, 'Parcela de orçamento');
  end loop;

  perform public.budget_log(_b, 'aprovado', _installments || ' parcela(s)');
  return _installments;
end $$;
REVOKE ALL ON FUNCTION public.approve_budget(uuid, date, integer, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.approve_budget(uuid, date, integer, uuid) TO authenticated;

-- ========================= 7. contas a receber ==============================
CREATE OR REPLACE FUNCTION public.list_receivables(
  _clinic_id uuid, _module_ids uuid[] DEFAULT NULL, _from date DEFAULT NULL, _to date DEFAULT NULL,
  _situacao text DEFAULT NULL, _origem text DEFAULT NULL, _search text DEFAULT NULL,
  _limit integer DEFAULT 20, _offset integer DEFAULT 0)
 RETURNS TABLE(charge_id uuid, origin text, appointment_id uuid, patient_id uuid, patient_name text,
               module_id uuid, module_name text, reference text, budget_id uuid,
               due_date date, amount_cents integer, received_cents integer, status text, total_count bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  with escopo as (
    select cm.id from public.clinic_modules cm
     where cm.clinic_id = _clinic_id
       and (_module_ids is null or cm.id = any(_module_ids))
       and public.has_module_perm(_clinic_id, cm.id, 'financeiro.ver')
  ), base as (
    select c.*, public.charge_received_cents(c.id) as recebido,
           n.budget_id as bid, b.number as bnum, a.starts_at as ats
      from public.charges c
      left join public.budget_installments n on n.charge_id = c.id
      left join public.budgets b on b.id = n.budget_id
      left join public.appointments a on a.id = c.appointment_id
     where c.clinic_id = _clinic_id
       and c.module_id in (select id from escopo)
       and (_from is null or c.due_date >= _from)
       and (_to is null or c.due_date <= _to)
       and (_origem is null or _origem = 'todas' or c.origin = _origem)
       and (nullif(btrim(coalesce(_search,'')), '') is null
            or exists (select 1 from public.patients pa where pa.id = c.patient_id
                        and pa.name ilike '%' || btrim(_search) || '%'))
  ), filtrada as (
    select * from base b
     where _situacao is null or _situacao = 'todas'
        or (_situacao = 'cancelada' and b.status = 'cancelada')
        or (_situacao = 'sem_cobranca' and b.status = 'ativa' and b.amount_cents = 0)
        or (_situacao = 'pago' and b.status = 'ativa' and b.amount_cents > 0 and b.recebido >= b.amount_cents)
        or (_situacao = 'parcial' and b.status = 'ativa' and b.recebido > 0 and b.recebido < b.amount_cents)
        or (_situacao = 'aberto' and b.status = 'ativa' and b.amount_cents > 0 and b.recebido = 0)
  )
  select f.id, f.origin, f.appointment_id, f.patient_id, pa.name, f.module_id, m.name,
         case when f.origin = 'orcamento' then 'Orçamento nº ' || coalesce(f.bnum::text, '—')
              else coalesce(to_char(f.ats at time zone public.clinic_timezone(_clinic_id), 'DD/MM/YYYY HH24:MI'), 'Atendimento') end,
         f.bid, f.due_date, f.amount_cents, f.recebido, f.status,
         (select count(*) from filtrada)
    from filtrada f
    join public.clinic_modules m on m.id = f.module_id
    join public.patients pa on pa.id = f.patient_id
   order by f.due_date desc, f.created_at desc
   limit greatest(coalesce(_limit, 20), 1) offset greatest(coalesce(_offset, 0), 0);
$$;
REVOKE ALL ON FUNCTION public.list_receivables(uuid, uuid[], date, date, text, text, text, integer, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.list_receivables(uuid, uuid[], date, date, text, text, text, integer, integer) TO authenticated;

-- ================= 8. indicadores: a receber com orçamento ==================
CREATE OR REPLACE FUNCTION public.indicators_details(_clinic_id uuid, _kind text, _module_ids uuid[] DEFAULT NULL::uuid[], _from date DEFAULT NULL::date, _to date DEFAULT NULL::date, _professional_id uuid DEFAULT NULL::uuid, _limit integer DEFAULT 20, _offset integer DEFAULT 0)
 RETURNS TABLE(occurred text, titulo text, subtitulo text, modulo text, situacao text, amount_cents integer, total_cents integer, total_count bigint)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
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

  elsif _kind = 'recebimentos' then
    return query
    with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
    mov as (
      select p.paid_on d, coalesce(c.description, 'Recebimento de atendimento')::text desc_,
             (case when c.origin = 'orcamento' then 'Orçamento' else 'Atendimento' end)::text org,
             cm.name mo, 'entrada'::text k, p.amount_cents amt
        from public.charge_payments p
        join public.charges c on c.id = p.charge_id
        join public.clinic_modules cm on cm.id = c.module_id
       where p.clinic_id = _clinic_id and c.module_id in (select id from esc)
         and p.paid_on between _from and _to
         and (_professional_id is null or exists (select 1 from public.appointments a where a.id = c.appointment_id and a.professional_id = _professional_id))
      union all
      select r.refunded_on, 'Estorno de recebimento'::text,
             (case when c.origin = 'orcamento' then 'Orçamento' else 'Atendimento' end)::text,
             cm.name, 'saida'::text, -r.amount_cents
        from public.charge_refunds r
        join public.charges c on c.id = r.charge_id
        join public.clinic_modules cm on cm.id = c.module_id
       where r.clinic_id = _clinic_id and c.module_id in (select id from esc)
         and r.refunded_on between _from and _to
         and (_professional_id is null or exists (select 1 from public.appointments a where a.id = c.appointment_id and a.professional_id = _professional_id))
    )
    select to_char(m.d, 'YYYY-MM-DD'), m.desc_, m.org, m.mo, m.k, m.amt, null::integer, (select count(*) from mov)
      from mov m order by m.d desc limit _limit offset _offset;

  elsif _kind in ('saidas','resultado') then
    return query
    with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
    fluxo as (
      select e.effective_date d, e.description desc_, 'Manual'::text org, cm.name mo, e.kind k, e.amount_cents amt
        from public.finance_entries e join public.clinic_modules cm on cm.id = e.module_id
       where e.clinic_id = _clinic_id and e.module_id in (select id from esc) and e.status = 'realizado'
      union all
      select p.paid_on, coalesce(c.description, 'Recebimento de atendimento'),
             (case when c.origin = 'orcamento' then 'Orçamento' else 'Atendimento' end), cm.name, 'entrada', p.amount_cents
        from public.charge_payments p join public.charges c on c.id = p.charge_id
        join public.clinic_modules cm on cm.id = c.module_id
       where p.clinic_id = _clinic_id and c.module_id in (select id from esc)
      union all
      select r.refunded_on, 'Estorno de recebimento',
             (case when c.origin = 'orcamento' then 'Orçamento' else 'Atendimento' end), cm.name, 'saida', r.amount_cents
        from public.charge_refunds r join public.charges c on c.id = r.charge_id
        join public.clinic_modules cm on cm.id = c.module_id
       where r.clinic_id = _clinic_id and c.module_id in (select id from esc)
    ),
    base as (
      select * from fluxo f
       where f.d between _from and _to
         and (_kind <> 'saidas' or f.k = 'saida')
    )
    select to_char(b.d, 'YYYY-MM-DD'), b.desc_, b.org, b.mo, b.k, b.amt, null::integer, (select count(*) from base)
      from base b order by b.d desc limit _limit offset _offset;

  elsif _kind in ('a_receber','vencido') then
    return query
    with esc as (select public.indicators_scope(_clinic_id, _module_ids) as id),
    base as (
      select to_char(c.due_date, 'YYYY-MM-DD') o, pt.name pac,
             coalesce(to_char(a.starts_at at time zone tz, 'YYYY-MM-DD"T"HH24:MI'),
                      'Orçamento nº ' || coalesce(bu.number::text, '—')) at_,
             cm.name mo,
             c.amount_cents tot, c.amount_cents - public.charge_received_cents(c.id) saldo, c.due_date dd
        from public.charges c
        left join public.appointments a on a.id = c.appointment_id
        left join public.budget_installments bi on bi.charge_id = c.id
        left join public.budgets bu on bu.id = bi.budget_id
        join public.patients pt on pt.id = c.patient_id
        join public.clinic_modules cm on cm.id = c.module_id
       where c.clinic_id = _clinic_id and c.module_id in (select id from esc)
         and c.status = 'ativa' and c.amount_cents > 0
         and c.due_date between _from and _to
         and (_professional_id is null or a.professional_id = _professional_id)
         and c.amount_cents - public.charge_received_cents(c.id) > 0
         and (_kind <> 'vencido' or c.due_date < (now() at time zone tz)::date)
    )
    select b.o, b.pac, b.at_, b.mo, 'saldo'::text, b.saldo, b.tot, (select count(*) from base)
      from base b order by b.dd asc limit _limit offset _offset;
  else
    raise exception 'Detalhamento desconhecido';
  end if;
end $function$;