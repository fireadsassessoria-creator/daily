create or replace function public.validate_appointment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.clinic_id is distinct from old.clinic_id
       or new.module_id is distinct from old.module_id
       or new.patient_id is distinct from old.patient_id then
      raise exception 'Não é permitido mover o agendamento para outra clínica, módulo ou paciente';
    end if;
    new.created_at := old.created_at;
    new.created_by := old.created_by;

    if new.status is distinct from old.status and new.status = 'cancelado' then
      if not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.cancelar') then
        raise exception 'Sem permissão para cancelar agendamentos neste módulo';
      end if;
    end if;
    if (new.cancelled_at is distinct from old.cancelled_at
        or new.cancelled_by is distinct from old.cancelled_by
        or new.cancel_reason is distinct from old.cancel_reason)
       and not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.cancelar') then
      raise exception 'Sem permissão para cancelar agendamentos neste módulo';
    end if;

    if new.arrived_at is distinct from old.arrived_at
       or (new.status is distinct from old.status and new.status = 'chegou') then
      if not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.chegada') then
        raise exception 'Sem permissão para registrar chegada neste módulo';
      end if;
    end if;

    if new.status is distinct from old.status
       and new.status not in ('agendado', 'chegou', 'cancelado') then
      raise exception 'Esta situação do agendamento ainda não está disponível';
    end if;

    -- remarcação exige agenda.editar
    if (new.starts_at is distinct from old.starts_at
        or new.ends_at is distinct from old.ends_at
        or new.professional_id is distinct from old.professional_id)
       and not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.editar') then
      raise exception 'Sem permissão para editar agendamentos neste módulo';
    end if;

    -- observação é anotação do atendimento: quem agenda também pode registrar
    if new.notes is distinct from old.notes
       and not (public.has_module_perm(new.clinic_id, new.module_id, 'agenda.editar')
                or public.has_module_perm(new.clinic_id, new.module_id, 'agenda.criar')) then
      raise exception 'Sem permissão para alterar a observação deste agendamento';
    end if;
  else
    new.created_by := coalesce(new.created_by, auth.uid());
    if coalesce(new.status, 'agendado') <> 'agendado' then
      raise exception 'Um novo agendamento só pode ser criado na situação agendado';
    end if;
    new.status := 'agendado';
    if new.arrived_at is not null or new.cancelled_at is not null
       or new.cancelled_by is not null or new.cancel_reason is not null then
      raise exception 'Um novo agendamento não pode nascer com chegada ou cancelamento';
    end if;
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
end
$$;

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

  -- o gatilho de histórico já registra a alteração da observação
  update public.appointments
     set notes = _novo, updated_at = now()
   where id = _appointment_id;
end
$$;

revoke all on function public.set_appointment_notes(uuid, text) from public, anon;
grant execute on function public.set_appointment_notes(uuid, text) to authenticated;