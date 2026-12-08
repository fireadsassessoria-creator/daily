-- =============================================================
-- Etapa 2B.2 — acesso por módulo, permissões, auditoria e revogação
-- =============================================================

-- 1. Catálogo de permissões -----------------------------------
create type public.app_permission as enum (
  'clinica.editar',
  'modulos.criar',
  'equipe.gerenciar',
  'historico.ver',
  'modulo.ver',
  'modulos.editar',
  'modulos.inativar',
  'modulos.excluir',
  'especialidades.criar',
  'especialidades.editar',
  'especialidades.excluir',
  'profissionais.ver',
  'profissionais.criar',
  'profissionais.editar',
  'profissionais.inativar',
  'profissionais.excluir'
);

create or replace function public.permission_scope(_p public.app_permission)
returns text language sql immutable set search_path = public as $$
  select case when _p in ('clinica.editar','modulos.criar','equipe.gerenciar','historico.ver')
              then 'clinica' else 'modulo' end;
$$;

create or replace function public.role_max_permissions(_role text)
returns public.app_permission[] language sql immutable set search_path = public as $$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array['modulo.ver']::public.app_permission[]
    when 'professional' then array['modulo.ver']::public.app_permission[]
    when 'finance' then array['modulo.ver']::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$$;

-- 2. Chaves auxiliares ----------------------------------------
alter table public.clinic_members
  add constraint clinic_members_clinic_id_id_key unique (clinic_id, id);
alter table public.clinic_invites
  add constraint clinic_invites_clinic_id_id_key unique (clinic_id, id);

-- 3. Concessões explícitas ------------------------------------
create table public.clinic_member_modules (
  clinic_id uuid not null,
  member_id uuid not null,
  module_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (member_id, module_id),
  constraint cmm_member_fk foreign key (clinic_id, member_id)
    references public.clinic_members(clinic_id, id) on delete cascade,
  constraint cmm_module_fk foreign key (clinic_id, module_id)
    references public.clinic_modules(clinic_id, id) on delete cascade
);
grant select on public.clinic_member_modules to authenticated;
grant all on public.clinic_member_modules to service_role;
alter table public.clinic_member_modules enable row level security;

create table public.clinic_member_permissions (
  clinic_id uuid not null,
  member_id uuid not null,
  permission public.app_permission not null,
  created_at timestamptz not null default now(),
  primary key (member_id, permission),
  constraint cmp_member_fk foreign key (clinic_id, member_id)
    references public.clinic_members(clinic_id, id) on delete cascade
);
grant select on public.clinic_member_permissions to authenticated;
grant all on public.clinic_member_permissions to service_role;
alter table public.clinic_member_permissions enable row level security;

create table public.clinic_invite_modules (
  clinic_id uuid not null,
  invite_id uuid not null,
  module_id uuid not null,
  primary key (invite_id, module_id),
  constraint cim_invite_fk foreign key (clinic_id, invite_id)
    references public.clinic_invites(clinic_id, id) on delete cascade,
  constraint cim_module_fk foreign key (clinic_id, module_id)
    references public.clinic_modules(clinic_id, id) on delete cascade
);
grant select on public.clinic_invite_modules to authenticated;
grant all on public.clinic_invite_modules to service_role;
alter table public.clinic_invite_modules enable row level security;

create table public.clinic_invite_permissions (
  clinic_id uuid not null,
  invite_id uuid not null,
  permission public.app_permission not null,
  primary key (invite_id, permission),
  constraint cip_invite_fk foreign key (clinic_id, invite_id)
    references public.clinic_invites(clinic_id, id) on delete cascade
);
grant select on public.clinic_invite_permissions to authenticated;
grant all on public.clinic_invite_permissions to service_role;
alter table public.clinic_invite_permissions enable row level security;

-- 4. Auditoria (somente leitura para o cliente) ---------------
create table public.clinic_access_audit (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  actor_user_id uuid,
  actor_email text,
  action text not null,
  target_member_id uuid,
  target_user_email text,
  target_invite_id uuid,
  target_invite_email text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index clinic_access_audit_clinic_idx on public.clinic_access_audit(clinic_id, created_at desc);
grant select on public.clinic_access_audit to authenticated;
grant all on public.clinic_access_audit to service_role;
alter table public.clinic_access_audit enable row level security;

-- 5. Funções de autorização (security definer) ----------------
create or replace function public.clinic_member_id(_clinic_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select m.id from public.clinic_members m
   where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
   limit 1;
$$;

create or replace function public.has_clinic_perm(_clinic_id uuid, _perm public.app_permission)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_members m
     where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
       and ( m.role = 'owner'
             or exists (select 1 from public.clinic_member_permissions p
                         where p.member_id = m.id and p.permission = _perm) )
  );
$$;

create or replace function public.has_module_perm(_clinic_id uuid, _module_id uuid, _perm public.app_permission)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_members m
     where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
       and ( m.role = 'owner'
             or ( exists (select 1 from public.clinic_member_modules mm
                           where mm.member_id = m.id and mm.module_id = _module_id)
                  and exists (select 1 from public.clinic_member_permissions p
                               where p.member_id = m.id and p.permission = _perm) ) )
  );
$$;

create or replace function public.has_any_module_perm(_clinic_id uuid, _perm public.app_permission)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_members m
     where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
       and ( m.role = 'owner'
             or ( exists (select 1 from public.clinic_member_modules mm where mm.member_id = m.id)
                  and exists (select 1 from public.clinic_member_permissions p
                               where p.member_id = m.id and p.permission = _perm) ) )
  );
$$;

create or replace function public.can_view_module(_clinic_id uuid, _module_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_module_perm(_clinic_id, _module_id, 'modulo.ver');
$$;

create or replace function public.specialty_module_id(_specialty_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select s.module_id from public.specialties s where s.id = _specialty_id;
$$;

create or replace function public.can_see_professional(_clinic_id uuid, _professional_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_clinic_owner(_clinic_id)
      or exists (select 1 from public.clinic_members m
                  where m.clinic_id = _clinic_id and m.user_id = auth.uid()
                    and m.active and m.professional_id = _professional_id)
      or exists (select 1 from public.professional_modules pm
                  where pm.professional_id = _professional_id
                    and public.has_module_perm(_clinic_id, pm.module_id, 'profissionais.ver'))
      or ( not exists (select 1 from public.professional_modules pm where pm.professional_id = _professional_id)
           and public.has_any_module_perm(_clinic_id, 'profissionais.criar') );
$$;

-- autoridade sobre TODOS os vínculos do profissional (identidade compartilhada)
create or replace function public.can_change_professional(_clinic_id uuid, _professional_id uuid, _perm public.app_permission)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_clinic_owner(_clinic_id)
      or ( public.has_any_module_perm(_clinic_id, _perm)
           and not exists (
             select 1 from public.professional_modules pm
              where pm.professional_id = _professional_id
                and not public.has_module_perm(_clinic_id, pm.module_id, _perm) ) );
$$;

create or replace function public.is_own_member(_member_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clinic_members m
                  where m.id = _member_id and m.user_id = auth.uid());
$$;

-- can_manage_clinic passa a significar "pode gerenciar equipe"
create or replace function public.can_manage_clinic(_clinic_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_clinic_perm(_clinic_id, 'equipe.gerenciar');
$$;

-- 6. Políticas: substituição das antigas -----------------------
drop policy if exists "clinics_update_manager" on public.clinics;
create policy "clinics_update_perm" on public.clinics for update to authenticated
  using (public.has_clinic_perm(id, 'clinica.editar'))
  with check (public.has_clinic_perm(id, 'clinica.editar'));

drop policy if exists "clinic_modules_manage" on public.clinic_modules;
drop policy if exists "clinic_modules_select_member" on public.clinic_modules;
create policy "clinic_modules_select_perm" on public.clinic_modules for select to authenticated
  using (public.can_view_module(clinic_id, id));
create policy "clinic_modules_insert_perm" on public.clinic_modules for insert to authenticated
  with check (public.has_clinic_perm(clinic_id, 'modulos.criar'));
create policy "clinic_modules_update_perm" on public.clinic_modules for update to authenticated
  using (public.has_module_perm(clinic_id, id, 'modulos.editar')
         or public.has_module_perm(clinic_id, id, 'modulos.inativar'))
  with check (public.has_module_perm(clinic_id, id, 'modulos.editar')
         or public.has_module_perm(clinic_id, id, 'modulos.inativar'));
create policy "clinic_modules_delete_perm" on public.clinic_modules for delete to authenticated
  using (public.has_module_perm(clinic_id, id, 'modulos.excluir'));

drop policy if exists "specialties_manage" on public.specialties;
drop policy if exists "specialties_select_member" on public.specialties;
create policy "specialties_select_perm" on public.specialties for select to authenticated
  using (public.can_view_module(clinic_id, module_id));
create policy "specialties_insert_perm" on public.specialties for insert to authenticated
  with check (public.has_module_perm(clinic_id, module_id, 'especialidades.criar'));
create policy "specialties_update_perm" on public.specialties for update to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'especialidades.editar'))
  with check (public.has_module_perm(clinic_id, module_id, 'especialidades.editar'));
create policy "specialties_delete_perm" on public.specialties for delete to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'especialidades.excluir'));

drop policy if exists "professionals_manage" on public.professionals;
drop policy if exists "professionals_select_member" on public.professionals;
create policy "professionals_select_perm" on public.professionals for select to authenticated
  using (public.can_see_professional(clinic_id, id));
create policy "professionals_insert_perm" on public.professionals for insert to authenticated
  with check (public.has_any_module_perm(clinic_id, 'profissionais.criar'));
create policy "professionals_update_perm" on public.professionals for update to authenticated
  using (public.can_change_professional(clinic_id, id, 'profissionais.editar')
         or public.can_change_professional(clinic_id, id, 'profissionais.inativar'))
  with check (public.can_change_professional(clinic_id, id, 'profissionais.editar')
         or public.can_change_professional(clinic_id, id, 'profissionais.inativar'));
create policy "professionals_delete_perm" on public.professionals for delete to authenticated
  using (public.can_change_professional(clinic_id, id, 'profissionais.excluir'));

drop policy if exists "professional_modules_manage" on public.professional_modules;
drop policy if exists "professional_modules_select_member" on public.professional_modules;
create policy "professional_modules_select_perm" on public.professional_modules for select to authenticated
  using (public.can_view_module(clinic_id, module_id));
create policy "professional_modules_insert_perm" on public.professional_modules for insert to authenticated
  with check (public.has_module_perm(clinic_id, module_id, 'profissionais.criar')
              or public.has_module_perm(clinic_id, module_id, 'profissionais.editar'));
create policy "professional_modules_delete_perm" on public.professional_modules for delete to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'profissionais.editar'));

drop policy if exists "professional_specialties_manage" on public.professional_specialties;
drop policy if exists "professional_specialties_select_member" on public.professional_specialties;
create policy "professional_specialties_select_perm" on public.professional_specialties for select to authenticated
  using (public.can_view_module(clinic_id, public.specialty_module_id(specialty_id)));
create policy "professional_specialties_insert_perm" on public.professional_specialties for insert to authenticated
  with check (public.has_module_perm(clinic_id, public.specialty_module_id(specialty_id), 'profissionais.editar')
              or public.has_module_perm(clinic_id, public.specialty_module_id(specialty_id), 'profissionais.criar'));
create policy "professional_specialties_delete_perm" on public.professional_specialties for delete to authenticated
  using (public.has_module_perm(clinic_id, public.specialty_module_id(specialty_id), 'profissionais.editar'));

drop policy if exists "clinic_members_select_scope" on public.clinic_members;
create policy "clinic_members_select_scope" on public.clinic_members for select to authenticated
  using (user_id = auth.uid() or public.has_clinic_perm(clinic_id, 'equipe.gerenciar'));

drop policy if exists "clinic_invites_manage_select" on public.clinic_invites;
create policy "clinic_invites_select_perm" on public.clinic_invites for select to authenticated
  using (public.has_clinic_perm(clinic_id, 'equipe.gerenciar'));

create policy "cmm_select" on public.clinic_member_modules for select to authenticated
  using (public.is_own_member(member_id) or public.has_clinic_perm(clinic_id, 'equipe.gerenciar'));
create policy "cmp_select" on public.clinic_member_permissions for select to authenticated
  using (public.is_own_member(member_id) or public.has_clinic_perm(clinic_id, 'equipe.gerenciar'));
create policy "cim_select" on public.clinic_invite_modules for select to authenticated
  using (public.has_clinic_perm(clinic_id, 'equipe.gerenciar'));
create policy "cip_select" on public.clinic_invite_permissions for select to authenticated
  using (public.has_clinic_perm(clinic_id, 'equipe.gerenciar'));
create policy "audit_select" on public.clinic_access_audit for select to authenticated
  using (public.has_clinic_perm(clinic_id, 'historico.ver'));

-- 7. Distinção editar x inativar (por gatilho) ----------------
create or replace function public.guard_module_update_perm()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.active is distinct from old.active
     and not public.has_module_perm(new.clinic_id, new.id, 'modulos.inativar') then
    raise exception 'Sem permissão para inativar ou reativar este módulo';
  end if;
  if (new.name is distinct from old.name or new.color is distinct from old.color)
     and not public.has_module_perm(new.clinic_id, new.id, 'modulos.editar') then
    raise exception 'Sem permissão para editar este módulo';
  end if;
  return new;
end;
$$;
create trigger clinic_modules_perm_guard before update on public.clinic_modules
  for each row execute function public.guard_module_update_perm();

create or replace function public.guard_professional_update_perm()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.active is distinct from old.active
     and not public.can_change_professional(new.clinic_id, new.id, 'profissionais.inativar') then
    raise exception 'Sem permissão para inativar ou reativar este profissional';
  end if;
  if ( new.name is distinct from old.name
       or new.color is distinct from old.color
       or new.council_type is distinct from old.council_type
       or new.council_uf is distinct from old.council_uf
       or new.council_number is distinct from old.council_number )
     and not public.can_change_professional(new.clinic_id, new.id, 'profissionais.editar') then
    raise exception 'Sem permissão para editar este profissional';
  end if;
  return new;
end;
$$;
create trigger professionals_perm_guard before update on public.professionals
  for each row execute function public.guard_professional_update_perm();

-- quem cria um módulo passa a ter acesso a ele (ninguém mais ganha automaticamente)
create or replace function public.grant_module_to_creator()
returns trigger language plpgsql security definer set search_path = public as $$
declare _member uuid;
begin
  if auth.uid() is null then return new; end if;
  _member := public.clinic_member_id(new.clinic_id);
  if _member is not null then
    insert into public.clinic_member_modules(clinic_id, member_id, module_id)
    values (new.clinic_id, _member, new.id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger clinic_modules_grant_creator after insert on public.clinic_modules
  for each row execute function public.grant_module_to_creator();

-- 8. Auditoria e snapshots ------------------------------------
create or replace function public.member_snapshot(_member_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'funcao', m.role,
    'ativo', m.active,
    'profissional_id', m.professional_id,
    'modulos', coalesce((select jsonb_agg(cm.name order by cm.name)
                           from public.clinic_member_modules mm
                           join public.clinic_modules cm on cm.id = mm.module_id
                          where mm.member_id = m.id), '[]'::jsonb),
    'permissoes', coalesce((select jsonb_agg(p.permission::text order by p.permission::text)
                              from public.clinic_member_permissions p
                             where p.member_id = m.id), '[]'::jsonb))
  from public.clinic_members m where m.id = _member_id;
$$;

create or replace function public.log_access_audit(
  _clinic_id uuid, _action text, _member_id uuid, _invite_id uuid,
  _email text, _before jsonb, _after jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare _mail text;
begin
  select lower(u.email) into _mail from auth.users u where u.id = auth.uid();
  insert into public.clinic_access_audit(
    clinic_id, actor_user_id, actor_email, action,
    target_member_id, target_user_email, target_invite_id, target_invite_email, before, after)
  values (_clinic_id, auth.uid(), _mail, _action,
          _member_id, case when _member_id is not null then _email end,
          _invite_id, case when _invite_id is not null then _email end,
          _before, _after);
end;
$$;

create or replace function public.list_clinic_access_audit(_clinic_id uuid, _limit integer default 100)
returns table(id uuid, created_at timestamptz, actor_email text, action text,
              target_email text, before jsonb, after jsonb)
language sql stable security definer set search_path = public as $$
  select a.id, a.created_at, a.actor_email, a.action,
         coalesce(a.target_user_email, a.target_invite_email), a.before, a.after
    from public.clinic_access_audit a
   where a.clinic_id = _clinic_id
     and public.has_clinic_perm(_clinic_id, 'historico.ver')
   order by a.created_at desc
   limit greatest(1, least(coalesce(_limit, 100), 300));
$$;

-- 9. Validação centralizada das concessões --------------------
create or replace function public.assert_can_grant(
  _clinic_id uuid, _role text, _module_ids uuid[], _permissions public.app_permission[])
returns void language plpgsql stable security definer set search_path = public as $$
declare
  _p public.app_permission;
  _m uuid;
  _owner boolean := public.is_clinic_owner(_clinic_id);
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_clinic_perm(_clinic_id, 'equipe.gerenciar') then
    raise exception 'Sem permissão para gerenciar a equipe desta clínica';
  end if;
  if _role not in ('admin','reception','professional','finance') then
    raise exception 'Função inválida';
  end if;

  foreach _m in array coalesce(_module_ids, '{}'::uuid[]) loop
    if not exists (select 1 from public.clinic_modules cm where cm.id = _m and cm.clinic_id = _clinic_id) then
      raise exception 'Módulo fora desta clínica';
    end if;
    if not _owner and not public.can_view_module(_clinic_id, _m) then
      raise exception 'Você não pode conceder um módulo ao qual não tem acesso';
    end if;
  end loop;

  foreach _p in array coalesce(_permissions, '{}'::public.app_permission[]) loop
    if not (_p = any (public.role_max_permissions(_role))) then
      raise exception 'Permissão acima do limite da função escolhida';
    end if;
    if not _owner then
      if public.permission_scope(_p) = 'clinica' then
        if not public.has_clinic_perm(_clinic_id, _p) then
          raise exception 'Você não pode delegar um direito que não possui';
        end if;
      else
        foreach _m in array coalesce(_module_ids, '{}'::uuid[]) loop
          if not public.has_module_perm(_clinic_id, _m, _p) then
            raise exception 'Você não pode delegar um direito que não possui neste módulo';
          end if;
        end loop;
      end if;
    end if;
  end loop;
end;
$$;

create or replace function public.to_permissions(_names text[])
returns public.app_permission[] language plpgsql immutable set search_path = public as $$
declare _out public.app_permission[] := '{}'; _n text;
begin
  foreach _n in array coalesce(_names, '{}'::text[]) loop
    begin
      _out := _out || _n::public.app_permission;
    exception when others then
      raise exception 'Permissão desconhecida: %', _n;
    end;
  end loop;
  return _out;
end;
$$;

create or replace function public.assert_professional_scope(
  _clinic_id uuid, _role text, _professional_id uuid, _module_ids uuid[])
returns void language plpgsql stable set search_path = public as $$
begin
  if _professional_id is null then return; end if;
  if _role <> 'professional' then
    raise exception 'Profissional vinculado só se aplica à função Profissional';
  end if;
  if not exists (select 1 from public.professionals p
                  where p.id = _professional_id and p.clinic_id = _clinic_id) then
    raise exception 'Profissional inválido para esta clínica';
  end if;
  if exists (select 1 from public.professional_modules pm
              where pm.professional_id = _professional_id
                and not (pm.module_id = any (coalesce(_module_ids, '{}'::uuid[])))) then
    raise exception 'Os módulos autorizados precisam cobrir os módulos do profissional vinculado';
  end if;
end;
$$;

-- 10. RPCs de equipe ------------------------------------------
drop function if exists public.list_clinic_members(uuid);
create or replace function public.list_clinic_members(_clinic_id uuid)
returns table(id uuid, user_id uuid, email text, role text, professional_id uuid,
              active boolean, created_at timestamptz, is_self boolean,
              module_ids uuid[], permissions text[])
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, lower(u.email), m.role, m.professional_id, m.active, m.created_at,
         (m.user_id = auth.uid()),
         coalesce((select array_agg(mm.module_id) from public.clinic_member_modules mm where mm.member_id = m.id), '{}'::uuid[]),
         coalesce((select array_agg(p.permission::text) from public.clinic_member_permissions p where p.member_id = m.id), '{}'::text[])
    from public.clinic_members m
    join auth.users u on u.id = m.user_id
   where m.clinic_id = _clinic_id
     and public.has_clinic_perm(_clinic_id, 'equipe.gerenciar')
   order by (m.role = 'owner') desc, m.created_at;
$$;

drop function if exists public.update_clinic_member(uuid, text, uuid);
create or replace function public.update_clinic_member(
  _member_id uuid, _role text, _professional_id uuid default null,
  _module_ids uuid[] default '{}', _permissions text[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _m public.clinic_members%rowtype;
  _perms public.app_permission[];
  _before jsonb; _mail text;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select * into _m from public.clinic_members where id = _member_id;
  if _m.id is null then raise exception 'Membro não encontrado'; end if;
  if _m.role = 'owner' then raise exception 'O proprietário da clínica não pode ser alterado'; end if;
  if _m.user_id = _uid then raise exception 'Você não pode alterar os seus próprios acessos'; end if;

  _perms := public.to_permissions(_permissions);
  perform public.assert_can_grant(_m.clinic_id, _role, _module_ids, _perms);
  perform public.assert_professional_scope(_m.clinic_id, _role, _professional_id, _module_ids);

  _before := public.member_snapshot(_member_id);

  update public.clinic_members
     set role = _role,
         professional_id = case when _role = 'professional' then _professional_id else null end
   where id = _member_id;

  delete from public.clinic_member_modules where member_id = _member_id;
  insert into public.clinic_member_modules(clinic_id, member_id, module_id)
  select _m.clinic_id, _member_id, x from unnest(coalesce(_module_ids, '{}'::uuid[])) x
  on conflict do nothing;

  delete from public.clinic_member_permissions where member_id = _member_id;
  insert into public.clinic_member_permissions(clinic_id, member_id, permission)
  select _m.clinic_id, _member_id, x from unnest(_perms) x
  on conflict do nothing;

  select lower(u.email) into _mail from auth.users u where u.id = _m.user_id;
  perform public.log_access_audit(_m.clinic_id, 'membro.atualizado', _member_id, null, _mail,
                                  _before, public.member_snapshot(_member_id));
end;
$$;

create or replace function public.set_clinic_member_active(_member_id uuid, _active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _m public.clinic_members%rowtype;
  _before jsonb; _mail text;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select * into _m from public.clinic_members where id = _member_id;
  if _m.id is null then raise exception 'Membro não encontrado'; end if;
  if not public.has_clinic_perm(_m.clinic_id, 'equipe.gerenciar') then
    raise exception 'Sem permissão para gerenciar a equipe desta clínica';
  end if;
  if _m.role = 'owner' then raise exception 'O proprietário da clínica não pode ser alterado'; end if;
  if _m.user_id = _uid then raise exception 'Você não pode alterar o seu próprio acesso'; end if;

  _before := public.member_snapshot(_member_id);
  update public.clinic_members set active = _active where id = _member_id;
  select lower(u.email) into _mail from auth.users u where u.id = _m.user_id;
  perform public.log_access_audit(_m.clinic_id,
    case when _active then 'membro.reativado' else 'membro.desativado' end,
    _member_id, null, _mail, _before, public.member_snapshot(_member_id));
end;
$$;

create or replace function public.remove_clinic_member(_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _m public.clinic_members%rowtype;
  _before jsonb; _mail text;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select * into _m from public.clinic_members where id = _member_id;
  if _m.id is null then raise exception 'Membro não encontrado'; end if;
  if not public.has_clinic_perm(_m.clinic_id, 'equipe.gerenciar') then
    raise exception 'Sem permissão para gerenciar a equipe desta clínica';
  end if;
  if _m.role = 'owner' then raise exception 'O proprietário da clínica não pode ser removido'; end if;
  if _m.user_id = _uid then raise exception 'Você não pode remover o seu próprio acesso'; end if;

  _before := public.member_snapshot(_member_id);
  select lower(u.email) into _mail from auth.users u where u.id = _m.user_id;
  delete from public.clinic_members where id = _member_id;
  perform public.log_access_audit(_m.clinic_id, 'membro.removido', _member_id, null, _mail, _before, null);
end;
$$;

-- 11. Convites com escopo -------------------------------------
drop function if exists public.create_clinic_invite(uuid, text, text, uuid);
create or replace function public.create_clinic_invite(
  _clinic_id uuid, _email text, _role text, _professional_id uuid default null,
  _module_ids uuid[] default '{}', _permissions text[] default '{}')
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  _uid uuid := auth.uid();
  _mail text := lower(btrim(coalesce(_email,'')));
  _perms public.app_permission[];
  _token text; _id uuid;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  if _mail !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'Informe um e-mail válido';
  end if;

  _perms := public.to_permissions(_permissions);
  perform public.assert_can_grant(_clinic_id, _role, _module_ids, _perms);
  perform public.assert_professional_scope(_clinic_id, _role, _professional_id, _module_ids);

  if exists (select 1 from public.clinic_members m join auth.users u on u.id = m.user_id
              where m.clinic_id = _clinic_id and lower(u.email) = _mail and m.active) then
    raise exception 'Esta pessoa já faz parte da equipe desta clínica';
  end if;

  update public.clinic_invites
     set revoked_at = now(), revoked_by = _uid
   where clinic_id = _clinic_id and email = _mail
     and accepted_at is null and revoked_at is null;

  _token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.clinic_invites(clinic_id, email, role, professional_id, token_hash, invited_by, expires_at)
  values (_clinic_id, _mail, _role, _professional_id,
          encode(extensions.digest(_token, 'sha256'), 'hex'), _uid, now() + interval '7 days')
  returning id into _id;

  insert into public.clinic_invite_modules(clinic_id, invite_id, module_id)
  select _clinic_id, _id, x from unnest(coalesce(_module_ids, '{}'::uuid[])) x on conflict do nothing;
  insert into public.clinic_invite_permissions(clinic_id, invite_id, permission)
  select _clinic_id, _id, x from unnest(_perms) x on conflict do nothing;

  perform public.log_access_audit(_clinic_id, 'convite.criado', null, _id, _mail, null,
    jsonb_build_object('funcao', _role,
      'modulos', coalesce((select jsonb_agg(cm.name order by cm.name) from public.clinic_invite_modules im
                             join public.clinic_modules cm on cm.id = im.module_id where im.invite_id = _id), '[]'::jsonb),
      'permissoes', coalesce((select jsonb_agg(p.permission::text order by p.permission::text)
                                from public.clinic_invite_permissions p where p.invite_id = _id), '[]'::jsonb)));

  return jsonb_build_object('id', _id, 'token', _token, 'email', _mail);
end;
$$;

create or replace function public.revoke_clinic_invite(_invite_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _inv public.clinic_invites%rowtype;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select * into _inv from public.clinic_invites where id = _invite_id;
  if _inv.id is null then raise exception 'Convite não encontrado'; end if;
  if not public.has_clinic_perm(_inv.clinic_id, 'equipe.gerenciar') then
    raise exception 'Sem permissão para gerenciar a equipe desta clínica';
  end if;
  update public.clinic_invites set revoked_at = now(), revoked_by = _uid
   where id = _invite_id and accepted_at is null and revoked_at is null;
  perform public.log_access_audit(_inv.clinic_id, 'convite.revogado', null, _invite_id, _inv.email, null, null);
end;
$$;

create or replace function public.peek_clinic_invite(_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  _uid uuid := auth.uid(); _mail text; _inv public.clinic_invites%rowtype; _clinic_name text;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select lower(u.email) into _mail from auth.users u where u.id = _uid;
  select * into _inv from public.clinic_invites
   where token_hash = encode(extensions.digest(coalesce(_token,''), 'sha256'), 'hex');
  if _inv.id is null then return jsonb_build_object('status','invalido'); end if;
  select c.name into _clinic_name from public.clinics c where c.id = _inv.clinic_id;

  return jsonb_build_object(
    'status', case
        when _inv.revoked_at is not null then 'revogado'
        when _inv.accepted_at is not null then 'aceito'
        when _inv.expires_at <= now() then 'expirado'
        when _mail is distinct from _inv.email then 'email-diferente'
        else 'valido' end,
    'clinic_name', _clinic_name,
    'role', _inv.role,
    'email', _inv.email,
    'expires_at', _inv.expires_at,
    'modules', coalesce((select jsonb_agg(cm.name order by cm.name) from public.clinic_invite_modules im
                           join public.clinic_modules cm on cm.id = im.module_id where im.invite_id = _inv.id), '[]'::jsonb),
    'permissions', coalesce((select jsonb_agg(p.permission::text order by p.permission::text)
                               from public.clinic_invite_permissions p where p.invite_id = _inv.id), '[]'::jsonb));
end;
$$;

-- aceite atômico revalidando a autoridade ATUAL de quem convidou
create or replace function public.accept_clinic_invite(_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  _uid uuid := auth.uid(); _mail text; _inv public.clinic_invites%rowtype;
  _clinic_name text; _member uuid; _inviter_owner boolean;
  _mods uuid[]; _perms public.app_permission[]; _p public.app_permission; _m uuid;
  _keep_mods uuid[] := '{}'; _keep_perms public.app_permission[] := '{}';
  _inviter_active boolean;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select lower(u.email) into _mail from auth.users u where u.id = _uid;

  select * into _inv from public.clinic_invites
   where token_hash = encode(extensions.digest(coalesce(_token,''), 'sha256'), 'hex')
   for update;

  if _inv.id is null then return jsonb_build_object('status','invalido'); end if;
  if _inv.revoked_at is not null then return jsonb_build_object('status','revogado'); end if;
  if _inv.accepted_at is not null then return jsonb_build_object('status','aceito'); end if;
  if _inv.expires_at <= now() then return jsonb_build_object('status','expirado'); end if;
  if _mail is distinct from _inv.email then return jsonb_build_object('status','email-diferente'); end if;

  -- quem convidou precisa continuar ativo e com autoridade de equipe
  select (m.role = 'owner'), m.active into _inviter_owner, _inviter_active
    from public.clinic_members m
   where m.clinic_id = _inv.clinic_id and m.user_id = _inv.invited_by
   limit 1;
  if _inviter_active is not true then
    return jsonb_build_object('status','sem-autoridade');
  end if;
  if not _inviter_owner and not exists (
      select 1 from public.clinic_members m
        join public.clinic_member_permissions p on p.member_id = m.id
       where m.clinic_id = _inv.clinic_id and m.user_id = _inv.invited_by and m.active
         and p.permission = 'equipe.gerenciar') then
    return jsonb_build_object('status','sem-autoridade');
  end if;

  select coalesce(array_agg(im.module_id), '{}') into _mods
    from public.clinic_invite_modules im where im.invite_id = _inv.id;
  select coalesce(array_agg(ip.permission), '{}') into _perms
    from public.clinic_invite_permissions ip where ip.invite_id = _inv.id;

  -- concede no máximo o que quem convidou ainda pode conceder hoje
  foreach _m in array _mods loop
    if _inviter_owner or exists (
        select 1 from public.clinic_members m
          join public.clinic_member_modules mm on mm.member_id = m.id
          join public.clinic_member_permissions p on p.member_id = m.id
         where m.clinic_id = _inv.clinic_id and m.user_id = _inv.invited_by and m.active
           and mm.module_id = _m and p.permission = 'modulo.ver') then
      _keep_mods := _keep_mods || _m;
    end if;
  end loop;

  foreach _p in array _perms loop
    if not (_p = any (public.role_max_permissions(_inv.role))) then continue; end if;
    if _inviter_owner then
      _keep_perms := _keep_perms || _p;
    elsif exists (
        select 1 from public.clinic_members m
          join public.clinic_member_permissions p on p.member_id = m.id
         where m.clinic_id = _inv.clinic_id and m.user_id = _inv.invited_by and m.active
           and p.permission = _p) then
      _keep_perms := _keep_perms || _p;
    end if;
  end loop;

  insert into public.clinic_members(clinic_id, user_id, role, active, professional_id)
  values (_inv.clinic_id, _uid, _inv.role, true, _inv.professional_id)
  on conflict (clinic_id, user_id) do nothing;

  select id into _member from public.clinic_members
   where clinic_id = _inv.clinic_id and user_id = _uid;

  insert into public.clinic_member_modules(clinic_id, member_id, module_id)
  select _inv.clinic_id, _member, x from unnest(_keep_mods) x on conflict do nothing;
  insert into public.clinic_member_permissions(clinic_id, member_id, permission)
  select _inv.clinic_id, _member, x from unnest(_keep_perms) x on conflict do nothing;

  update public.clinic_invites set accepted_at = now(), accepted_by = _uid where id = _inv.id;

  perform public.log_access_audit(_inv.clinic_id, 'convite.aceito', _member, _inv.id, _mail,
                                  null, public.member_snapshot(_member));

  select c.name into _clinic_name from public.clinics c where c.id = _inv.clinic_id;
  return jsonb_build_object('status','ok','clinic_id',_inv.clinic_id,
                            'clinic_name',_clinic_name,'role',_inv.role);
end;
$$;

-- 12. save_professional com permissões por módulo -------------
create or replace function public.save_professional(
  _clinic_id uuid, _name text, _color text default 'teal',
  _module_ids uuid[] default '{}', _specialty_ids uuid[] default '{}',
  _professional_id uuid default null, _council_type text default null,
  _council_uf text default null, _council_number text default null,
  _request_id uuid default null)
returns uuid language plpgsql set search_path = public as $$
declare
  _id uuid;
  _mods uuid[] := coalesce(_module_ids, '{}'::uuid[]);
  _specs uuid[] := coalesce(_specialty_ids, '{}'::uuid[]);
  _perm public.app_permission;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if length(btrim(coalesce(_name, ''))) = 0 then
    raise exception 'Nome do profissional é obrigatório';
  end if;

  _perm := case when _professional_id is null then 'profissionais.criar' else 'profissionais.editar' end;

  if exists (select 1 from unnest(_mods) as m(id)
              where not exists (select 1 from public.clinic_modules cm
                                 where cm.id = m.id and cm.clinic_id = _clinic_id)) then
    raise exception 'Módulo inválido para esta clínica';
  end if;
  if exists (select 1 from unnest(_mods) as m(id)
              where not public.has_module_perm(_clinic_id, m.id, _perm)) then
    raise exception 'Sem permissão neste módulo';
  end if;
  if exists (select 1 from unnest(_specs) as sp(id)
              where not exists (select 1 from public.specialties s
                                 where s.id = sp.id and s.clinic_id = _clinic_id
                                   and s.module_id = any(_mods))) then
    raise exception 'Especialidade fora dos módulos vinculados ao profissional';
  end if;

  if _professional_id is not null then
    if not public.can_change_professional(_clinic_id, _professional_id, 'profissionais.editar') then
      raise exception 'É preciso ter autoridade sobre todos os módulos deste profissional';
    end if;
    update public.professionals
       set name = btrim(_name),
           color = coalesce(nullif(btrim(_color), ''), 'teal'),
           council_type = nullif(btrim(coalesce(_council_type, '')), ''),
           council_uf = nullif(btrim(coalesce(_council_uf, '')), ''),
           council_number = nullif(btrim(coalesce(_council_number, '')), '')
     where id = _professional_id and clinic_id = _clinic_id;
    if not found then raise exception 'Profissional não encontrado nesta clínica'; end if;
    _id := _professional_id;
  else
    if _request_id is not null then
      select p.id into _id from public.professionals p
       where p.clinic_id = _clinic_id and p.request_id = _request_id;
    end if;
    if _id is null then
      insert into public.professionals(clinic_id, name, color, council_type, council_uf, council_number, request_id)
      values (_clinic_id, btrim(_name), coalesce(nullif(btrim(_color), ''), 'teal'),
              nullif(btrim(coalesce(_council_type, '')), ''),
              nullif(btrim(coalesce(_council_uf, '')), ''),
              nullif(btrim(coalesce(_council_number, '')), ''), _request_id)
      returning id into _id;
    end if;
  end if;

  -- só remove vínculos de módulos sobre os quais quem edita tem autoridade
  delete from public.professional_specialties ps
   where ps.professional_id = _id
     and not (ps.specialty_id = any(_specs))
     and public.has_module_perm(_clinic_id, public.specialty_module_id(ps.specialty_id), 'profissionais.editar');

  delete from public.professional_modules pm
   where pm.professional_id = _id
     and not (pm.module_id = any(_mods))
     and public.has_module_perm(_clinic_id, pm.module_id, 'profissionais.editar');

  insert into public.professional_modules(clinic_id, professional_id, module_id)
  select _clinic_id, _id, m.id from unnest(_mods) as m(id)
   where not exists (select 1 from public.professional_modules x
                      where x.professional_id = _id and x.module_id = m.id);

  insert into public.professional_specialties(clinic_id, professional_id, specialty_id)
  select _clinic_id, _id, sp.id from unnest(_specs) as sp(id)
   where not exists (select 1 from public.professional_specialties x
                      where x.professional_id = _id and x.specialty_id = sp.id);

  return _id;
end;
$$;

-- 13. Migração das concessões existentes ----------------------
insert into public.clinic_member_modules(clinic_id, member_id, module_id)
select m.clinic_id, m.id, cm.id
  from public.clinic_members m
  join public.clinic_modules cm on cm.clinic_id = m.clinic_id
 where m.role <> 'owner'
on conflict do nothing;

insert into public.clinic_member_permissions(clinic_id, member_id, permission)
select m.clinic_id, m.id, p
  from public.clinic_members m
  cross join lateral unnest(public.role_max_permissions(m.role)) p
 where m.role <> 'owner'
on conflict do nothing;

insert into public.clinic_invite_modules(clinic_id, invite_id, module_id)
select i.clinic_id, i.id, cm.id
  from public.clinic_invites i
  join public.clinic_modules cm on cm.clinic_id = i.clinic_id
 where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
on conflict do nothing;

insert into public.clinic_invite_permissions(clinic_id, invite_id, permission)
select i.clinic_id, i.id, p
  from public.clinic_invites i
  cross join lateral unnest(public.role_max_permissions(i.role)) p
 where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
on conflict do nothing;