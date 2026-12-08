revoke all on function public.effective_member_professional_id(uuid, uuid) from public, anon;
grant execute on function public.effective_member_professional_id(uuid, uuid) to authenticated;
revoke all on function public.can_access_individual_patient(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_access_individual_patient(uuid, uuid, uuid) to authenticated;