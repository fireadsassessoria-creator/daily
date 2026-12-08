-- ===== 1. Pacientes: responsável padrão =====
alter table public.patients add column if not exists payer_type text;
alter table public.patients add column if not exists preferred_plan_id uuid references public.budget_plans(id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'patients_payer_type_check') then
    alter table public.patients add constraint patients_payer_type_check
      check (payer_type is null or payer_type in ('particular','convenio'));
  end if;
end $$;

create or replace function public.guard_patient_change()
 returns trigger language plpgsql set search_path to 'public' as $function$
begin
  if new.clinic_id is distinct from old.clinic_id or new.module_id is distinct from old.module_id then
    raise exception 'Não é permitido mover o paciente para outra clínica ou módulo';
  end if;
  if new.active is distinct from old.active
     and not public.has_module_perm(old.clinic_id, old.module_id, 'pacientes.inativar') then
    raise exception 'Sem permissão para inativar ou reativar pacientes neste módulo';
  end if;
  if (new.name, new.phone, new.birth_date, new.email, new.notes, new.payer_type, new.preferred_plan_id)
      is distinct from (old.name, old.phone, old.birth_date, old.email, old.notes, old.payer_type, old.preferred_plan_id)
     and not public.has_module_perm(old.clinic_id, old.module_id, 'pacientes.editar') then
    raise exception 'Sem permissão para editar pacientes neste módulo';
  end if;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.updated_at := now();
  return new;
end $function$;

create or replace function public.save_patient(
  _patient_id uuid, _clinic_id uuid, _module_id uuid, _name text, _phone text,
  _birth_date date, _email text, _notes text, _active boolean,
  _payer text, _plan_id uuid, _request_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare _p public.patients%rowtype; _id uuid; _link uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _payer is null or _payer not in ('particular','convenio') then
    raise exception 'Escolha se o paciente é Particular ou Convênio';
  end if;
  if coalesce(btrim(_name),'') = '' then raise exception 'Informe o nome do paciente'; end if;

  if _patient_id is null then
    if _request_id is null then raise exception 'Requisição inválida'; end if;
    if not public.has_module_perm(_clinic_id, _module_id, 'pacientes.criar') then
      raise exception 'Sem permissão para cadastrar pacientes neste módulo';
    end if;
    if not public.clinic_is_operational(_clinic_id) then raise exception 'Clínica sem operação ativa'; end if;
    perform pg_advisory_xact_lock(hashtextextended(_request_id::text, 0));
    select id into _id from public.patients where module_id = _module_id and request_id = _request_id;
    if _id is not null then return _id; end if;
  else
    select * into _p from public.patients where id = _patient_id;
    if _p.id is null or not public.can_see_patient_row(_p.clinic_id, _p.module_id, _p.id) then
      raise exception 'Paciente não encontrado';
    end if;
    if not public.has_module_perm(_p.clinic_id, _p.module_id, 'pacientes.editar') then
      raise exception 'Sem permissão para editar pacientes neste módulo';
    end if;
    _clinic_id := _p.clinic_id; _module_id := _p.module_id;
  end if;

  if _payer = 'convenio' then
    if _plan_id is null or not exists (
      select 1 from public.budget_plans bp
       where bp.id = _plan_id and bp.clinic_id = _clinic_id and bp.module_id = _module_id and bp.active) then
      raise exception 'Selecione um convênio ativo deste módulo';
    end if;
  else
    _plan_id := null;
  end if;

  if _patient_id is null then
    insert into public.patients (clinic_id, module_id, name, phone, birth_date, email, notes, active,
                                 request_id, payer_type, preferred_plan_id)
    values (_clinic_id, _module_id, btrim(_name), nullif(btrim(coalesce(_phone,'')),''), _birth_date,
            nullif(btrim(coalesce(_email,'')),''), nullif(btrim(coalesce(_notes,'')),''), true,
            _request_id, _payer, _plan_id)
    returning id into _id;
  else
    update public.patients
       set name = btrim(_name), phone = nullif(btrim(coalesce(_phone,'')),''), birth_date = _birth_date,
           email = nullif(btrim(coalesce(_email,'')),''), notes = nullif(btrim(coalesce(_notes,'')),''),
           active = coalesce(_active, active), payer_type = _payer, preferred_plan_id = _plan_id
     where id = _patient_id;
    _id := _patient_id;
  end if;

  if _plan_id is not null then
    select id into _link from public.patient_plans where patient_id = _id and plan_id = _plan_id;
    if _link is null then
      insert into public.patient_plans (clinic_id, module_id, patient_id, plan_id, active, created_by)
      values (_clinic_id, _module_id, _id, _plan_id, true, auth.uid());
    else
      update public.patient_plans set active = true where id = _link and not active;
    end if;
  end if;
  return _id;
end $function$;
revoke all on function public.save_patient(uuid,uuid,uuid,text,text,date,text,text,boolean,text,uuid,uuid) from public, anon;
grant execute on function public.save_patient(uuid,uuid,uuid,text,text,date,text,text,boolean,text,uuid,uuid) to authenticated;

-- ===== 2. Trilha central de auditoria =====
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  module_id uuid,
  entity text not null,
  entity_id uuid not null,
  source_table text not null,
  action text not null,
  changes jsonb,
  actor uuid,
  actor_name text,
  actor_email text,
  created_at timestamptz not null default now()
);
grant all on public.audit_log to service_role;
alter table public.audit_log enable row level security;
create index if not exists audit_log_entity_idx on public.audit_log (entity, entity_id, created_at desc);
create index if not exists audit_log_clinic_idx on public.audit_log (clinic_id, created_at desc);

create or replace function public.forbid_audit_change()
 returns trigger language plpgsql set search_path to 'public' as $$
begin raise exception 'O histórico de ações não pode ser alterado'; end $$;
drop trigger if exists audit_log_immutable on public.audit_log;
create trigger audit_log_immutable before update or delete on public.audit_log
  for each row execute function public.forbid_audit_change();

create or replace function public.audit_row()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  _entity text := tg_argv[0];
  _col text := tg_argv[1];
  _r jsonb; _o jsonb; _k text; _action text;
  _changes jsonb := '{}'::jsonb;
  _ops text[] := array['status','starts_at','ends_at','professional_id','active','amount_cents','payer',
    'plan_id','due_date','payer_type','preferred_plan_id','allow_overlap','arrived_at','paid_on','method',
    'plan_billing_status','plan_expected_cents','valid_until','color','refunded_on'];
  _uid uuid := auth.uid(); _clinic uuid; _module uuid; _eid uuid;
begin
  _r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  _clinic := (_r->>'clinic_id')::uuid;
  _eid := (_r->>_col)::uuid;
  _module := nullif(_r->>'module_id','')::uuid;
  if _module is null and _r ? 'charge_id' then
    select c.module_id into _module from public.charges c where c.id = (_r->>'charge_id')::uuid;
  end if;

  if tg_op = 'UPDATE' then
    _o := to_jsonb(old);
    for _k in select jsonb_object_keys(_r) loop
      continue when _k in ('updated_at','request_id');
      if (_r->_k) is distinct from (_o->_k) then
        if _k = any(_ops) then
          _changes := _changes || jsonb_build_object(_k, jsonb_build_object('de', _o->_k, 'para', _r->_k));
        else
          _changes := _changes || jsonb_build_object(_k, true);
        end if;
      end if;
    end loop;
    if _changes = '{}'::jsonb then return new; end if;
  else
    for _k in select jsonb_object_keys(_r) loop
      if _k = any(_ops) and _k not in ('status') and (_r->_k) <> 'null'::jsonb then
        _changes := _changes || jsonb_build_object(_k, _r->_k);
      end if;
    end loop;
  end if;

  _action := case tg_op when 'INSERT' then 'criado' when 'DELETE' then 'excluido' else 'alterado' end;
  if tg_table_name = 'appointments' and tg_op = 'UPDATE' then
    _action := case
      when _r->>'status' = 'cancelado' and _o->>'status' <> 'cancelado' then 'cancelado'
      when _r->>'arrived_at' is not null and _o->>'arrived_at' is null then 'chegada'
      when _changes ?| array['starts_at','ends_at','professional_id'] then 'remarcado'
      when _changes ? 'notes' and (select count(*) from jsonb_object_keys(_changes)) = 1 then 'observacao'
      else 'alterado' end;
  elsif tg_table_name = 'charges' and tg_op = 'UPDATE' and _r->>'status' = 'cancelado'
        and _o->>'status' is distinct from 'cancelado' then
    _action := 'cancelado';
  elsif tg_table_name = 'charge_payments' then
    _action := case tg_op when 'INSERT' then 'recebimento' else 'recebimento_' || lower(tg_op) end;
  elsif tg_table_name = 'charge_refunds' then
    _action := case tg_op when 'INSERT' then 'estorno' else 'estorno_' || lower(tg_op) end;
  elsif tg_table_name = 'patient_plans' then
    _action := case tg_op when 'INSERT' then 'convenio_vinculado' when 'DELETE' then 'convenio_removido'
                          else 'convenio_alterado' end;
  end if;

  insert into public.audit_log (clinic_id, module_id, entity, entity_id, source_table, action, changes,
                                actor, actor_name, actor_email)
  values (_clinic, _module, _entity, _eid, tg_table_name, _action, nullif(_changes, '{}'::jsonb), _uid,
          case when _uid is not null then public.user_display_name(_uid) end,
          case when _uid is not null then (select u.email from auth.users u where u.id = _uid) end);
  return case when tg_op = 'DELETE' then old else new end;
end $function$;
revoke all on function public.audit_row() from public, anon, authenticated;

drop trigger if exists audit_patients on public.patients;
create trigger audit_patients after insert or update or delete on public.patients
  for each row execute function public.audit_row('patient', 'id');
drop trigger if exists audit_professionals on public.professionals;
create trigger audit_professionals after insert or update or delete on public.professionals
  for each row execute function public.audit_row('professional', 'id');
drop trigger if exists audit_appointments on public.appointments;
create trigger audit_appointments after insert or update or delete on public.appointments
  for each row execute function public.audit_row('appointment', 'id');
drop trigger if exists audit_charges on public.charges;
create trigger audit_charges after insert or update or delete on public.charges
  for each row execute function public.audit_row('charge', 'id');
drop trigger if exists audit_charge_payments on public.charge_payments;
create trigger audit_charge_payments after insert or update or delete on public.charge_payments
  for each row execute function public.audit_row('charge', 'charge_id');
drop trigger if exists audit_charge_refunds on public.charge_refunds;
create trigger audit_charge_refunds after insert or update or delete on public.charge_refunds
  for each row execute function public.audit_row('charge', 'charge_id');
drop trigger if exists audit_patient_plans on public.patient_plans;
create trigger audit_patient_plans after insert or update or delete on public.patient_plans
  for each row execute function public.audit_row('patient', 'patient_id');

create or replace function public.list_audit(_entity text, _entity_id uuid, _limit integer default 50)
returns table(action text, changes jsonb, actor_name text, created_at timestamptz)
language plpgsql stable security definer set search_path to 'public' as $function$
declare _ok boolean := false; _c uuid; _m uuid; _p uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _entity = 'patient' then
    select p.clinic_id, p.module_id into _c, _m from public.patients p where p.id = _entity_id;
    _ok := _c is not null and public.can_see_patient_row(_c, _m, _entity_id);
  elsif _entity = 'appointment' then
    select a.clinic_id, a.module_id, a.professional_id into _c, _m, _p from public.appointments a where a.id = _entity_id;
    _ok := _c is not null and public.can_see_appointment(_c, _m, _p);
  elsif _entity = 'charge' then
    select ch.clinic_id into _c from public.charges ch where ch.id = _entity_id;
    _ok := _c is not null and public.can_see_charge(_entity_id);
  elsif _entity = 'professional' then
    select pr.clinic_id into _c from public.professionals pr where pr.id = _entity_id;
    _ok := _c is not null and public.can_see_professional(_c, _entity_id);
  end if;
  if not coalesce(_ok, false) then return; end if;
  return query
    select l.action, l.changes, coalesce(l.actor_name, l.actor_email, 'Sistema'), l.created_at
      from public.audit_log l
     where l.entity = _entity and l.entity_id = _entity_id and l.clinic_id = _c
     order by l.created_at desc
     limit least(greatest(coalesce(_limit, 50), 1), 200);
end $function$;
revoke all on function public.list_audit(text, uuid, integer) from public, anon;
grant execute on function public.list_audit(text, uuid, integer) to authenticated;

-- ===== 3. Agenda: horários simultâneos explícitos =====
alter table public.appointments add column if not exists allow_overlap boolean not null default false;
alter table public.appointments drop constraint if exists appointments_no_overlap;
alter table public.appointments add constraint appointments_no_overlap
  exclude using gist (professional_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
  where (status <> 'cancelado' and not allow_overlap);

create or replace function public.validate_appointment()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare _mexeu boolean;
begin
  if tg_op = 'UPDATE' then
    if new.clinic_id is distinct from old.clinic_id
       or new.module_id is distinct from old.module_id
       or new.patient_id is distinct from old.patient_id then
      raise exception 'Não é permitido mover o agendamento para outra clínica, módulo ou paciente';
    end if;
    new.created_at := old.created_at;
    new.created_by := old.created_by;

    if new.status is distinct from old.status and new.status = 'cancelado' then
      if not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.cancelar') then
        raise exception 'Sem permissão para cancelar agendamentos neste módulo';
      end if;
    end if;
    if (new.cancelled_at is distinct from old.cancelled_at
        or new.cancelled_by is distinct from old.cancelled_by
        or new.cancel_reason is distinct from old.cancel_reason)
       and not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.cancelar') then
      raise exception 'Sem permissão para cancelar agendamentos neste módulo';
    end if;

    if new.arrived_at is distinct from old.arrived_at
       or (new.status is distinct from old.status and new.status = 'chegou') then
      if not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.chegada') then
        raise exception 'Sem permissão para registrar chegada neste módulo';
      end if;
    end if;

    if new.status is distinct from old.status
       and new.status not in ('agendado', 'chegou', 'cancelado') then
      raise exception 'Esta situação do agendamento ainda não está disponível';
    end if;

    if (new.starts_at is distinct from old.starts_at
        or new.ends_at is distinct from old.ends_at
        or new.professional_id is distinct from old.professional_id
        or new.allow_overlap is distinct from old.allow_overlap)
       and not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.editar') then
      raise exception 'Sem permissão para editar agendamentos neste módulo';
    end if;

    if new.notes is distinct from old.notes
       and not (public.has_module_perm(new.clinic_id, new.module_id, 'agenda.editar')
                or public.has_module_perm(new.clinic_id, new.module_id, 'agenda.criar')) then
      raise exception 'Sem permissão para alterar a observação deste agendamento';
    end if;
    _mexeu := new.starts_at is distinct from old.starts_at
           or new.ends_at is distinct from old.ends_at
           or new.professional_id is distinct from old.professional_id
           or new.allow_overlap is distinct from old.allow_overlap
           or (old.status = 'cancelado' and new.status <> 'cancelado');
  else
    new.created_by := coalesce(new.created_by, auth.uid());
    if coalesce(new.status, 'agendado') <> 'agendado' then
      raise exception 'Um novo agendamento só pode ser criado na situação agendado';
    end if;
    new.status := 'agendado';
    if new.arrived_at is not null or new.cancelled_at is not null
       or new.cancelled_by is not null or new.cancel_reason is not null then
      raise exception 'Um novo agendamento não pode nascer com chegada ou cancelamento';
    end if;
    _mexeu := true;
  end if;
  new.updated_at := now();

  if new.status = 'cancelado' then
    return new;
  end if;

  if not exists (
    select 1 from public.professional_modules pm
     where pm.professional_id = new.professional_id and pm.module_id = new.module_id
  ) then
    raise exception 'Profissional não atende neste módulo';
  end if;

  if not exists (select 1 from public.patients p where p.id = new.patient_id and p.active) then
    raise exception 'Paciente inativo: reative o cadastro antes de agendar';
  end if;

  if not public.fits_availability(new.clinic_id, new.module_id, new.professional_id, new.starts_at, new.ends_at) then
    raise exception 'Horário fora da disponibilidade do profissional neste módulo';
  end if;

  if public.hits_block(new.professional_id, new.starts_at, new.ends_at) then
    raise exception 'Profissional indisponível neste horário';
  end if;

  if _mexeu then
    -- serializa gravações do mesmo profissional para a checagem de conflito ser segura
    perform pg_advisory_xact_lock(hashtextextended('agenda:' || new.professional_id::text, 0));
    if not new.allow_overlap and exists (
      select 1 from public.appointments a
       where a.professional_id = new.professional_id
         and a.id <> new.id
         and a.status <> 'cancelado'
         and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
    ) then
      raise exception 'Profissional indisponível neste horário (appointments_no_overlap)';
    end if;
  end if;

  return new;
end
$function$;

-- ===== 4. Exclusão de agendamento criado por engano =====
create or replace function public.delete_appointment(_appointment_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare _a public.appointments%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.appointments where id = _appointment_id for update;
  if _a.id is null or not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not (public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.editar')
          and public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.cancelar')) then
    raise exception 'Sem permissão para excluir agendamentos neste módulo';
  end if;
  if exists (select 1 from public.charges c where c.appointment_id = _a.id) then
    raise exception 'Exclusão bloqueada: há cobrança ligada a este agendamento. Use Cancelar.';
  end if;
  if exists (select 1 from public.clinical_notes n where n.appointment_id = _a.id) then
    raise exception 'Exclusão bloqueada: há registro de prontuário neste agendamento. Use Cancelar.';
  end if;
  if exists (select 1 from public.appointments r where r.origin_appointment_id = _a.id) then
    raise exception 'Exclusão bloqueada: há retorno agendado a partir deste atendimento. Use Cancelar.';
  end if;
  delete from public.appointments where id = _a.id;
end $function$;
revoke all on function public.delete_appointment(uuid) from public, anon;
grant execute on function public.delete_appointment(uuid) to authenticated;