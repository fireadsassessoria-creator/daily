create or replace function public.set_appointment_notes(_appointment_id uuid, _notes text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _a public.appointments%rowtype;
  _novo text := nullif(btrim(coalesce(_notes, '')), '');
begin
  if auth.uid() is null then raise exception 'Sessão inválida'; end if;

  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null then raise exception 'Agendamento não encontrado'; end if;

  if not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Sem acesso a este agendamento';
  end if;

  if not (public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.editar')
          or public.has_module_perm(_a.clinic_id, _a.module_id, 'agenda.criar')) then
    raise exception 'Sem permissão para alterar a observação deste agendamento';
  end if;

  if _novo is not distinct from _a.notes then return; end if;

  update public.appointments
     set notes = _novo, updated_at = now()
   where id = _appointment_id;

  insert into public.appointment_events(clinic_id, appointment_id, action, actor, detail)
  values (_a.clinic_id, _appointment_id, 'observacao.atualizada', auth.uid(), _novo);
end;
$$;

revoke all on function public.set_appointment_notes(uuid, text) from public, anon;
grant execute on function public.set_appointment_notes(uuid, text) to authenticated;