create or replace function public.effective_member_professional_id(_clinic_id uuid, _module_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.professional_id
    from public.clinic_members m
    join public.professionals p
      on p.id = m.professional_id
     and p.clinic_id = m.clinic_id
     and p.active
    join public.professional_modules pm
      on pm.professional_id = p.id
     and pm.clinic_id = p.clinic_id
     and pm.module_id = _module_id
   where m.clinic_id = _clinic_id
     and m.user_id = auth.uid()
     and m.active
     and m.role = 'professional'
   limit 1;
$$;

revoke all on function public.effective_member_professional_id(uuid, uuid) from public, anon;
grant execute on function public.effective_member_professional_id(uuid, uuid) to authenticated;

create or replace function public.has_module_perm(_clinic_id uuid, _module_id uuid, _perm public.app_permission)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.clinic_is_operational(_clinic_id) and exists (
    select 1
      from public.clinic_members m
     where m.clinic_id = _clinic_id
       and m.user_id = auth.uid()
       and m.active
       and (
         m.role = 'owner'
         or (
           exists (
             select 1 from public.clinic_member_modules mm
              where mm.member_id = m.id
                and mm.module_id = _module_id
           )
           and exists (
             select 1 from public.clinic_member_permissions cp
              where cp.member_id = m.id
                and cp.permission = _perm
           )
           and (
             m.role <> 'professional'
             or _perm not in (
               'pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar',
               'agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada',
               'prontuario.ver','prontuario.evoluir','prontuario.modelos_gerenciar',
               'financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber',
               'financeiro.estornar','financeiro.cobranca_cancelar','financeiro.ver',
               'orcamentos.ver','orcamentos.gerenciar','orcamentos.aprovar','orcamentos.cancelar'
             )
             or public.effective_member_professional_id(_clinic_id, _module_id) is not null
           )
         )
       )
  );
$$;

create or replace function public.can_see_appointment(_clinic_id uuid, _module_id uuid, _professional_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_module_perm(_clinic_id, _module_id, 'agenda.ver')
     and (
       public.clinic_role_of(_clinic_id) <> 'professional'
       or public.effective_member_professional_id(_clinic_id, _module_id) = _professional_id
     );
$$;

create or replace function public.can_see_patient_row(_clinic_id uuid, _module_id uuid, _patient_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare _prof uuid;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'pacientes.ver') then
    return false;
  end if;
  if public.clinic_role_of(_clinic_id) <> 'professional' then
    return true;
  end if;
  _prof := public.effective_member_professional_id(_clinic_id, _module_id);
  return _prof is not null and exists (
    select 1
      from public.appointments a
     where a.clinic_id = _clinic_id
       and a.module_id = _module_id
       and a.patient_id = _patient_id
       and a.professional_id = _prof
  );
end;
$$;

create or replace function public.can_see_clinical_patient(_clinic_id uuid, _module_id uuid, _patient_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare _prof uuid;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'prontuario.ver') then
    return false;
  end if;
  if public.clinic_role_of(_clinic_id) <> 'professional' then
    return true;
  end if;
  _prof := public.effective_member_professional_id(_clinic_id, _module_id);
  return _prof is not null and exists (
    select 1
      from public.appointments a
     where a.clinic_id = _clinic_id
       and a.module_id = _module_id
       and a.patient_id = _patient_id
       and a.professional_id = _prof
  );
end;
$$;

create or replace function public.can_see_professional(_clinic_id uuid, _professional_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.clinic_role_of(_clinic_id) = 'professional' then
      exists (
        select 1
          from public.professional_modules pm
         where pm.clinic_id = _clinic_id
           and pm.professional_id = _professional_id
           and public.effective_member_professional_id(_clinic_id, pm.module_id) = _professional_id
      )
    else
      public.is_clinic_owner(_clinic_id)
      or exists (
        select 1 from public.professional_modules pm
         where pm.clinic_id = _clinic_id
           and pm.professional_id = _professional_id
           and (
             public.has_module_perm(_clinic_id, pm.module_id, 'profissionais.ver')
             or public.has_module_perm(_clinic_id, pm.module_id, 'agenda.ver')
           )
      )
      or (
        not exists (select 1 from public.professional_modules pm where pm.professional_id = _professional_id)
        and public.has_any_module_perm(_clinic_id, 'profissionais.criar')
      )
  end;
$$;

create or replace function public.can_access_individual_patient(_clinic_id uuid, _module_id uuid, _patient_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare _prof uuid;
begin
  if public.clinic_role_of(_clinic_id) <> 'professional' then
    return true;
  end if;
  _prof := public.effective_member_professional_id(_clinic_id, _module_id);
  return _prof is not null and exists (
    select 1
      from public.appointments a
     where a.clinic_id = _clinic_id
       and a.module_id = _module_id
       and a.patient_id = _patient_id
       and a.professional_id = _prof
  );
end;
$$;

revoke all on function public.can_access_individual_patient(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_access_individual_patient(uuid, uuid, uuid) to authenticated;

create or replace function public.can_see_charge(_charge_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.charges c
     where c.id = _charge_id
       and public.has_module_perm(c.clinic_id, c.module_id, 'financeiro.atendimento_ver')
       and public.can_access_individual_patient(c.clinic_id, c.module_id, c.patient_id)
  );
$$;

drop policy if exists charges_select on public.charges;
create policy charges_select on public.charges
for select to authenticated
using (
  public.has_module_perm(clinic_id, module_id, 'financeiro.atendimento_ver')
  and public.can_access_individual_patient(clinic_id, module_id, patient_id)
);

create or replace function public.guard_professional_individual_scope()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _clinic_id uuid;
  _module_id uuid;
  _patient_id uuid;
  _charge public.charges%rowtype;
begin
  if tg_table_name = 'charges' then
    _clinic_id := new.clinic_id;
    _module_id := new.module_id;
    _patient_id := new.patient_id;
  elsif tg_table_name = 'budgets' then
    _clinic_id := new.clinic_id;
    _module_id := new.module_id;
    _patient_id := new.patient_id;
  elsif tg_table_name in ('charge_payments', 'charge_refunds') then
    select * into _charge from public.charges where id = new.charge_id;
    if _charge.id is null then raise exception 'Cobrança não encontrada'; end if;
    _clinic_id := _charge.clinic_id;
    _module_id := _charge.module_id;
    _patient_id := _charge.patient_id;
  else
    raise exception 'Proteção aplicada a uma tabela incompatível';
  end if;

  if public.clinic_role_of(_clinic_id) = 'professional'
     and not public.can_access_individual_patient(_clinic_id, _module_id, _patient_id) then
    raise exception 'Registro não encontrado';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_professional_individual_scope() from public, anon, authenticated;

drop trigger if exists guard_professional_charge_scope on public.charges;
create trigger guard_professional_charge_scope
before insert or update on public.charges
for each row execute function public.guard_professional_individual_scope();

drop trigger if exists guard_professional_payment_scope on public.charge_payments;
create trigger guard_professional_payment_scope
before insert or update on public.charge_payments
for each row execute function public.guard_professional_individual_scope();

drop trigger if exists guard_professional_refund_scope on public.charge_refunds;
create trigger guard_professional_refund_scope
before insert or update on public.charge_refunds
for each row execute function public.guard_professional_individual_scope();

drop trigger if exists guard_professional_budget_scope on public.budgets;
create trigger guard_professional_budget_scope
before insert or update on public.budgets
for each row execute function public.guard_professional_individual_scope();

create or replace function public.budget_load(_budget_id uuid)
returns public.budgets
language plpgsql
stable
security definer
set search_path = public
as $$
declare _b public.budgets%rowtype;
begin
  select * into _b from public.budgets where id = _budget_id;
  if _b.id is null
     or not public.has_module_perm(_b.clinic_id, _b.module_id, 'orcamentos.ver')
     or not public.can_access_individual_patient(_b.clinic_id, _b.module_id, _b.patient_id) then
    raise exception 'Orçamento não encontrado';
  end if;
  return _b;
end;
$$;
