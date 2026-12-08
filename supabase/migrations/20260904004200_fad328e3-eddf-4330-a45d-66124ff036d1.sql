create extension if not exists pgcrypto with schema extensions;

-- 1. clinic_members: funções fixas, profissional opcional, unicidade
alter table public.clinic_members drop constraint if exists clinic_members_role_check;
alter table public.clinic_members
  add constraint clinic_members_role_check
  check (role in ('owner','admin','reception','professional','finance'));

alter table public.clinic_members add column if not exists professional_id uuid;

alter table public.clinic_members
  add constraint clinic_members_clinic_id_professional_id_fkey
  foreign key (clinic_id, professional_id)
  references public.professionals (clinic_id, id) on delete set null;

-- unicidade (clinic_id, user_id) já existe em clinic_members_clinic_id_user_id_key

-- 2. Funções auxiliares de autorização
create or replace function public.clinic_role_of(_clinic_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role from public.clinic_members m
   where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
   limit 1;
$$;

create or replace function public.is_clinic_member(_clinic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.clinic_members m
     where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
  );
$$;

create or replace function public.can_manage_clinic(_clinic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.clinic_members m
     where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
       and m.role in ('owner','admin')
  );
$$;

revoke all on function public.clinic_role_of(uuid) from public;
revoke all on function public.is_clinic_member(uuid) from public;
revoke all on function public.can_manage_clinic(uuid) from public;
grant execute on function public.clinic_role_of(uuid) to authenticated;
grant execute on function public.is_clinic_member(uuid) to authenticated;
grant execute on function public.can_manage_clinic(uuid) to authenticated;

-- 3. Proteção do vínculo de equipe
create or replace function public.guard_clinic_member_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.clinic_id is distinct from old.clinic_id
       or new.user_id is distinct from old.user_id
       or new.id is distinct from old.id then
      raise exception 'Vínculo de equipe imutável nestes campos';
    end if;
    if old.role = 'owner' and (new.role is distinct from old.role or new.active is distinct from old.active) then
      raise exception 'O proprietário da clínica não pode ser alterado';
    end if;
    if new.role = 'owner' and old.role <> 'owner' then
      raise exception 'Não é permitido promover a proprietário';
    end if;
    return new;
  end if;
  if old.role = 'owner' then
    raise exception 'O proprietário da clínica não pode ser removido';
  end if;
  return old;
end;
$$;

drop trigger if exists clinic_members_guard on public.clinic_members;
create trigger clinic_members_guard
  before update or delete on public.clinic_members
  for each row execute function public.guard_clinic_member_change();

-- 4. Convites
create table public.clinic_invites (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  email text not null,
  role text not null,
  professional_id uuid,
  token_hash text not null unique,
  invited_by uuid not null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinic_invites_role_check check (role in ('admin','reception','professional','finance')),
  constraint clinic_invites_email_lower check (email = lower(btrim(email))),
  constraint clinic_invites_clinic_professional_fkey
    foreign key (clinic_id, professional_id)
    references public.professionals (clinic_id, id) on delete set null
);

create unique index clinic_invites_active_email_uidx
  on public.clinic_invites (clinic_id, email)
  where accepted_at is null and revoked_at is null;

grant select (id, clinic_id, email, role, professional_id, invited_by, expires_at,
              accepted_at, accepted_by, revoked_at, revoked_by, created_at, updated_at)
  on public.clinic_invites to authenticated;
grant all on public.clinic_invites to service_role;

alter table public.clinic_invites enable row level security;

create policy clinic_invites_manage_select on public.clinic_invites
  for select to authenticated
  using (public.can_manage_clinic(clinic_id));

create trigger clinic_invites_updated_at
  before update on public.clinic_invites
  for each row execute function public.set_updated_at();

-- 5. Leitura para membros ativos; escrita para proprietário/administrador
drop policy if exists clinics_select_owner on public.clinics;
create policy clinics_select_member on public.clinics
  for select to authenticated using (public.is_clinic_member(id));
drop policy if exists clinics_update_owner on public.clinics;
create policy clinics_update_manager on public.clinics
  for update to authenticated using (public.can_manage_clinic(id)) with check (public.can_manage_clinic(id));

drop policy if exists clinic_members_select_self on public.clinic_members;
create policy clinic_members_select_scope on public.clinic_members
  for select to authenticated
  using (user_id = auth.uid() or public.can_manage_clinic(clinic_id));

drop policy if exists clinic_modules_owner_all on public.clinic_modules;
create policy clinic_modules_select_member on public.clinic_modules
  for select to authenticated using (public.is_clinic_member(clinic_id));
create policy clinic_modules_manage on public.clinic_modules
  for all to authenticated using (public.can_manage_clinic(clinic_id)) with check (public.can_manage_clinic(clinic_id));

drop policy if exists specialties_owner_all on public.specialties;
create policy specialties_select_member on public.specialties
  for select to authenticated using (public.is_clinic_member(clinic_id));
create policy specialties_manage on public.specialties
  for all to authenticated using (public.can_manage_clinic(clinic_id)) with check (public.can_manage_clinic(clinic_id));

drop policy if exists professionals_owner_all on public.professionals;
create policy professionals_select_member on public.professionals
  for select to authenticated using (public.is_clinic_member(clinic_id));
create policy professionals_manage on public.professionals
  for all to authenticated using (public.can_manage_clinic(clinic_id)) with check (public.can_manage_clinic(clinic_id));

drop policy if exists professional_modules_owner_all on public.professional_modules;
create policy professional_modules_select_member on public.professional_modules
  for select to authenticated using (public.is_clinic_member(clinic_id));
create policy professional_modules_manage on public.professional_modules
  for all to authenticated using (public.can_manage_clinic(clinic_id)) with check (public.can_manage_clinic(clinic_id));

drop policy if exists professional_specialties_owner_all on public.professional_specialties;
create policy professional_specialties_select_member on public.professional_specialties
  for select to authenticated using (public.is_clinic_member(clinic_id));
create policy professional_specialties_manage on public.professional_specialties
  for all to authenticated using (public.can_manage_clinic(clinic_id)) with check (public.can_manage_clinic(clinic_id));

-- 6. save_professional passa a aceitar administrador da clínica
create or replace function public.save_professional(_clinic_id uuid, _name text, _color text default 'teal'::text, _module_ids uuid[] default '{}'::uuid[], _specialty_ids uuid[] default '{}'::uuid[], _professional_id uuid default null::uuid, _council_type text default null::text, _council_uf text default null::text, _council_number text default null::text, _request_id uuid default null::uuid)
returns uuid
language plpgsql
set search_path = public
as $function$
declare
  _id uuid;
  _mods uuid[] := coalesce(_module_ids, '{}'::uuid[]);
  _specs uuid[] := coalesce(_specialty_ids, '{}'::uuid[]);
begin
  if auth.uid() is null then
    raise exception 'Sessão inválida';
  end if;
  if not public.can_manage_clinic(_clinic_id) then
    raise exception 'Acesso negado para esta clínica';
  end if;
  if length(btrim(coalesce(_name, ''))) = 0 then
    raise exception 'Nome do profissional é obrigatório';
  end if;

  if exists (
    select 1 from unnest(_mods) as m(id)
    where not exists (
      select 1 from public.clinic_modules cm
      where cm.id = m.id and cm.clinic_id = _clinic_id
    )
  ) then
    raise exception 'Módulo inválido para esta clínica';
  end if;

  if exists (
    select 1 from unnest(_specs) as sp(id)
    where not exists (
      select 1 from public.specialties s
      where s.id = sp.id
        and s.clinic_id = _clinic_id
        and s.module_id = any(_mods)
    )
  ) then
    raise exception 'Especialidade fora dos módulos vinculados ao profissional';
  end if;

  if _professional_id is not null then
    update public.professionals
       set name = btrim(_name),
           color = coalesce(nullif(btrim(_color), ''), 'teal'),
           council_type = nullif(btrim(coalesce(_council_type, '')), ''),
           council_uf = nullif(btrim(coalesce(_council_uf, '')), ''),
           council_number = nullif(btrim(coalesce(_council_number, '')), '')
     where id = _professional_id and clinic_id = _clinic_id;
    if not found then
      raise exception 'Profissional não encontrado nesta clínica';
    end if;
    _id := _professional_id;
  else
    if _request_id is not null then
      select p.id into _id from public.professionals p
       where p.clinic_id = _clinic_id and p.request_id = _request_id;
    end if;
    if _id is null then
      insert into public.professionals(
        clinic_id, name, color, council_type, council_uf, council_number, request_id
      ) values (
        _clinic_id,
        btrim(_name),
        coalesce(nullif(btrim(_color), ''), 'teal'),
        nullif(btrim(coalesce(_council_type, '')), ''),
        nullif(btrim(coalesce(_council_uf, '')), ''),
        nullif(btrim(coalesce(_council_number, '')), ''),
        _request_id
      ) returning id into _id;
    end if;
  end if;

  delete from public.professional_specialties ps
   where ps.professional_id = _id and not (ps.specialty_id = any(_specs));

  delete from public.professional_modules pm
   where pm.professional_id = _id and not (pm.module_id = any(_mods));

  insert into public.professional_modules(clinic_id, professional_id, module_id)
  select _clinic_id, _id, m.id from unnest(_mods) as m(id)
   where not exists (
     select 1 from public.professional_modules x
      where x.professional_id = _id and x.module_id = m.id
   );

  insert into public.professional_specialties(clinic_id, professional_id, specialty_id)
  select _clinic_id, _id, sp.id from unnest(_specs) as sp(id)
   where not exists (
     select 1 from public.professional_specialties x
      where x.professional_id = _id and x.specialty_id = sp.id
   );

  return _id;
end;
$function$;

-- 7. Operações de equipe e convites
create or replace function public.create_clinic_invite(
  _clinic_id uuid,
  _email text,
  _role text,
  _professional_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  _uid uuid := auth.uid();
  _mail text := lower(btrim(coalesce(_email,'')));
  _token text;
  _id uuid;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  if not public.can_manage_clinic(_clinic_id) then
    raise exception 'Acesso negado para esta clínica';
  end if;
  if _role not in ('admin','reception','professional','finance') then
    raise exception 'Função inválida para convite';
  end if;
  if _mail !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'Informe um e-mail válido';
  end if;
  if _professional_id is not null then
    if _role <> 'professional' then
      raise exception 'Profissional vinculado só se aplica à função Profissional';
    end if;
    if not exists (
      select 1 from public.professionals p
       where p.id = _professional_id and p.clinic_id = _clinic_id
    ) then
      raise exception 'Profissional inválido para esta clínica';
    end if;
  end if;
  if exists (
    select 1 from public.clinic_members m
      join auth.users u on u.id = m.user_id
     where m.clinic_id = _clinic_id and lower(u.email) = _mail and m.active
  ) then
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

  return jsonb_build_object('id', _id, 'token', _token, 'email', _mail);
end;
$$;

create or replace function public.revoke_clinic_invite(_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _clinic uuid;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select clinic_id into _clinic from public.clinic_invites where id = _invite_id;
  if _clinic is null then raise exception 'Convite não encontrado'; end if;
  if not public.can_manage_clinic(_clinic) then
    raise exception 'Acesso negado para esta clínica';
  end if;
  update public.clinic_invites
     set revoked_at = now(), revoked_by = _uid
   where id = _invite_id and accepted_at is null and revoked_at is null;
end;
$$;

create or replace function public.peek_clinic_invite(_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  _uid uuid := auth.uid();
  _mail text;
  _inv public.clinic_invites%rowtype;
  _clinic_name text;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select lower(u.email) into _mail from auth.users u where u.id = _uid;

  select * into _inv from public.clinic_invites
   where token_hash = encode(extensions.digest(coalesce(_token,''), 'sha256'), 'hex');

  if _inv.id is null then
    return jsonb_build_object('status','invalido');
  end if;

  select c.name into _clinic_name from public.clinics c where c.id = _inv.clinic_id;

  return jsonb_build_object(
    'status',
      case
        when _inv.revoked_at is not null then 'revogado'
        when _inv.accepted_at is not null then 'aceito'
        when _inv.expires_at <= now() then 'expirado'
        when _mail is distinct from _inv.email then 'email-diferente'
        else 'valido'
      end,
    'clinic_name', _clinic_name,
    'role', _inv.role,
    'email', _inv.email,
    'expires_at', _inv.expires_at
  );
end;
$$;

create or replace function public.accept_clinic_invite(_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  _uid uuid := auth.uid();
  _mail text;
  _inv public.clinic_invites%rowtype;
  _clinic_name text;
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

  insert into public.clinic_members(clinic_id, user_id, role, active, professional_id)
  values (_inv.clinic_id, _uid, _inv.role, true, _inv.professional_id)
  on conflict (clinic_id, user_id) do nothing;

  update public.clinic_invites
     set accepted_at = now(), accepted_by = _uid
   where id = _inv.id;

  select c.name into _clinic_name from public.clinics c where c.id = _inv.clinic_id;
  return jsonb_build_object('status','ok','clinic_id',_inv.clinic_id,'clinic_name',_clinic_name,'role',_inv.role);
end;
$$;

create or replace function public.update_clinic_member(
  _member_id uuid,
  _role text,
  _professional_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _m public.clinic_members%rowtype;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select * into _m from public.clinic_members where id = _member_id;
  if _m.id is null then raise exception 'Membro não encontrado'; end if;
  if not public.can_manage_clinic(_m.clinic_id) then
    raise exception 'Acesso negado para esta clínica';
  end if;
  if _m.role = 'owner' then raise exception 'O proprietário da clínica não pode ser alterado'; end if;
  if _role not in ('admin','reception','professional','finance') then
    raise exception 'Função inválida';
  end if;
  if _m.user_id = _uid then raise exception 'Você não pode alterar a sua própria função'; end if;
  if _professional_id is not null then
    if _role <> 'professional' then
      raise exception 'Profissional vinculado só se aplica à função Profissional';
    end if;
    if not exists (select 1 from public.professionals p where p.id = _professional_id and p.clinic_id = _m.clinic_id) then
      raise exception 'Profissional inválido para esta clínica';
    end if;
  end if;

  update public.clinic_members
     set role = _role,
         professional_id = case when _role = 'professional' then _professional_id else null end
   where id = _member_id;
end;
$$;

create or replace function public.remove_clinic_member(_member_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _m public.clinic_members%rowtype;
begin
  if _uid is null then raise exception 'Sessão inválida'; end if;
  select * into _m from public.clinic_members where id = _member_id;
  if _m.id is null then raise exception 'Membro não encontrado'; end if;
  if not public.can_manage_clinic(_m.clinic_id) then
    raise exception 'Acesso negado para esta clínica';
  end if;
  if _m.role = 'owner' then raise exception 'O proprietário da clínica não pode ser removido'; end if;
  if _m.user_id = _uid then raise exception 'Você não pode remover o seu próprio acesso'; end if;
  delete from public.clinic_members where id = _member_id;
end;
$$;

create or replace function public.list_clinic_members(_clinic_id uuid)
returns table (
  id uuid,
  user_id uuid,
  email text,
  role text,
  professional_id uuid,
  active boolean,
  created_at timestamptz,
  is_self boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, m.user_id, lower(u.email), m.role, m.professional_id, m.active, m.created_at,
         (m.user_id = auth.uid())
    from public.clinic_members m
    join auth.users u on u.id = m.user_id
   where m.clinic_id = _clinic_id
     and public.can_manage_clinic(_clinic_id)
   order by (m.role = 'owner') desc, m.created_at;
$$;

revoke all on function public.create_clinic_invite(uuid, text, text, uuid) from public;
revoke all on function public.revoke_clinic_invite(uuid) from public;
revoke all on function public.peek_clinic_invite(text) from public;
revoke all on function public.accept_clinic_invite(text) from public;
revoke all on function public.update_clinic_member(uuid, text, uuid) from public;
revoke all on function public.remove_clinic_member(uuid) from public;
revoke all on function public.list_clinic_members(uuid) from public;

grant execute on function public.create_clinic_invite(uuid, text, text, uuid) to authenticated;
grant execute on function public.revoke_clinic_invite(uuid) to authenticated;
grant execute on function public.peek_clinic_invite(text) to authenticated;
grant execute on function public.accept_clinic_invite(text) to authenticated;
grant execute on function public.update_clinic_member(uuid, text, uuid) to authenticated;
grant execute on function public.remove_clinic_member(uuid) to authenticated;
grant execute on function public.list_clinic_members(uuid) to authenticated;