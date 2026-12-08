-- Agenda precisa dos profissionais do módulo para desenhar as colunas.
create or replace function public.can_see_professional(_clinic_id uuid, _professional_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_clinic_owner(_clinic_id)
      or exists (select 1 from public.clinic_members m
                  where m.clinic_id = _clinic_id and m.user_id = auth.uid()
                    and m.active and m.professional_id = _professional_id)
      or exists (select 1 from public.professional_modules pm
                  where pm.professional_id = _professional_id
                    and ( public.has_module_perm(_clinic_id, pm.module_id, 'profissionais.ver')
                          or public.has_module_perm(_clinic_id, pm.module_id, 'agenda.ver') ))
      or ( not exists (select 1 from public.professional_modules pm where pm.professional_id = _professional_id)
           and public.has_any_module_perm(_clinic_id, 'profissionais.criar') );
$$;

-- Consistência com can_see_appointment: sem vínculo profissional, o escopo é o módulo.
create or replace function public.can_see_patient_row(_clinic_id uuid, _module_id uuid, _patient_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _prof uuid;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'pacientes.ver') then
    return false;
  end if;

  _prof := public.member_professional_id(_clinic_id);

  if _prof is not null then
    return exists (select 1 from public.appointments a
                    where a.patient_id = _patient_id
                      and a.professional_id = _prof);
  end if;

  return true;
end;
$$;

revoke execute on function public.can_see_professional(uuid, uuid) from public, anon;
revoke execute on function public.can_see_patient_row(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_see_professional(uuid, uuid) to authenticated;
grant execute on function public.can_see_patient_row(uuid, uuid, uuid) to authenticated;