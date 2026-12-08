create or replace function public.list_clinical_notes(_patient_id uuid, _limit integer default 20, _offset integer default 0)
returns table(id uuid, kind text, parent_note_id uuid, title text, content text, clinical_date date,
              appointment_id uuid, appointment_starts_at timestamp with time zone, author_email text,
              created_at timestamp with time zone, total_count bigint)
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
     where n.patient_id = _p.id and n.kind = 'evolucao'
     order by n.clinical_date desc, n.created_at desc
     limit greatest(1, least(coalesce(_limit, 20), 50)) offset greatest(0, coalesce(_offset, 0))
  )
  select x.id, x.kind, x.parent_note_id, x.title, x.content, x.clinical_date,
         x.appointment_id, a.starts_at,
         (select u.email::text from auth.users u where u.id = x.created_by),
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
end $function$;

revoke all on function public.list_clinical_notes(uuid, integer, integer) from public, anon;
grant execute on function public.list_clinical_notes(uuid, integer, integer) to authenticated;