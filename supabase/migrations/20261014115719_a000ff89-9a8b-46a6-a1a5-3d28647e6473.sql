alter table public.clinical_notes
  add column if not exists updated_at timestamptz,
  add column if not exists updated_by uuid,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid;

create table if not exists public.clinical_note_history (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.clinical_notes(id),
  clinic_id uuid not null,
  module_id uuid not null,
  patient_id uuid not null,
  action text not null check (action in ('editado','excluido')),
  prev_title text,
  prev_content text not null,
  prev_clinical_date date not null,
  actor_id uuid not null,
  actor_name text,
  created_at timestamptz not null default now()
);
create index if not exists clinical_note_history_note_idx on public.clinical_note_history(note_id, created_at desc);
create index if not exists clinical_note_history_patient_idx on public.clinical_note_history(patient_id, created_at desc);
grant all on public.clinical_note_history to service_role;
alter table public.clinical_note_history enable row level security;

create or replace function public.forbid_clinical_note_history_change()
returns trigger language plpgsql set search_path to 'public' as $$
begin raise exception 'O histórico do prontuário não pode ser alterado'; end $$;
drop trigger if exists clinical_note_history_immutable on public.clinical_note_history;
create trigger clinical_note_history_immutable before update or delete on public.clinical_note_history
for each row execute function public.forbid_clinical_note_history_change();

-- evoluções: só alteráveis pelas RPCs abaixo (flag de transação); exclusão física sempre proibida
create or replace function public.guard_clinical_note_change()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('app.clinical_note_edit', true), '') = 'on'
     and new.id = old.id and new.clinic_id = old.clinic_id and new.module_id = old.module_id
     and new.patient_id = old.patient_id and new.kind = old.kind
     and new.created_by = old.created_by and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'Evolução clínica não pode ser alterada nem excluída';
end $$;
revoke all on function public.guard_clinical_note_change() from public, anon, authenticated;
drop trigger if exists clinical_notes_immutable on public.clinical_notes;
create trigger clinical_notes_immutable before update or delete on public.clinical_notes
for each row execute function public.guard_clinical_note_change();

create or replace function public.clinical_note_can_manage(_n public.clinical_notes)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.can_see_clinical_patient(_n.clinic_id, _n.module_id, _n.patient_id)
     and public.has_module_perm(_n.clinic_id, _n.module_id, 'prontuario.evoluir')
     and (_n.created_by = auth.uid() or public.clinic_role_of(_n.clinic_id) in ('owner','admin'));
$$;
revoke all on function public.clinical_note_can_manage(public.clinical_notes) from public, anon;
grant execute on function public.clinical_note_can_manage(public.clinical_notes) to authenticated;

create or replace function public.edit_clinical_note(
  _note_id uuid, _content text, _title text default null, _clinical_date date default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _n public.clinical_notes%rowtype; _c text; _t text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  _c := btrim(coalesce(_content, ''));
  _t := nullif(btrim(coalesce(_title, '')), '');
  if _c = '' then raise exception 'A evolução precisa de texto'; end if;
  if length(_c) > 20000 then raise exception 'Texto acima do limite permitido'; end if;
  select * into _n from public.clinical_notes where id = _note_id for update;
  if _n.id is null or _n.deleted_at is not null
     or not public.can_see_clinical_patient(_n.clinic_id, _n.module_id, _n.patient_id) then
    raise exception 'Registro não encontrado';
  end if;
  if not public.clinical_note_can_manage(_n) then
    raise exception 'Sem permissão: somente o autor, o proprietário ou o administrador podem editar este registro';
  end if;
  if _n.kind = 'adendo' then _t := null; end if;
  if _c = _n.content and _t is not distinct from _n.title
     and coalesce(_clinical_date, _n.clinical_date) = _n.clinical_date then return; end if;
  insert into public.clinical_note_history(note_id, clinic_id, module_id, patient_id, action,
    prev_title, prev_content, prev_clinical_date, actor_id, actor_name)
  values (_n.id, _n.clinic_id, _n.module_id, _n.patient_id, 'editado',
    _n.title, _n.content, _n.clinical_date, auth.uid(),
    coalesce(public.user_display_name(auth.uid()), (select email::text from auth.users where id = auth.uid())));
  perform set_config('app.clinical_note_edit', 'on', true);
  update public.clinical_notes set content = _c, title = _t,
    clinical_date = coalesce(_clinical_date, clinical_date), updated_at = now(), updated_by = auth.uid()
   where id = _n.id;
  perform set_config('app.clinical_note_edit', '', true);
end $$;
revoke all on function public.edit_clinical_note(uuid, text, text, date) from public, anon;
grant execute on function public.edit_clinical_note(uuid, text, text, date) to authenticated;

create or replace function public.delete_clinical_note(_note_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare _n public.clinical_notes%rowtype; _actor text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _n from public.clinical_notes where id = _note_id for update;
  if _n.id is null or _n.deleted_at is not null
     or not public.can_see_clinical_patient(_n.clinic_id, _n.module_id, _n.patient_id) then
    raise exception 'Registro não encontrado';
  end if;
  if not public.clinical_note_can_manage(_n) then
    raise exception 'Sem permissão: somente o autor, o proprietário ou o administrador podem excluir este registro';
  end if;
  _actor := coalesce(public.user_display_name(auth.uid()), (select email::text from auth.users where id = auth.uid()));
  perform set_config('app.clinical_note_edit', 'on', true);
  -- exclui a evolução e seus adendos (exclusão lógica; conteúdo preservado no histórico)
  insert into public.clinical_note_history(note_id, clinic_id, module_id, patient_id, action,
    prev_title, prev_content, prev_clinical_date, actor_id, actor_name)
  select c.id, c.clinic_id, c.module_id, c.patient_id, 'excluido', c.title, c.content, c.clinical_date, auth.uid(), _actor
    from public.clinical_notes c
   where (c.id = _n.id or c.parent_note_id = _n.id) and c.deleted_at is null;
  update public.clinical_notes set deleted_at = now(), deleted_by = auth.uid()
   where (id = _n.id or parent_note_id = _n.id) and deleted_at is null;
  perform set_config('app.clinical_note_edit', '', true);
end $$;
revoke all on function public.delete_clinical_note(uuid) from public, anon;
grant execute on function public.delete_clinical_note(uuid) to authenticated;

drop function if exists public.list_clinical_notes(uuid, integer, integer);
create function public.list_clinical_notes(_patient_id uuid, _limit integer default 20, _offset integer default 0)
returns table(id uuid, kind text, parent_note_id uuid, title text, content text, clinical_date date,
              appointment_id uuid, appointment_starts_at timestamptz, author_email text,
              created_at timestamptz, total_count bigint, author_name text,
              updated_at timestamptz, updated_by_name text, can_manage boolean)
language plpgsql stable security definer set search_path to 'public' as $function$
declare _p public.patients%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select p.* into _p from public.patients p where p.id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  return query
  with raiz as (
    select n.*, count(*) over () as total
      from public.clinical_notes n
     where n.patient_id = _p.id and n.kind = 'evolucao' and n.deleted_at is null
     order by n.clinical_date desc, n.created_at desc
     limit greatest(1, least(coalesce(_limit, 20), 50)) offset greatest(0, coalesce(_offset, 0))
  ), todos as (
    select r.*, r.clinical_date as ord_date, r.created_at as ord_time, 0 as ord_lvl from raiz r
    union all
    select c.*, r.total, r.clinical_date, r.created_at, 1
      from public.clinical_notes c join raiz r on c.parent_note_id = r.id
     where c.deleted_at is null
  )
  select x.id, x.kind, x.parent_note_id, x.title, x.content, x.clinical_date,
         x.appointment_id, a.starts_at,
         (select u.email::text from auth.users u where u.id = x.created_by),
         x.created_at, x.total,
         public.user_display_name(x.created_by),
         x.updated_at,
         case when x.updated_by is null then null else coalesce(public.user_display_name(x.updated_by),
           (select u.email::text from auth.users u where u.id = x.updated_by)) end,
         (x.created_by = auth.uid() or public.clinic_role_of(x.clinic_id) in ('owner','admin'))
           and public.has_module_perm(x.clinic_id, x.module_id, 'prontuario.evoluir')
    from todos x
    left join public.appointments a on a.id = x.appointment_id
   order by x.ord_date desc, x.ord_time desc, x.ord_lvl, x.created_at;
end $function$;
revoke all on function public.list_clinical_notes(uuid, integer, integer) from public, anon;
grant execute on function public.list_clinical_notes(uuid, integer, integer) to authenticated;

create or replace function public.list_clinical_note_history(_patient_id uuid)
returns table(note_id uuid, action text, prev_title text, prev_content text, prev_clinical_date date,
              actor_name text, created_at timestamptz)
language plpgsql stable security definer set search_path to 'public' as $$
declare _p public.patients%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select p.* into _p from public.patients p where p.id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  return query
  select h.note_id, h.action, h.prev_title, h.prev_content, h.prev_clinical_date, h.actor_name, h.created_at
    from public.clinical_note_history h
   where h.patient_id = _p.id and h.clinic_id = _p.clinic_id and h.module_id = _p.module_id
   order by h.created_at desc limit 200;
end $$;
revoke all on function public.list_clinical_note_history(uuid) from public, anon;
grant execute on function public.list_clinical_note_history(uuid) to authenticated;