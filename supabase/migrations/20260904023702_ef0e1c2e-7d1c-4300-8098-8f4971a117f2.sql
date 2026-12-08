create or replace function public.can_see_patient_row(_clinic_id uuid, _module_id uuid, _patient_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _role text;
  _prof uuid;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'pacientes.ver') then
    return false;
  end if;

  _role := public.clinic_role_of(_clinic_id);
  _prof := public.member_professional_id(_clinic_id);

  if _role = 'professional' or _prof is not null then
    return _prof is not null
       and exists (select 1 from public.appointments a
                    where a.patient_id = _patient_id
                      and a.professional_id = _prof);
  end if;

  return true;
end;
$$;

revoke all on function public.can_see_patient_row(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_see_patient_row(uuid, uuid, uuid) to authenticated;

create or replace function public.can_see_patient(_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.patients p
     where p.id = _patient_id
       and public.can_see_patient_row(p.clinic_id, p.module_id, p.id)
  );
$$;

drop policy if exists patients_select on public.patients;
create policy patients_select on public.patients
  for select to authenticated
  using (public.can_see_patient_row(clinic_id, module_id, id));