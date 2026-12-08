-- ============================ Etapa 4A — prontuário =========================

-- teto por função (acrescenta prontuário para admin/owner e profissional)
create or replace function public.role_max_permissions(_role text)
returns app_permission[] language sql immutable set search_path to 'public' as $function$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array['modulo.ver','pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar','agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber']::public.app_permission[]
    when 'professional' then array['modulo.ver','pacientes.ver','agenda.ver','agenda.criar','agenda.chegada','prontuario.ver','prontuario.evoluir']::public.app_permission[]
    when 'finance' then array['modulo.ver','agenda.ver','financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber','financeiro.ver','financeiro.estornar','financeiro.cobranca_cancelar']::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$function$;

-- coerência paciente (clinica/modulo) para chave composta
create unique index if not exists patients_coherence_key
  on public.patients (id, clinic_id, module_id);

-- ------------------------------------------------------------- modelos ----
create table if not exists public.clinical_note_templates (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  module_id uuid not null references public.clinic_modules(id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 80),
  body text not null default '' check (length(body) <= 20000),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinical_note_templates_module_fk
    foreign key (module_id, clinic_id) references public.clinic_modules(id, clinic_id)
);
create index if not exists clinical_note_templates_module_idx
  on public.clinical_note_templates (clinic_id, module_id, active);

grant all on public.clinical_note_templates to service_role;
alter table public.clinical_note_templates enable row level security;
-- sem policies: todo acesso passa pelas RPC abaixo

drop trigger if exists set_updated_at_clinical_note_templates on public.clinical_note_templates;
create trigger set_updated_at_clinical_note_templates before update on public.clinical_note_templates
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------ evoluções ---
create table if not exists public.clinical_notes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  module_id uuid not null,
  patient_id uuid not null,
  appointment_id uuid,
  kind text not null default 'evolucao' check (kind in ('evolucao','adendo')),
  parent_note_id uuid,
  parent_kind text generated always as (case when parent_note_id is null then null else 'evolucao' end) stored,
  title text check (title is null or (btrim(title) <> '' and length(title) <= 120)),
  content text not null check (btrim(content) <> '' and length(content) <= 20000),
  clinical_date date not null,
  request_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint clinical_notes_patient_fk
    foreign key (patient_id, clinic_id, module_id) references public.patients(id, clinic_id, module_id),
  constraint clinical_notes_appointment_fk
    foreign key (appointment_id, clinic_id, module_id, patient_id)
      references public.appointments(id, clinic_id, module_id, patient_id),
  constraint clinical_notes_kind_shape check (
    (kind = 'evolucao' and parent_note_id is null) or (kind = 'adendo' and parent_note_id is not null)
  )
);

create unique index if not exists clinical_notes_kind_key on public.clinical_notes (id, kind);
alter table public.clinical_notes drop constraint if exists clinical_notes_parent_fk;
alter table public.clinical_notes add constraint clinical_notes_parent_fk
  foreign key (parent_note_id, parent_kind) references public.clinical_notes(id, kind);

create unique index if not exists clinical_notes_request_key
  on public.clinical_notes (clinic_id, request_id) where request_id is not null;
create index if not exists clinical_notes_patient_idx
  on public.clinical_notes (patient_id, clinical_date desc, created_at desc);
create index if not exists clinical_notes_parent_idx on public.clinical_notes (parent_note_id);

grant all on public.clinical_notes to service_role;
alter table public.clinical_notes enable row level security;
-- sem policies: leitura e escrita apenas pelas RPC abaixo

-- imutabilidade absoluta (inclusive owner/admin)
create or replace function public.forbid_clinical_note_change()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'Evolução clínica não pode ser alterada nem excluída';
end $$;
drop trigger if exists clinical_notes_immutable on public.clinical_notes;
create trigger clinical_notes_immutable before update or delete on public.clinical_notes
for each row execute function public.forbid_clinical_note_change();

-- --------------------------------------------------------- acesso -------
create or replace function public.can_see_clinical_patient(_clinic_id uuid, _module_id uuid, _patient_id uuid)
returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare _role text; _prof uuid;
begin
  if not public.has_module_perm(_clinic_id, _module_id, 'prontuario.ver') then return false; end if;
  _role := public.clinic_role_of(_clinic_id);
  _prof := public.member_professional_id(_clinic_id);
  if _role = 'professional' or _prof is not null then
    return _prof is not null
       and exists (select 1 from public.appointments a
                    where a.patient_id = _patient_id and a.professional_id = _prof);
  end if;
  return true;
end $$;
revoke all on function public.can_see_clinical_patient(uuid, uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------- RPCs -------
create or replace function public.save_clinical_note(
  _patient_id uuid, _content text, _clinical_date date default null,
  _title text default null, _appointment_id uuid default null, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _p public.patients%rowtype; _a public.appointments%rowtype; _id uuid; _c text; _t text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  _c := btrim(coalesce(_content, ''));
  if _c = '' then raise exception 'A evolução precisa de texto'; end if;
  if length(_c) > 20000 then raise exception 'Texto acima do limite permitido'; end if;
  _t := nullif(btrim(coalesce(_title, '')), '');
  if _t is not null and length(_t) > 120 then raise exception 'Título acima do limite permitido'; end if;

  select * into _p from public.patients where id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  if not public.has_module_perm(_p.clinic_id, _p.module_id, 'prontuario.evoluir') then
    raise exception 'Sem permissão para registrar evolução neste módulo';
  end if;

  if _appointment_id is not null then
    select * into _a from public.appointments where id = _appointment_id;
    if _a.id is null or _a.clinic_id <> _p.clinic_id or _a.module_id <> _p.module_id
       or _a.patient_id <> _p.id then
      raise exception 'Atendimento não corresponde a este paciente';
    end if;
    if not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
      raise exception 'Atendimento não corresponde a este paciente';
    end if;
  end if;

  if _request_id is not null then
    select id into _id from public.clinical_notes
     where clinic_id = _p.clinic_id and request_id = _request_id;
    if _id is not null then return _id; end if;
  end if;

  insert into public.clinical_notes
    (clinic_id, module_id, patient_id, appointment_id, kind, title, content, clinical_date, request_id, created_by)
  values (_p.clinic_id, _p.module_id, _p.id, _appointment_id, 'evolucao', _t, _c,
          coalesce(_clinical_date, (now() at time zone public.clinic_timezone(_p.clinic_id))::date),
          _request_id, auth.uid())
  on conflict (clinic_id, request_id) do nothing
  returning id into _id;

  if _id is null then
    select id into _id from public.clinical_notes
     where clinic_id = _p.clinic_id and request_id = _request_id;
  end if;
  return _id;
end $$;
revoke all on function public.save_clinical_note(uuid, text, date, text, uuid, uuid) from public, anon;
grant execute on function public.save_clinical_note(uuid, text, date, text, uuid, uuid) to authenticated;

create or replace function public.add_clinical_note_addendum(
  _note_id uuid, _content text, _request_id uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _n public.clinical_notes%rowtype; _id uuid; _c text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  _c := btrim(coalesce(_content, ''));
  if _c = '' then raise exception 'O adendo precisa de texto'; end if;
  if length(_c) > 20000 then raise exception 'Texto acima do limite permitido'; end if;

  select * into _n from public.clinical_notes where id = _note_id;
  if _n.id is null or not public.can_see_clinical_patient(_n.clinic_id, _n.module_id, _n.patient_id) then
    raise exception 'Registro não encontrado';
  end if;
  if _n.kind <> 'evolucao' then raise exception 'O adendo deve apontar para a evolução original'; end if;
  if not public.has_module_perm(_n.clinic_id, _n.module_id, 'prontuario.evoluir') then
    raise exception 'Sem permissão para registrar evolução neste módulo';
  end if;

  if _request_id is not null then
    select id into _id from public.clinical_notes
     where clinic_id = _n.clinic_id and request_id = _request_id;
    if _id is not null then return _id; end if;
  end if;

  insert into public.clinical_notes
    (clinic_id, module_id, patient_id, appointment_id, kind, parent_note_id, content, clinical_date, request_id, created_by)
  values (_n.clinic_id, _n.module_id, _n.patient_id, _n.appointment_id, 'adendo', _n.id, _c,
          (now() at time zone public.clinic_timezone(_n.clinic_id))::date, _request_id, auth.uid())
  on conflict (clinic_id, request_id) do nothing
  returning id into _id;

  if _id is null then
    select id into _id from public.clinical_notes
     where clinic_id = _n.clinic_id and request_id = _request_id;
  end if;
  return _id;
end $$;
revoke all on function public.add_clinical_note_addendum(uuid, text, uuid) from public, anon;
grant execute on function public.add_clinical_note_addendum(uuid, text, uuid) to authenticated;

create or replace function public.list_clinical_notes(
  _patient_id uuid, _limit integer default 20, _offset integer default 0)
returns table(
  id uuid, kind text, parent_note_id uuid, title text, content text,
  clinical_date date, appointment_id uuid, appointment_starts_at timestamptz,
  author_email text, created_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path to 'public' as $$
declare _p public.patients%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _p from public.patients where id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;

  return query
  with raiz as (
    select n.*, count(*) over () as total
      from public.clinical_notes n
     where n.patient_id = _p.id and n.kind = 'evolucao'
     order by n.clinical_date desc, n.created_at desc
     limit greatest(1, least(coalesce(_limit, 20), 50)) offset greatest(0, coalesce(_offset, 0))
  )
  select x.id, x.kind, x.parent_note_id, x.title, x.content, x.clinical_date,
         x.appointment_id, a.starts_at,
         (select u.email from auth.users u where u.id = x.created_by),
         x.created_at, x.total
    from (
      select r.id, r.kind, r.parent_note_id, r.title, r.content, r.clinical_date,
             r.appointment_id, r.created_by, r.created_at, r.total,
             r.clinical_date as ord_date, r.created_at as ord_time, 0 as ord_lvl
        from raiz r
      union all
      select c.id, c.kind, c.parent_note_id, c.title, c.content, c.clinical_date,
             c.appointment_id, c.created_by, c.created_at, r.total,
             r.clinical_date, r.created_at, 1
        from public.clinical_notes c join raiz r on c.parent_note_id = r.id
    ) x
    left join public.appointments a on a.id = x.appointment_id
   order by x.ord_date desc, x.ord_time desc, x.ord_lvl, x.created_at;
end $$;
revoke all on function public.list_clinical_notes(uuid, integer, integer) from public, anon;
grant execute on function public.list_clinical_notes(uuid, integer, integer) to authenticated;

create or replace function public.list_note_templates(
  _clinic_id uuid, _module_id uuid, _only_active boolean default true)
returns table(id uuid, name text, body text, active boolean)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not (public.has_module_perm(_clinic_id, _module_id, 'prontuario.evoluir')
       or public.has_module_perm(_clinic_id, _module_id, 'prontuario.modelos_gerenciar')) then
    raise exception 'Sem permissão para ver os modelos deste módulo';
  end if;
  return query
    select t.id, t.name, t.body, t.active
      from public.clinical_note_templates t
     where t.clinic_id = _clinic_id and t.module_id = _module_id
       and (not coalesce(_only_active, true) or t.active)
     order by t.active desc, t.name;
end $$;
revoke all on function public.list_note_templates(uuid, uuid, boolean) from public, anon;
grant execute on function public.list_note_templates(uuid, uuid, boolean) to authenticated;

create or replace function public.save_note_template(
  _clinic_id uuid, _module_id uuid, _name text, _body text default null,
  _template_id uuid default null, _active boolean default true)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _id uuid; _n text; _b text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'prontuario.modelos_gerenciar') then
    raise exception 'Sem permissão para gerenciar modelos neste módulo';
  end if;
  _n := btrim(coalesce(_name, ''));
  if _n = '' then raise exception 'O modelo precisa de um nome'; end if;
  if length(_n) > 80 then raise exception 'Nome acima do limite permitido'; end if;
  _b := coalesce(_body, '');
  if length(_b) > 20000 then raise exception 'Texto-base acima do limite permitido'; end if;

  if _template_id is null then
    insert into public.clinical_note_templates (clinic_id, module_id, name, body, active, created_by)
    values (_clinic_id, _module_id, _n, _b, coalesce(_active, true), auth.uid())
    returning id into _id;
    return _id;
  end if;

  update public.clinical_note_templates
     set name = _n, body = _b, active = coalesce(_active, active)
   where id = _template_id and clinic_id = _clinic_id and module_id = _module_id
  returning id into _id;
  if _id is null then raise exception 'Modelo não encontrado'; end if;
  return _id;
end $$;
revoke all on function public.save_note_template(uuid, uuid, text, text, uuid, boolean) from public, anon;
grant execute on function public.save_note_template(uuid, uuid, text, text, uuid, boolean) to authenticated;

-- --------------------------- concessões idempotentes ----------------------
insert into public.clinic_member_permissions (clinic_id, member_id, permission)
select m.clinic_id, m.id, p.permission
  from public.clinic_members m
 cross join (values ('prontuario.ver'::public.app_permission),
                    ('prontuario.evoluir'::public.app_permission),
                    ('prontuario.modelos_gerenciar'::public.app_permission)) as p(permission)
 where m.active and m.role in ('owner','admin')
on conflict do nothing;