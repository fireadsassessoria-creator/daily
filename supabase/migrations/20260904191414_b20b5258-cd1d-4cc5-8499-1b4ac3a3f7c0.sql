-- Correção 4A: profissionais existentes recebem prontuario.ver/evoluir
-- 1) Membros profissionais ativos com pelo menos um módulo autorizado
insert into public.clinic_member_permissions (clinic_id, member_id, permission)
select m.clinic_id, m.id, p.perm::public.app_permission
from public.clinic_members m
cross join (values ('prontuario.ver'), ('prontuario.evoluir')) as p(perm)
where m.active
  and m.role = 'professional'
  and exists (
    select 1 from public.clinic_member_modules mm
    where mm.clinic_id = m.clinic_id and mm.member_id = m.id
  )
on conflict do nothing;

-- 2) Convites de profissional ainda pendentes (não aceitos, não revogados, não expirados)
insert into public.clinic_invite_permissions (clinic_id, invite_id, permission)
select i.clinic_id, i.id, p.perm::public.app_permission
from public.clinic_invites i
cross join (values ('prontuario.ver'), ('prontuario.evoluir')) as p(perm)
where i.role = 'professional'
  and i.accepted_at is null
  and i.revoked_at is null
  and i.expires_at > now()
on conflict do nothing;