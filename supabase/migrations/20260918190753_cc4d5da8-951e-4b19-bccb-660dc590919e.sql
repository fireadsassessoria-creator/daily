create or replace function public.can_change_professional(_clinic_id uuid, _professional_id uuid, _perm public.app_permission)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.clinic_role_of(_clinic_id) = 'professional' then
      exists (
        select 1 from public.professional_modules pm
         where pm.clinic_id = _clinic_id
           and pm.professional_id = _professional_id
           and public.effective_member_professional_id(_clinic_id, pm.module_id) = _professional_id
           and public.has_module_perm(_clinic_id, pm.module_id, _perm)
      )
    else
      exists (
        select 1 from public.professional_modules pm
         where pm.clinic_id = _clinic_id
           and pm.professional_id = _professional_id
           and public.has_module_perm(_clinic_id, pm.module_id, _perm)
      )
      or (
        not exists (select 1 from public.professional_modules pm where pm.professional_id = _professional_id)
        and public.has_any_module_perm(_clinic_id, _perm)
      )
  end;
$$;