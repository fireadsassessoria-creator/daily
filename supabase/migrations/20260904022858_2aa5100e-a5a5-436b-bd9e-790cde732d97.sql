-- 1) EXECUTE mínimo para as políticas de leitura funcionarem
grant execute on function public.can_see_patient(uuid) to authenticated;
grant execute on function public.can_see_appointment(uuid, uuid, uuid) to authenticated;
grant execute on function public.member_professional_id(uuid) to authenticated;
revoke execute on function public.can_see_patient(uuid) from anon, public;
revoke execute on function public.can_see_appointment(uuid, uuid, uuid) from anon, public;
revoke execute on function public.member_professional_id(uuid) from anon, public;

-- 2) Permissões novas da etapa 3A para membros existentes (idempotente)
insert into public.clinic_member_permissions (clinic_id, member_id, permission)
select m.clinic_id, m.id, p.perm
from public.clinic_members m
cross join lateral unnest(public.role_max_permissions(m.role)) as p(perm)
where m.active
  and m.role <> 'owner'
  and exists (select 1 from public.clinic_member_modules mm where mm.member_id = m.id)
  and p.perm in ('pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar',
                 'agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada',
                 'disponibilidade.gerenciar')
on conflict do nothing;

-- 3) Permissão por tipo de alteração em agendamentos
create or replace function public.validate_appointment()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.clinic_id is distinct from old.clinic_id
       or new.module_id is distinct from old.module_id
       or new.patient_id is distinct from old.patient_id then
      raise exception 'Não é permitido mover o agendamento para outra clínica, módulo ou paciente';
    end if;
    new.created_at := old.created_at;
    new.created_by := old.created_by;

    -- cancelamento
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

    -- chegada
    if new.arrived_at is distinct from old.arrived_at
       or (new.status is distinct from old.status and new.status = 'chegou') then
      if not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.chegada') then
        raise exception 'Sem permissão para registrar chegada neste módulo';
      end if;
    end if;

    -- situações ainda não disponíveis na interface
    if new.status is distinct from old.status
       and new.status not in ('agendado', 'chegou', 'cancelado') then
      raise exception 'Esta situação do agendamento ainda não está disponível';
    end if;

    -- remarcação e observação exigem agenda.editar
    if (new.starts_at is distinct from old.starts_at
        or new.ends_at is distinct from old.ends_at
        or new.professional_id is distinct from old.professional_id
        or new.notes is distinct from old.notes)
       and not public.has_module_perm(new.clinic_id, new.module_id, 'agenda.editar') then
      raise exception 'Sem permissão para editar agendamentos neste módulo';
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
end $function$;