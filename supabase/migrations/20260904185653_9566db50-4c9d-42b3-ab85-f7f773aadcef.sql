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
  on conflict (clinic_id, request_id) where request_id is not null do nothing
  returning id into _id;

  if _id is null then
    select id into _id from public.clinical_notes
     where clinic_id = _p.clinic_id and request_id = _request_id;
  end if;
  return _id;
end $$;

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
  on conflict (clinic_id, request_id) where request_id is not null do nothing
  returning id into _id;

  if _id is null then
    select id into _id from public.clinical_notes
     where clinic_id = _n.clinic_id and request_id = _request_id;
  end if;
  return _id;
end $$;