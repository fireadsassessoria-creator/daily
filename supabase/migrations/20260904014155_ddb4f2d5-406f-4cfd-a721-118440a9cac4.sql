-- Nada é executável por visitante anônimo
do $$
declare r record;
begin
  for r in select p.oid::regprocedure::text as sig
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from anon, public', r.sig);
  end loop;
end $$;

-- Funções internas: nem o aplicativo pode chamar diretamente
revoke all on function public.log_access_audit(uuid, text, uuid, uuid, text, jsonb, jsonb) from authenticated;
revoke all on function public.member_snapshot(uuid) from authenticated;
revoke all on function public.assert_can_grant(uuid, text, uuid[], public.app_permission[]) from authenticated;
revoke all on function public.assert_professional_scope(uuid, text, uuid, uuid[]) from authenticated;
revoke all on function public.to_permissions(text[]) from authenticated;
revoke all on function public.grant_module_to_creator() from authenticated;
revoke all on function public.guard_module_update_perm() from authenticated;
revoke all on function public.guard_professional_update_perm() from authenticated;
revoke all on function public.guard_clinic_member_change() from authenticated;
revoke all on function public.set_updated_at() from authenticated;
revoke all on function public.forbid_clinic_change() from authenticated;
revoke all on function public.forbid_clinic_id_change() from authenticated;
revoke all on function public.forbid_link_change() from authenticated;
revoke all on function public.forbid_module_scope_change() from authenticated;
revoke all on function public.forbid_professional_scope_change() from authenticated;
revoke all on function public.forbid_specialty_scope_change() from authenticated;
revoke all on function public.check_professional_module_removal() from authenticated;
revoke all on function public.check_professional_specialty_scope() from authenticated;
revoke all on function public.clinic_member_id(uuid) from authenticated;
revoke all on function public.is_own_member(uuid) from authenticated;
revoke all on function public.specialty_module_id(uuid) from authenticated;

-- Funções usadas pelas políticas e pelo aplicativo continuam disponíveis para quem está logado
grant execute on function public.has_clinic_perm(uuid, public.app_permission) to authenticated;
grant execute on function public.has_module_perm(uuid, uuid, public.app_permission) to authenticated;
grant execute on function public.has_any_module_perm(uuid, public.app_permission) to authenticated;
grant execute on function public.can_view_module(uuid, uuid) to authenticated;
grant execute on function public.can_see_professional(uuid, uuid) to authenticated;
grant execute on function public.can_change_professional(uuid, uuid, public.app_permission) to authenticated;
grant execute on function public.can_manage_clinic(uuid) to authenticated;
grant execute on function public.is_clinic_member(uuid) to authenticated;
grant execute on function public.is_clinic_owner(uuid) to authenticated;
grant execute on function public.clinic_role_of(uuid) to authenticated;
grant execute on function public.permission_scope(public.app_permission) to authenticated;
grant execute on function public.role_max_permissions(text) to authenticated;
grant execute on function public.list_clinic_members(uuid) to authenticated;
grant execute on function public.list_clinic_access_audit(uuid, integer) to authenticated;
grant execute on function public.update_clinic_member(uuid, text, uuid, uuid[], text[]) to authenticated;
grant execute on function public.set_clinic_member_active(uuid, boolean) to authenticated;
grant execute on function public.remove_clinic_member(uuid) to authenticated;
grant execute on function public.create_clinic_invite(uuid, text, text, uuid, uuid[], text[]) to authenticated;
grant execute on function public.revoke_clinic_invite(uuid) to authenticated;
grant execute on function public.peek_clinic_invite(text) to authenticated;
grant execute on function public.accept_clinic_invite(text) to authenticated;
grant execute on function public.create_clinic_with_first_module(text, text, text) to authenticated;
grant execute on function public.save_professional(uuid, text, text, uuid[], uuid[], uuid, text, text, text, uuid) to authenticated;