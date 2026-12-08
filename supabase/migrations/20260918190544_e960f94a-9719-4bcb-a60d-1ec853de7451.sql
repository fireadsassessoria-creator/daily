create or replace function public.guard_professional_delete_links()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.clinic_members
     set active = false,
         updated_at = now()
   where clinic_id = old.clinic_id
     and professional_id = old.id
     and role = 'professional';
  return old;
end;
$$;

revoke all on function public.guard_professional_delete_links() from public, anon, authenticated;

drop trigger if exists guard_professional_delete_links on public.professionals;
create trigger guard_professional_delete_links
before delete on public.professionals
for each row execute function public.guard_professional_delete_links();