-- ============ ETAPA 2A: estrutura + RLS ============

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- clinics ----------
create table public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, update on public.clinics to authenticated;
grant all on public.clinics to service_role;
alter table public.clinics enable row level security;

-- ---------- clinic_members ----------
create table public.clinic_members (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  user_id uuid not null,
  role text not null default 'owner' check (role in ('owner','admin','reception','professional','finance')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, user_id)
);
create index clinic_members_user_idx on public.clinic_members(user_id);
grant select on public.clinic_members to authenticated;
grant all on public.clinic_members to service_role;
alter table public.clinic_members enable row level security;

-- helper: proprietário ativo da clínica
create or replace function public.is_clinic_owner(_clinic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.clinic_members m
    where m.clinic_id = _clinic_id
      and m.user_id = auth.uid()
      and m.role = 'owner'
      and m.active
  );
$$;
revoke all on function public.is_clinic_owner(uuid) from public, anon;
grant execute on function public.is_clinic_owner(uuid) to authenticated, service_role;

create policy "clinics_select_owner" on public.clinics
  for select to authenticated using (public.is_clinic_owner(id));
create policy "clinics_update_owner" on public.clinics
  for update to authenticated using (public.is_clinic_owner(id)) with check (public.is_clinic_owner(id));

create policy "clinic_members_select_self" on public.clinic_members
  for select to authenticated using (user_id = auth.uid());

-- ---------- clinic_modules ----------
create table public.clinic_modules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  color text not null default 'teal',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, id)
);
create index clinic_modules_clinic_idx on public.clinic_modules(clinic_id);
grant select, insert, update, delete on public.clinic_modules to authenticated;
grant all on public.clinic_modules to service_role;
alter table public.clinic_modules enable row level security;
create policy "clinic_modules_owner_all" on public.clinic_modules
  for all to authenticated
  using (public.is_clinic_owner(clinic_id))
  with check (public.is_clinic_owner(clinic_id));

-- ---------- specialties ----------
create table public.specialties (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  module_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, module_id) references public.clinic_modules(clinic_id, id)
);
create index specialties_clinic_idx on public.specialties(clinic_id);
create index specialties_module_idx on public.specialties(module_id);
grant select, insert, update, delete on public.specialties to authenticated;
grant all on public.specialties to service_role;
alter table public.specialties enable row level security;
create policy "specialties_owner_all" on public.specialties
  for all to authenticated
  using (public.is_clinic_owner(clinic_id))
  with check (public.is_clinic_owner(clinic_id));

-- ---------- professionals ----------
create table public.professionals (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  color text not null default 'teal',
  active boolean not null default true,
  council_type text,
  council_uf text,
  council_number text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, id)
);
create index professionals_clinic_idx on public.professionals(clinic_id);
grant select, insert, update, delete on public.professionals to authenticated;
grant all on public.professionals to service_role;
alter table public.professionals enable row level security;
create policy "professionals_owner_all" on public.professionals
  for all to authenticated
  using (public.is_clinic_owner(clinic_id))
  with check (public.is_clinic_owner(clinic_id));

-- ---------- professional_modules ----------
create table public.professional_modules (
  clinic_id uuid not null,
  professional_id uuid not null,
  module_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (professional_id, module_id),
  foreign key (clinic_id, professional_id) references public.professionals(clinic_id, id),
  foreign key (clinic_id, module_id) references public.clinic_modules(clinic_id, id)
);
create index professional_modules_clinic_idx on public.professional_modules(clinic_id);
grant select, insert, delete on public.professional_modules to authenticated;
grant all on public.professional_modules to service_role;
alter table public.professional_modules enable row level security;
create policy "professional_modules_owner_all" on public.professional_modules
  for all to authenticated
  using (public.is_clinic_owner(clinic_id))
  with check (public.is_clinic_owner(clinic_id));

-- ---------- professional_specialties ----------
create table public.professional_specialties (
  clinic_id uuid not null,
  professional_id uuid not null,
  specialty_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (professional_id, specialty_id),
  foreign key (clinic_id, professional_id) references public.professionals(clinic_id, id),
  foreign key (clinic_id, specialty_id) references public.specialties(clinic_id, id)
);
create index professional_specialties_clinic_idx on public.professional_specialties(clinic_id);
grant select, insert, delete on public.professional_specialties to authenticated;
grant all on public.professional_specialties to service_role;
alter table public.professional_specialties enable row level security;
create policy "professional_specialties_owner_all" on public.professional_specialties
  for all to authenticated
  using (public.is_clinic_owner(clinic_id))
  with check (public.is_clinic_owner(clinic_id));

-- especialidade só pode ser vinculada se o profissional atua no módulo dela
create or replace function public.check_professional_specialty_scope()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.specialties s
    join public.professional_modules pm
      on pm.module_id = s.module_id
     and pm.professional_id = new.professional_id
     and pm.clinic_id = s.clinic_id
    where s.id = new.specialty_id
      and s.clinic_id = new.clinic_id
  ) then
    raise exception 'Especialidade fora dos módulos vinculados ao profissional';
  end if;
  return new;
end;
$$;
create trigger professional_specialties_scope
  before insert or update on public.professional_specialties
  for each row execute function public.check_professional_specialty_scope();

-- ---------- updated_at ----------
create trigger clinics_updated_at before update on public.clinics
  for each row execute function public.set_updated_at();
create trigger clinic_members_updated_at before update on public.clinic_members
  for each row execute function public.set_updated_at();
create trigger clinic_modules_updated_at before update on public.clinic_modules
  for each row execute function public.set_updated_at();
create trigger specialties_updated_at before update on public.specialties
  for each row execute function public.set_updated_at();
create trigger professionals_updated_at before update on public.professionals
  for each row execute function public.set_updated_at();

-- ---------- criação atômica de clínica + proprietário + primeiro módulo ----------
create or replace function public.create_clinic_with_first_module(
  _clinic_name text,
  _module_name text,
  _module_color text default 'teal'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _clinic_id uuid;
begin
  if _uid is null then
    raise exception 'Sessão inválida';
  end if;
  if length(btrim(coalesce(_clinic_name,''))) = 0 or length(btrim(coalesce(_module_name,''))) = 0 then
    raise exception 'Nome da clínica e do módulo são obrigatórios';
  end if;

  insert into public.clinics(name) values (btrim(_clinic_name)) returning id into _clinic_id;
  insert into public.clinic_members(clinic_id, user_id, role, active)
    values (_clinic_id, _uid, 'owner', true);
  insert into public.clinic_modules(clinic_id, name, color)
    values (_clinic_id, btrim(_module_name), coalesce(nullif(btrim(_module_color),''),'teal'));

  return _clinic_id;
end;
$$;
revoke all on function public.create_clinic_with_first_module(text, text, text) from public, anon;
grant execute on function public.create_clinic_with_first_module(text, text, text) to authenticated;