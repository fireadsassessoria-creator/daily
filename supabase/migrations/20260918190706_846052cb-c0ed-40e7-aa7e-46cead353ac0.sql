create or replace function public.guard_professional_member_module()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare _m public.clinic_members%rowtype;
begin
  select * into _m from public.clinic_members where id = new.member_id;
  if _m.role = 'professional' and (
    _m.professional_id is null
    or not exists (
      select 1
        from public.professionals p
        join public.professional_modules pm
          on pm.professional_id = p.id
         and pm.clinic_id = p.clinic_id
       where p.id = _m.professional_id
         and p.clinic_id = _m.clinic_id
         and p.active
         and pm.module_id = new.module_id
    )
  ) then
    raise exception 'Vincule um profissional ativo que atenda neste módulo';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_professional_member_module() from public, anon, authenticated;

drop trigger if exists guard_professional_member_module on public.clinic_member_modules;
create trigger guard_professional_member_module
before insert or update on public.clinic_member_modules
for each row execute function public.guard_professional_member_module();