-- ============================================================ 4B — ANAMNESE
create table public.anamnesis_templates (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  module_id uuid not null references public.clinic_modules(id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 80),
  questions jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint anamnesis_templates_module_fk foreign key (module_id, clinic_id)
    references public.clinic_modules(id, clinic_id)
);
create index anamnesis_templates_module_idx on public.anamnesis_templates(clinic_id, module_id, active);
alter table public.anamnesis_templates enable row level security;
create trigger set_updated_at_anamnesis_templates before update on public.anamnesis_templates
  for each row execute function public.set_updated_at();

create table public.anamnesis_responses (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  module_id uuid not null,
  patient_id uuid not null,
  template_id uuid references public.anamnesis_templates(id) on delete set null,
  snapshot jsonb not null,
  answers jsonb not null,
  clinical_date date not null,
  request_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint anamnesis_responses_patient_fk foreign key (patient_id, clinic_id, module_id)
    references public.patients(id, clinic_id, module_id)
);
create unique index anamnesis_responses_request_key on public.anamnesis_responses(clinic_id, request_id);
create index anamnesis_responses_patient_idx on public.anamnesis_responses(patient_id, clinical_date desc, created_at desc);
alter table public.anamnesis_responses enable row level security;
create trigger anamnesis_responses_immutable before update or delete on public.anamnesis_responses
  for each row execute function public.forbid_clinical_note_change();

-- ============================================================ 4B — ANEXOS
create table public.clinical_attachments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  module_id uuid not null,
  patient_id uuid not null,
  category text not null check (category in ('documento','exame','foto','outro')),
  display_name text not null check (btrim(display_name) <> '' and length(display_name) <= 160),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  status text not null default 'pendente' check (status in ('pendente','pronto')),
  request_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint clinical_attachments_patient_fk foreign key (patient_id, clinic_id, module_id)
    references public.patients(id, clinic_id, module_id)
);
create unique index clinical_attachments_request_key on public.clinical_attachments(clinic_id, request_id);
create index clinical_attachments_patient_idx on public.clinical_attachments(patient_id, created_at desc);
alter table public.clinical_attachments enable row level security;

create or replace function public.guard_attachment_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Anexos clínicos não podem ser excluídos';
  end if;
  if coalesce(current_setting('app.attachment_finalize', true), '') <> 'on' then
    raise exception 'Anexos clínicos não podem ser alterados';
  end if;
  if new.id <> old.id or new.clinic_id <> old.clinic_id or new.module_id <> old.module_id
     or new.patient_id <> old.patient_id or new.storage_path <> old.storage_path
     or new.mime_type <> old.mime_type or new.created_by <> old.created_by then
    raise exception 'Anexos clínicos não podem ser alterados';
  end if;
  return new;
end $$;

create trigger clinical_attachments_guard before update or delete on public.clinical_attachments
  for each row execute function public.guard_attachment_change();

-- ============================================================ RPCs anamnese
create or replace function public.list_anamnesis_templates(_clinic_id uuid, _module_id uuid, _only_active boolean default true)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not (public.has_module_perm(_clinic_id, _module_id, 'prontuario.evoluir')
       or public.has_module_perm(_clinic_id, _module_id, 'prontuario.modelos_gerenciar')) then
    raise exception 'Sem permissão para ver os modelos deste módulo';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'active', t.active, 'questions', t.questions)
                     order by t.active desc, t.name)
      from public.anamnesis_templates t
     where t.clinic_id = _clinic_id and t.module_id = _module_id
       and (not coalesce(_only_active, true) or t.active)), '[]'::jsonb);
end $$;

create or replace function public.normalize_anamnesis_questions(_q jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare _item jsonb; _out jsonb := '[]'::jsonb; _kind text; _label text; _opts jsonb;
begin
  if _q is null or jsonb_typeof(_q) <> 'array' then raise exception 'Perguntas inválidas'; end if;
  if jsonb_array_length(_q) > 60 then raise exception 'No máximo 60 perguntas por modelo'; end if;
  for _item in select value from jsonb_array_elements(_q) loop
    _kind := _item ->> 'kind';
    _label := btrim(coalesce(_item ->> 'label', ''));
    if _kind not in ('texto_curto','texto_longo','sim_nao','escolha_unica') then
      raise exception 'Tipo de pergunta inválido';
    end if;
    if _label = '' or length(_label) > 200 then raise exception 'Cada pergunta precisa de um enunciado de até 200 caracteres'; end if;
    _opts := '[]'::jsonb;
    if _kind = 'escolha_unica' then
      select coalesce(jsonb_agg(btrim(x)), '[]'::jsonb) into _opts
        from jsonb_array_elements_text(coalesce(_item -> 'options', '[]'::jsonb)) x
       where btrim(x) <> '';
      if jsonb_array_length(_opts) < 2 then raise exception 'Escolha única precisa de pelo menos duas opções'; end if;
      if jsonb_array_length(_opts) > 20 then raise exception 'No máximo 20 opções por pergunta'; end if;
    end if;
    _out := _out || jsonb_build_array(jsonb_build_object(
      'id', coalesce(nullif(_item ->> 'id',''), gen_random_uuid()::text),
      'label', _label, 'kind', _kind, 'options', _opts));
  end loop;
  return _out;
end $$;

create or replace function public.save_anamnesis_template(
  _clinic_id uuid, _module_id uuid, _name text, _questions jsonb,
  _template_id uuid default null, _active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; _n text := btrim(coalesce(_name,'')); _q jsonb;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if not public.has_module_perm(_clinic_id, _module_id, 'prontuario.modelos_gerenciar') then
    raise exception 'Sem permissão para gerenciar modelos neste módulo';
  end if;
  if _n = '' or length(_n) > 80 then raise exception 'Informe um nome de até 80 caracteres'; end if;
  _q := public.normalize_anamnesis_questions(coalesce(_questions, '[]'::jsonb));

  if _template_id is null then
    insert into public.anamnesis_templates(clinic_id, module_id, name, questions, active, created_by)
    values (_clinic_id, _module_id, _n, _q, coalesce(_active, true), auth.uid())
    returning id into _id;
  else
    update public.anamnesis_templates
       set name = _n, questions = _q, active = coalesce(_active, true)
     where id = _template_id and clinic_id = _clinic_id and module_id = _module_id
     returning id into _id;
    if _id is null then raise exception 'Modelo não encontrado'; end if;
  end if;
  return _id;
end $$;

create or replace function public.save_anamnesis_response(
  _patient_id uuid, _template_id uuid, _answers jsonb, _request_id uuid,
  _clinical_date date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _p public.patients%rowtype; _t public.anamnesis_templates%rowtype;
        _id uuid; _item jsonb; _kind text; _qid text; _val text; _clean jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Pedido inválido'; end if;
  select p.* into _p from public.patients p where p.id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  if not public.has_module_perm(_p.clinic_id, _p.module_id, 'prontuario.evoluir') then
    raise exception 'Sem permissão para registrar evolução neste módulo';
  end if;

  select id into _id from public.anamnesis_responses
   where clinic_id = _p.clinic_id and request_id = _request_id;
  if _id is not null then return _id; end if;

  select * into _t from public.anamnesis_templates
   where id = _template_id and clinic_id = _p.clinic_id and module_id = _p.module_id;
  if _t.id is null then raise exception 'Modelo não encontrado'; end if;

  if _answers is null or jsonb_typeof(_answers) <> 'object' then raise exception 'Respostas inválidas'; end if;

  for _item in select value from jsonb_array_elements(_t.questions) loop
    _qid := _item ->> 'id';
    _kind := _item ->> 'kind';
    _val := btrim(coalesce(_answers ->> _qid, ''));
    if _val = '' then continue; end if;
    if length(_val) > 5000 then raise exception 'Resposta acima do limite permitido'; end if;
    if _kind = 'sim_nao' and _val not in ('sim','nao') then raise exception 'Resposta inválida'; end if;
    if _kind = 'escolha_unica' and not (_item -> 'options' ? _val) then raise exception 'Resposta inválida'; end if;
    _clean := _clean || jsonb_build_object(_qid, _val);
  end loop;

  insert into public.anamnesis_responses(clinic_id, module_id, patient_id, template_id, snapshot, answers,
                                         clinical_date, request_id, created_by)
  values (_p.clinic_id, _p.module_id, _p.id, _t.id,
          jsonb_build_object('name', _t.name, 'questions', _t.questions), _clean,
          coalesce(_clinical_date, (now() at time zone public.clinic_timezone(_p.clinic_id))::date),
          _request_id, auth.uid())
  on conflict (clinic_id, request_id) do nothing
  returning id into _id;

  if _id is null then
    select id into _id from public.anamnesis_responses
     where clinic_id = _p.clinic_id and request_id = _request_id;
  end if;
  return _id;
end $$;

create or replace function public.list_anamnesis_responses(_patient_id uuid, _limit integer default 10, _offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _p public.patients%rowtype; _total bigint;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select p.* into _p from public.patients p where p.id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  select count(*) into _total from public.anamnesis_responses r where r.patient_id = _p.id;
  return jsonb_build_object('total', _total, 'items', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', x.id, 'clinicalDate', x.clinical_date, 'createdAt', x.created_at,
      'snapshot', x.snapshot, 'answers', x.answers,
      'authorEmail', (select u.email::text from auth.users u where u.id = x.created_by)) order by x.ord)
    from (
      select r.*, row_number() over (order by r.clinical_date desc, r.created_at desc) as ord
        from public.anamnesis_responses r
       where r.patient_id = _p.id
       order by r.clinical_date desc, r.created_at desc
       limit greatest(1, least(coalesce(_limit, 10), 50)) offset greatest(0, coalesce(_offset, 0))
    ) x), '[]'::jsonb));
end $$;

-- ============================================================ RPCs anexos
create or replace function public.reserve_clinical_attachment(
  _patient_id uuid, _category text, _display_name text, _mime_type text,
  _size_bytes integer, _request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _p public.patients%rowtype; _id uuid; _path text; _ext text; _name text := btrim(coalesce(_display_name,''));
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  if _request_id is null then raise exception 'Pedido inválido'; end if;
  select p.* into _p from public.patients p where p.id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  if not public.has_module_perm(_p.clinic_id, _p.module_id, 'prontuario.evoluir') then
    raise exception 'Sem permissão para anexar neste módulo';
  end if;

  select id, storage_path into _id, _path from public.clinical_attachments
   where clinic_id = _p.clinic_id and request_id = _request_id;
  if _id is not null then return jsonb_build_object('id', _id, 'path', _path); end if;

  if _category not in ('documento','exame','foto','outro') then raise exception 'Categoria inválida'; end if;
  if _name = '' or length(_name) > 160 then raise exception 'Informe um nome de até 160 caracteres'; end if;
  if _mime_type not in ('application/pdf','image/jpeg','image/png') then
    raise exception 'Somente PDF, JPG ou PNG são aceitos';
  end if;
  if _size_bytes is null or _size_bytes <= 0 or _size_bytes > 10485760 then
    raise exception 'O arquivo deve ter até 10 MB';
  end if;

  _ext := case _mime_type when 'application/pdf' then 'pdf' when 'image/png' then 'png' else 'jpg' end;
  _path := _p.clinic_id::text || '/' || encode(extensions.gen_random_bytes(16), 'hex') || '.' || _ext;

  insert into public.clinical_attachments(clinic_id, module_id, patient_id, category, display_name,
                                          storage_path, mime_type, size_bytes, status, request_id, created_by)
  values (_p.clinic_id, _p.module_id, _p.id, _category, _name, _path, _mime_type, _size_bytes,
          'pendente', _request_id, auth.uid())
  returning id into _id;

  return jsonb_build_object('id', _id, 'path', _path);
end $$;

create or replace function public.finalize_clinical_attachment(_attachment_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _a public.clinical_attachments%rowtype; _size bigint; _mime text;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.clinical_attachments where id = _attachment_id;
  if _a.id is null or _a.created_by <> auth.uid() then raise exception 'Anexo não encontrado'; end if;
  if not public.has_module_perm(_a.clinic_id, _a.module_id, 'prontuario.evoluir') then
    raise exception 'Sem permissão para anexar neste módulo';
  end if;
  if _a.status = 'pronto' then return; end if;

  select (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype' into _size, _mime
    from storage.objects o where o.bucket_id = 'prontuario' and o.name = _a.storage_path;
  if _size is null then raise exception 'O envio do arquivo não foi concluído'; end if;
  if _size > 10485760 then raise exception 'O arquivo deve ter até 10 MB'; end if;
  if _mime is not null and _mime not in ('application/pdf','image/jpeg','image/png') then
    raise exception 'Somente PDF, JPG ou PNG são aceitos';
  end if;

  perform set_config('app.attachment_finalize', 'on', true);
  update public.clinical_attachments set status = 'pronto', size_bytes = _size::int where id = _a.id;
  perform set_config('app.attachment_finalize', 'off', true);
end $$;

create or replace function public.list_clinical_attachments(_patient_id uuid, _category text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _p public.patients%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select p.* into _p from public.patients p where p.id = _patient_id;
  if _p.id is null or not public.can_see_clinical_patient(_p.clinic_id, _p.module_id, _p.id) then
    raise exception 'Paciente não encontrado';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'category', a.category, 'displayName', a.display_name,
      'mimeType', a.mime_type, 'sizeBytes', a.size_bytes, 'createdAt', a.created_at,
      'authorEmail', (select u.email::text from auth.users u where u.id = a.created_by))
      order by a.created_at desc)
      from public.clinical_attachments a
     where a.patient_id = _p.id and a.status = 'pronto'
       and (nullif(btrim(coalesce(_category,'')), '') is null or a.category = _category)), '[]'::jsonb);
end $$;

create or replace function public.authorize_attachment_download(_attachment_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare _a public.clinical_attachments%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;
  select * into _a from public.clinical_attachments where id = _attachment_id and status = 'pronto';
  if _a.id is null or not public.can_see_clinical_patient(_a.clinic_id, _a.module_id, _a.patient_id) then
    raise exception 'Anexo não encontrado';
  end if;
  return _a.storage_path;
end $$;

-- helper mínimo para as políticas do Storage (recebe apenas o caminho aleatório)
create or replace function public.attachment_object_readable(_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clinical_attachments a
                  where a.storage_path = _name
                    and public.can_see_clinical_patient(a.clinic_id, a.module_id, a.patient_id));
$$;

create or replace function public.attachment_object_writable(_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clinical_attachments a
                  where a.storage_path = _name
                    and a.status = 'pendente'
                    and a.created_by = auth.uid()
                    and public.has_module_perm(a.clinic_id, a.module_id, 'prontuario.evoluir'));
$$;

-- ============================================================ privilégios
revoke all on function public.normalize_anamnesis_questions(jsonb) from public, anon, authenticated;
revoke all on function public.guard_attachment_change() from public, anon, authenticated;

revoke all on function public.list_anamnesis_templates(uuid, uuid, boolean) from public, anon;
revoke all on function public.save_anamnesis_template(uuid, uuid, text, jsonb, uuid, boolean) from public, anon;
revoke all on function public.save_anamnesis_response(uuid, uuid, jsonb, uuid, date) from public, anon;
revoke all on function public.list_anamnesis_responses(uuid, integer, integer) from public, anon;
revoke all on function public.reserve_clinical_attachment(uuid, text, text, text, integer, uuid) from public, anon;
revoke all on function public.finalize_clinical_attachment(uuid) from public, anon;
revoke all on function public.list_clinical_attachments(uuid, text) from public, anon;
revoke all on function public.authorize_attachment_download(uuid) from public, anon;
revoke all on function public.attachment_object_readable(text) from public, anon;
revoke all on function public.attachment_object_writable(text) from public, anon;

grant execute on function public.list_anamnesis_templates(uuid, uuid, boolean) to authenticated;
grant execute on function public.save_anamnesis_template(uuid, uuid, text, jsonb, uuid, boolean) to authenticated;
grant execute on function public.save_anamnesis_response(uuid, uuid, jsonb, uuid, date) to authenticated;
grant execute on function public.list_anamnesis_responses(uuid, integer, integer) to authenticated;
grant execute on function public.reserve_clinical_attachment(uuid, text, text, text, integer, uuid) to authenticated;
grant execute on function public.finalize_clinical_attachment(uuid) to authenticated;
grant execute on function public.list_clinical_attachments(uuid, text) to authenticated;
grant execute on function public.authorize_attachment_download(uuid) to authenticated;
grant execute on function public.attachment_object_readable(text) to authenticated;
grant execute on function public.attachment_object_writable(text) to authenticated;