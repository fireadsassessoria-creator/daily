drop policy if exists charges_select on public.charges;
create policy charges_select on public.charges
for select to authenticated
using (public.can_see_charge(id));

revoke all on function public.effective_member_professional_id(uuid, uuid) from public, anon, authenticated;
revoke all on function public.can_access_individual_patient(uuid, uuid, uuid) from public, anon, authenticated;