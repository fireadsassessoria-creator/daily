-- 1. Imutabilidade de escopo
create or replace function public.forbid_clinic_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.clinic_id is distinct from old.clinic_id then
    raise exception 'Não é permitido mover este registro para outra clínica';
  end if;
  return new;
end;
$$;

create or replace function public.forbid_specialty_scope_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.clinic_id is distinct from old.clinic_id then
    raise exception 'Não é permitido mover esta especialidade para outra clínica';
  end if;
  if new.module_id is distinct from old.module_id then
    raise exception 'Não é permitido mover esta especialidade para outro módulo';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Identificador imutável';
  end if;
  return new;
end;
$$;

create or replace function public.forbid_professional_scope_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.clinic_id is distinct from old.clinic_id then
    raise exception 'Não é permitido mover este profissional para outra clínica';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Identificador imutável';
  end if;
  return new;
end;
$$;

create or replace function public.forbid_module_scope_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.clinic_id is distinct from old.clinic_id then
    raise exception 'Não é permitido mover este módulo para outra clínica';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Identificador imutável';
  end if;
  return new;
end;
$$;

create or replace function public.forbid_link_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.clinic_id is distinct from old.clinic_id
     or new.professional_id is distinct from old.professional_id then
    raise exception 'Vínculo imutável: remova e crie novamente';
  end if;
  return new;
end;
$$;

drop trigger if exists clinic_modules_scope_immutable on public.clinic_modules;
create trigger clinic_modules_scope_immutable before update on public.clinic_modules
  for each row execute function public.forbid_module_scope_change();

drop trigger if exists specialties_scope_immutable on public.specialties;
create trigger specialties_scope_immutable before update on public.specialties
  for each row execute function public.forbid_specialty_scope_change();

drop trigger if exists professionals_scope_immutable on public.professionals;
create trigger professionals_scope_immutable before update on public.professionals
  for each row execute function public.forbid_professional_scope_change();

drop trigger if exists professional_modules_immutable on public.professional_modules;
create trigger professional_modules_immutable before update on public.professional_modules
  for each row execute function public.forbid_link_change();

drop trigger if exists professional_specialties_immutable on public.professional_specialties;
create trigger professional_specialties_immutable before update on public.professional_specialties
  for each row execute function public.forbid_link_change();

drop trigger if exists clinics_id_immutable on public.clinics;
create or replace function public.forbid_clinic_id_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.id is distinct from old.id then
    raise exception 'Identificador imutável';
  end if;
  return new;
end;
$$;
create trigger clinics_id_immutable before update on public.clinics
  for each row execute function public.forbid_clinic_id_change();

-- 2. Não deixar especialidade órfã ao remover o vínculo de módulo
create or replace function public.check_professional_module_removal()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (
    select 1
    from public.professional_specialties ps
    join public.specialties s on s.id = ps.specialty_id
    where ps.professional_id = old.professional_id
      and s.module_id = old.module_id
  ) then
    raise exception 'Remova as especialidades deste módulo antes de desvincular o profissional';
  end if;
  return old;
end;
$$;

drop trigger if exists professional_modules_removal_guard on public.professional_modules;
create trigger professional_modules_removal_guard before delete on public.professional_modules
  for each row execute function public.check_professional_module_removal();

-- 3. Idempotência de criação de profissional
alter table public.professionals add column if not exists request_id uuid;
create unique index if not exists professionals_clinic_request_uidx
  on public.professionals(clinic_id, request_id) where request_id is not null;

-- 4. Operação transacional única
create or replace function public.save_professional(
  _clinic_id uuid,
  _name text,
  _color text default 'teal',
  _module_ids uuid[] default '{}',
  _specialty_ids uuid[] default '{}',
  _professional_id uuid default null,
  _council_type text default null,
  _council_uf text default null,
  _council_number text default null,
  _request_id uuid default null
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  _id uuid;
  _mods uuid[] := coalesce(_module_ids, '{}'::uuid[]);
  _specs uuid[] := coalesce(_specialty_ids, '{}'::uuid[]);
begin
  if auth.uid() is null then
    raise exception 'Sessão inválida';
  end if;
  if not public.is_clinic_owner(_clinic_id) then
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
$$;

revoke all on function public.save_professional(uuid, text, text, uuid[], uuid[], uuid, text, text, text, uuid) from public, anon;
grant execute on function public.save_professional(uuid, text, text, uuid[], uuid[], uuid, text, text, text, uuid) to authenticated;