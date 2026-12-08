create extension if not exists btree_gist with schema extensions;

alter table public.clinics add column if not exists timezone text not null default 'America/Sao_Paulo';

-- teto de permissões por função (espelhado no aplicativo)
create or replace function public.role_max_permissions(_role text)
returns app_permission[] language sql immutable set search_path to 'public' as $$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array['modulo.ver','pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar','agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada']::public.app_permission[]
    when 'professional' then array['modulo.ver','pacientes.ver','agenda.ver','agenda.criar','agenda.chegada']::public.app_permission[]
    when 'finance' then array['modulo.ver','agenda.ver']::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$$;

-- profissional vinculado à conta atual nesta clínica (null = não é profissional)
create or replace function public.member_professional_id(_clinic_id uuid)
returns uuid language sql stable security definer set search_path to 'public' as $$
  select m.professional_id from public.clinic_members m
   where m.clinic_id = _clinic_id and m.user_id = auth.uid() and m.active
   limit 1;
$$;

-- ===================== PACIENTES =====================
create table public.patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  module_id uuid not null,
  name text not null,
  phone text,
  birth_date date,
  email text,
  notes text,
  active boolean not null default true,
  request_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patients_name_not_blank check (length(btrim(name)) > 0),
  constraint patients_module_fkey foreign key (clinic_id, module_id)
    references public.clinic_modules(clinic_id, id) on delete restrict,
  constraint patients_module_id_key unique (module_id, id),
  constraint patients_clinic_id_key unique (clinic_id, id)
);
create index patients_module_idx on public.patients(module_id, name);
create unique index patients_request_idx on public.patients(module_id, request_id) where request_id is not null;
create index patients_phone_idx on public.patients(module_id, (regexp_replace(coalesce(phone,''), '\D', '', 'g')));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.patients TO authenticated;
GRANT ALL ON public.patients TO service_role;
alter table public.patients enable row level security;

-- ===================== DISPONIBILIDADE =====================
create table public.professional_availability (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  professional_id uuid not null,
  module_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  start_minute integer not null check (start_minute >= 0 and start_minute < 1440),
  end_minute integer not null check (end_minute > 0 and end_minute <= 1440),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_range check (end_minute > start_minute),
  constraint availability_professional_fkey foreign key (clinic_id, professional_id)
    references public.professionals(clinic_id, id) on delete cascade,
  constraint availability_module_fkey foreign key (clinic_id, module_id)
    references public.clinic_modules(clinic_id, id) on delete cascade
);
create index availability_lookup_idx on public.professional_availability(professional_id, module_id, weekday);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.professional_availability TO authenticated;
GRANT ALL ON public.professional_availability TO service_role;
alter table public.professional_availability enable row level security;

-- ===================== BLOQUEIOS =====================
create table public.professional_blocks (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  professional_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint block_range check (ends_at > starts_at),
  constraint block_professional_fkey foreign key (clinic_id, professional_id)
    references public.professionals(clinic_id, id) on delete cascade
);
create index blocks_lookup_idx on public.professional_blocks(professional_id, starts_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.professional_blocks TO authenticated;
GRANT ALL ON public.professional_blocks TO service_role;
alter table public.professional_blocks enable row level security;

-- ===================== AGENDAMENTOS =====================
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  module_id uuid not null,
  patient_id uuid not null,
  professional_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'agendado',
  notes text,
  arrived_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  origin_appointment_id uuid references public.appointments(id) on delete set null,
  request_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointment_range check (ends_at > starts_at),
  constraint appointment_status check (status in ('agendado','confirmado','chegou','em_atendimento','concluido','faltou','cancelado')),
  constraint appointments_module_fkey foreign key (clinic_id, module_id)
    references public.clinic_modules(clinic_id, id) on delete restrict,
  constraint appointments_patient_fkey foreign key (module_id, patient_id)
    references public.patients(module_id, id) on delete restrict,
  constraint appointments_professional_fkey foreign key (clinic_id, professional_id)
    references public.professionals(clinic_id, id) on delete restrict,
  constraint appointments_no_overlap exclude using gist (
    professional_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status <> 'cancelado')
);
create index appointments_day_idx on public.appointments(clinic_id, starts_at);
create index appointments_module_idx on public.appointments(module_id, starts_at);
create index appointments_patient_idx on public.appointments(patient_id, starts_at);
create unique index appointments_request_idx on public.appointments(module_id, request_id) where request_id is not null;

GRANT SELECT, INSERT, UPDATE ON public.appointments TO authenticated;
GRANT ALL ON public.appointments TO service_role;
alter table public.appointments enable row level security;

-- ===================== HISTÓRICO SIMPLES =====================
create table public.appointment_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  action text not null,
  actor uuid,
  detail text,
  created_at timestamptz not null default now()
);
create index appointment_events_idx on public.appointment_events(appointment_id, created_at desc);

GRANT SELECT ON public.appointment_events TO authenticated;
GRANT ALL ON public.appointment_events TO service_role;
alter table public.appointment_events enable row level security;

-- ===================== FUNÇÕES DE DECISÃO =====================
create or replace function public.can_see_appointment(_clinic_id uuid, _module_id uuid, _professional_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.has_module_perm(_clinic_id, _module_id, 'agenda.ver')
     and ( public.member_professional_id(_clinic_id) is null
           or public.member_professional_id(_clinic_id) = _professional_id );
$$;

create or replace function public.can_see_patient(_patient_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.patients p
     where p.id = _patient_id
       and public.has_module_perm(p.clinic_id, p.module_id, 'pacientes.ver')
       and ( public.member_professional_id(p.clinic_id) is null
             or exists (select 1 from public.appointments a
                         where a.patient_id = p.id
                           and a.professional_id = public.member_professional_id(p.clinic_id)) )
  );
$$;

create or replace function public.clinic_timezone(_clinic_id uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select coalesce(c.timezone, 'America/Sao_Paulo') from public.clinics c where c.id = _clinic_id;
$$;

create or replace function public.fits_availability(_clinic_id uuid, _module_id uuid, _professional_id uuid, _starts timestamptz, _ends timestamptz)
returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare
  _tz text := public.clinic_timezone(_clinic_id);
  _s timestamp; _e timestamp; _d date; _sm int; _em int;
begin
  _s := _starts at time zone _tz;
  _e := _ends at time zone _tz;
  _d := _s::date;
  if (_e - interval '1 microsecond')::date <> _d then
    return false;
  end if;
  _sm := extract(hour from _s)::int * 60 + extract(minute from _s)::int;
  _em := (_e::date - _d) * 1440 + extract(hour from _e)::int * 60 + extract(minute from _e)::int;
  return exists (
    select 1 from public.professional_availability a
     where a.professional_id = _professional_id
       and a.module_id = _module_id
       and a.weekday = extract(dow from _d)::int
       and a.start_minute <= _sm
       and a.end_minute >= _em
  );
end $$;

create or replace function public.hits_block(_professional_id uuid, _starts timestamptz, _ends timestamptz)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.professional_blocks b
     where b.professional_id = _professional_id
       and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(_starts, _ends, '[)')
  );
$$;

-- ===================== GATILHOS =====================
create or replace function public.validate_appointment()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' then
    if new.clinic_id is distinct from old.clinic_id
       or new.module_id is distinct from old.module_id
       or new.patient_id is distinct from old.patient_id then
      raise exception 'Não é permitido mover o agendamento para outra clínica, módulo ou paciente';
    end if;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  else
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  new.updated_at := now();

  if new.status = 'cancelado' then
    return new;
  end if;

  if not exists (
    select 1 from public.professional_modules pm
     where pm.professional_id = new.professional_id and pm.module_id = new.module_id
  ) then
    raise exception 'Profissional não atende neste módulo';
  end if;

  if not exists (select 1 from public.patients p where p.id = new.patient_id and p.active) then
    raise exception 'Paciente inativo: reative o cadastro antes de agendar';
  end if;

  if not public.fits_availability(new.clinic_id, new.module_id, new.professional_id, new.starts_at, new.ends_at) then
    raise exception 'Horário fora da disponibilidade do profissional neste módulo';
  end if;

  if public.hits_block(new.professional_id, new.starts_at, new.ends_at) then
    raise exception 'Profissional indisponível neste horário';
  end if;

  return new;
end $$;

create trigger appointments_validate before insert or update on public.appointments
for each row execute function public.validate_appointment();

create or replace function public.log_appointment_event()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _action text; _detail text;
begin
  if tg_op = 'INSERT' then
    _action := 'criado';
    _detail := to_char(new.starts_at, 'YYYY-MM-DD"T"HH24:MI:SSOF');
  elsif new.status = 'cancelado' and old.status <> 'cancelado' then
    _action := 'cancelado';
    _detail := new.cancel_reason;
  elsif new.arrived_at is not null and old.arrived_at is null then
    _action := 'chegada';
  elsif new.starts_at is distinct from old.starts_at
     or new.ends_at is distinct from old.ends_at
     or new.professional_id is distinct from old.professional_id then
    _action := 'remarcado';
    _detail := to_char(new.starts_at, 'YYYY-MM-DD"T"HH24:MI:SSOF');
  elsif new.status is distinct from old.status then
    _action := 'situacao:' || new.status;
  elsif new.notes is distinct from old.notes then
    _action := 'observacao';
  else
    return new;
  end if;
  insert into public.appointment_events(clinic_id, appointment_id, action, actor, detail)
  values (new.clinic_id, new.id, _action, auth.uid(), _detail);
  return new;
end $$;

create trigger appointments_log after insert or update on public.appointments
for each row execute function public.log_appointment_event();

create or replace function public.guard_availability_change()
returns trigger language plpgsql set search_path to 'public' as $$
declare _row record; _prof uuid; _mod uuid; _clinic uuid; _conflitos int := 0;
begin
  if tg_op = 'DELETE' then
    _prof := old.professional_id; _mod := old.module_id; _clinic := old.clinic_id;
  else
    _prof := old.professional_id; _mod := old.module_id; _clinic := old.clinic_id;
    if new.professional_id is distinct from old.professional_id
       or new.module_id is distinct from old.module_id
       or new.clinic_id is distinct from old.clinic_id then
      raise exception 'Vínculo da disponibilidade é imutável: remova e crie novamente';
    end if;
    new.updated_at := now();
  end if;

  for _row in
    select a.* from public.appointments a
     where a.professional_id = _prof and a.module_id = _mod
       and a.status <> 'cancelado' and a.ends_at > now()
  loop
    if not public.fits_availability(_clinic, _mod, _prof, _row.starts_at, _row.ends_at) then
      _conflitos := _conflitos + 1;
    end if;
  end loop;

  if _conflitos > 0 then
    raise exception 'Esta alteração deixaria % compromisso(s) já marcado(s) fora da disponibilidade. Remarque ou cancele antes de alterar.', _conflitos;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create constraint trigger availability_guard
after update or delete on public.professional_availability
deferrable initially deferred
for each row execute function public.guard_availability_change();

create or replace function public.guard_block_conflicts()
returns trigger language plpgsql set search_path to 'public' as $$
declare _conflitos int;
begin
  select count(*) into _conflitos from public.appointments a
   where a.professional_id = new.professional_id
     and a.status <> 'cancelado'
     and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)');
  if _conflitos > 0 then
    raise exception 'Existem % compromisso(s) marcado(s) dentro deste período. Remarque ou cancele antes de bloquear.', _conflitos;
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  new.updated_at := now();
  return new;
end $$;

create trigger blocks_guard before insert or update on public.professional_blocks
for each row execute function public.guard_block_conflicts();

create or replace function public.guard_patient_change()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.clinic_id is distinct from old.clinic_id or new.module_id is distinct from old.module_id then
    raise exception 'Não é permitido mover o paciente para outra clínica ou módulo';
  end if;
  if new.active is distinct from old.active
     and not public.has_module_perm(old.clinic_id, old.module_id, 'pacientes.inativar') then
    raise exception 'Sem permissão para inativar ou reativar pacientes neste módulo';
  end if;
  if (new.name, new.phone, new.birth_date, new.email, new.notes)
      is distinct from (old.name, old.phone, old.birth_date, old.email, old.notes)
     and not public.has_module_perm(old.clinic_id, old.module_id, 'pacientes.editar') then
    raise exception 'Sem permissão para editar pacientes neste módulo';
  end if;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.updated_at := now();
  return new;
end $$;

create trigger patients_guard before update on public.patients
for each row execute function public.guard_patient_change();

create or replace function public.stamp_patient_insert()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.created_by := coalesce(new.created_by, auth.uid());
  new.name := btrim(new.name);
  return new;
end $$;

create trigger patients_stamp before insert on public.patients
for each row execute function public.stamp_patient_insert();

-- ===================== POLÍTICAS =====================
create policy patients_select on public.patients for select to authenticated
  using (public.can_see_patient(id));
create policy patients_insert on public.patients for insert to authenticated
  with check (public.has_module_perm(clinic_id, module_id, 'pacientes.criar'));
create policy patients_update on public.patients for update to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'pacientes.editar')
      or public.has_module_perm(clinic_id, module_id, 'pacientes.inativar'))
  with check (public.has_module_perm(clinic_id, module_id, 'pacientes.editar')
      or public.has_module_perm(clinic_id, module_id, 'pacientes.inativar'));
create policy patients_delete on public.patients for delete to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'pacientes.inativar'));

create policy appointments_select on public.appointments for select to authenticated
  using (public.can_see_appointment(clinic_id, module_id, professional_id));
create policy appointments_insert on public.appointments for insert to authenticated
  with check (public.has_module_perm(clinic_id, module_id, 'agenda.criar')
    and ( public.member_professional_id(clinic_id) is null
          or public.member_professional_id(clinic_id) = professional_id ));
create policy appointments_update on public.appointments for update to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'agenda.editar')
     and public.can_see_appointment(clinic_id, module_id, professional_id))
  with check (public.has_module_perm(clinic_id, module_id, 'agenda.editar')
     and public.can_see_appointment(clinic_id, module_id, professional_id));

create policy appointment_events_select on public.appointment_events for select to authenticated
  using (exists (select 1 from public.appointments a
                  where a.id = appointment_id
                    and public.can_see_appointment(a.clinic_id, a.module_id, a.professional_id)));

create policy availability_select on public.professional_availability for select to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'agenda.ver'));
create policy availability_manage on public.professional_availability for all to authenticated
  using (public.has_module_perm(clinic_id, module_id, 'disponibilidade.gerenciar'))
  with check (public.has_module_perm(clinic_id, module_id, 'disponibilidade.gerenciar'));

create policy blocks_select on public.professional_blocks for select to authenticated
  using (public.has_any_module_perm(clinic_id, 'agenda.ver'));
create policy blocks_manage on public.professional_blocks for all to authenticated
  using (public.can_change_professional(clinic_id, professional_id, 'disponibilidade.gerenciar'))
  with check (public.can_change_professional(clinic_id, professional_id, 'disponibilidade.gerenciar'));

-- ===================== RPCs DE AÇÃO =====================
create or replace function public.cancel_appointment(_appointment_id uuid, _reason text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null then raise exception 'Agendamento não encontrado'; end if;
  if not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.cancelar') then
    raise exception 'Sem permissão para cancelar agendamentos neste módulo';
  end if;
  if _a.status = 'cancelado' then return; end if;
  update public.appointments
     set status = 'cancelado', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = nullif(btrim(coalesce(_reason,'')), '')
   where id = _appointment_id;
end $$;

create or replace function public.register_arrival(_appointment_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _a public.appointments%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.chegada') then
    raise exception 'Sem permissão para registrar chegada neste módulo';
  end if;
  if _a.status = 'cancelado' then raise exception 'Agendamento cancelado'; end if;
  if _a.arrived_at is not null then return; end if;
  update public.appointments set status = 'chegou', arrived_at = now() where id = _appointment_id;
end $$;

revoke execute on function public.member_professional_id(uuid) from public, anon;
revoke execute on function public.can_see_appointment(uuid, uuid, uuid) from public, anon;
revoke execute on function public.can_see_patient(uuid) from public, anon;
revoke execute on function public.clinic_timezone(uuid) from public, anon;
revoke execute on function public.fits_availability(uuid, uuid, uuid, timestamptz, timestamptz) from public, anon;
revoke execute on function public.hits_block(uuid, timestamptz, timestamptz) from public, anon;
revoke execute on function public.cancel_appointment(uuid, text) from public, anon;
revoke execute on function public.register_arrival(uuid) from public, anon;
grant execute on function public.cancel_appointment(uuid, text) to authenticated;
grant execute on function public.register_arrival(uuid) to authenticated;
grant execute on function public.fits_availability(uuid, uuid, uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.hits_block(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.clinic_timezone(uuid) to authenticated;