-- Teste transacional de regressão para executar em uma base isolada.
-- Requer fixtures com estes IDs fornecidos por psql: clinic_id, module_id,
-- linked_user_id, unlinked_user_id, reception_user_id, admin_user_id,
-- linked_professional_id, other_professional_id, own_patient_id,
-- other_patient_id, other_module_id e other_clinic_id.
begin;

create temporary table access_results (
  profile text not null,
  check_name text not null,
  passed boolean not null
);

-- Cada bloco usa a identidade real da fixture e exerce as funções chamadas pelas RLS.
select set_config('request.jwt.claim.sub', :'unlinked_user_id', true);
insert into access_results values
  ('professional_unlinked', 'appointments_none', not exists (
    select 1 from public.appointments a where a.clinic_id = :'clinic_id'::uuid
      and public.can_see_appointment(a.clinic_id, a.module_id, a.professional_id))),
  ('professional_unlinked', 'patients_none', not exists (
    select 1 from public.patients p where p.clinic_id = :'clinic_id'::uuid
      and public.can_see_patient_row(p.clinic_id, p.module_id, p.id))),
  ('professional_unlinked', 'charges_none', not exists (
    select 1 from public.charges c where c.clinic_id = :'clinic_id'::uuid
      and public.can_see_charge(c.id))),
  ('professional_unlinked', 'budget_scope_denied', not public.can_access_individual_patient(
    :'clinic_id'::uuid, :'module_id'::uuid, :'own_patient_id'::uuid));

select set_config('request.jwt.claim.sub', :'linked_user_id', true);
insert into access_results values
  ('professional_linked', 'own_appointment_visible', exists (
    select 1 from public.appointments a where a.clinic_id = :'clinic_id'::uuid
      and a.module_id = :'module_id'::uuid and a.professional_id = :'linked_professional_id'::uuid
      and public.can_see_appointment(a.clinic_id, a.module_id, a.professional_id))),
  ('professional_linked', 'other_professional_hidden', not public.can_see_appointment(
    :'clinic_id'::uuid, :'module_id'::uuid, :'other_professional_id'::uuid)),
  ('professional_linked', 'own_patient_visible', public.can_see_patient_row(
    :'clinic_id'::uuid, :'module_id'::uuid, :'own_patient_id'::uuid)),
  ('professional_linked', 'other_patient_hidden', not public.can_see_patient_row(
    :'clinic_id'::uuid, :'module_id'::uuid, :'other_patient_id'::uuid)),
  ('professional_linked', 'other_module_hidden', not public.can_see_patient_row(
    :'clinic_id'::uuid, :'other_module_id'::uuid, :'own_patient_id'::uuid)),
  ('professional_linked', 'other_clinic_hidden', not public.can_see_patient_row(
    :'other_clinic_id'::uuid, :'module_id'::uuid, :'own_patient_id'::uuid));

select set_config('request.jwt.claim.sub', :'reception_user_id', true);
insert into access_results values
  ('reception', 'module_appointment_visible', exists (
    select 1 from public.appointments a where a.clinic_id = :'clinic_id'::uuid
      and a.module_id = :'module_id'::uuid
      and public.can_see_appointment(a.clinic_id, a.module_id, a.professional_id))),
  ('reception', 'other_clinic_hidden', not public.can_see_patient_row(
    :'other_clinic_id'::uuid, :'module_id'::uuid, :'own_patient_id'::uuid));

select set_config('request.jwt.claim.sub', :'admin_user_id', true);
insert into access_results values
  ('admin', 'module_patient_visible', public.can_see_patient_row(
    :'clinic_id'::uuid, :'module_id'::uuid, :'own_patient_id'::uuid)),
  ('admin', 'other_clinic_hidden', not public.can_see_patient_row(
    :'other_clinic_id'::uuid, :'module_id'::uuid, :'own_patient_id'::uuid));

do $$
begin
  if exists (select 1 from access_results where not passed) then
    raise exception 'Falha de regressão: %', (
      select string_agg(profile || '/' || check_name, ', ')
      from access_results where not passed
    );
  end if;
end $$;

rollback;
