create or replace function public.guard_professional_deactivation_links()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.active and not new.active then
    update public.clinic_members
       set active = false,
           updated_at = now()
     where clinic_id = new.clinic_id
       and professional_id = new.id
       and role = 'professional';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_professional_deactivation_links() from public, anon, authenticated;

drop trigger if exists guard_professional_deactivation_links on public.professionals;
create trigger guard_professional_deactivation_links
before update of active on public.professionals
for each row execute function public.guard_professional_deactivation_links();