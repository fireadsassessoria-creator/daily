create or replace function public.guard_professional_module_removal_for_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
      from public.clinic_members m
      join public.clinic_member_modules mm on mm.member_id = m.id
     where m.clinic_id = old.clinic_id
       and m.professional_id = old.professional_id
       and m.role = 'professional'
       and m.active
       and mm.module_id = old.module_id
  ) then
    raise exception 'Ajuste os acessos da conta vinculada antes de remover este módulo do profissional';
  end if;
  return old;
end;
$$;

revoke all on function public.guard_professional_module_removal_for_member() from public, anon, authenticated;

drop trigger if exists guard_professional_module_removal_for_member on public.professional_modules;
create trigger guard_professional_module_removal_for_member
before delete on public.professional_modules
for each row execute function public.guard_professional_module_removal_for_member();