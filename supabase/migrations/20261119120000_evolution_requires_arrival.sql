-- Prontuário: evolução só a partir de um atendimento com chegada registrada.
-- Registrar chegada passa a ser exclusivo da recepção (e de quem administra).
--
-- 1) save_clinical_note exige o atendimento, com chegada registrada e não
--    cancelado. Evoluções já gravadas, adendos e edições não mudam.
-- 2) A função "profissional" deixa de poder receber "agenda.chegada"
--    (teto em role_max_permissions; convites antigos já passam por esse teto
--    ao serem aceitos) e a permissão é retirada de quem é profissional hoje.

create or replace function public.save_clinical_note(_patient_id uuid, _content text, _clinical_date date DEFAULT NULL::date, _title text DEFAULT NULL::text, _appointment_id uuid DEFAULT NULL::uuid, _request_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if _appointment_id is null then
    raise exception 'A evolução deve ser registrada a partir do atendimento na Agenda, depois da chegada do paciente';
  end if;
  select * into _a from public.appointments where id = _appointment_id;
  if _a.id is null or _a.clinic_id <> _p.clinic_id or _a.module_id <> _p.module_id
     or _a.patient_id <> _p.id then
    raise exception 'Atendimento não corresponde a este paciente';
  end if;
  if not public.can_see_appointment(_a.clinic_id, _a.module_id, _a.professional_id) then
    raise exception 'Atendimento não corresponde a este paciente';
  end if;
  if _a.status = 'cancelado' then
    raise exception 'Atendimento cancelado não recebe evolução';
  end if;
  if _a.arrived_at is null then
    raise exception 'A recepção ainda não registrou a chegada do paciente neste atendimento';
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
end $function$;

create or replace function public.role_max_permissions(_role text)
 RETURNS app_permission[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case _role
    when 'owner' then enum_range(null::public.app_permission)
    when 'admin' then enum_range(null::public.app_permission)
    when 'reception' then array[
      'modulo.ver','pacientes.ver','pacientes.criar','pacientes.editar','pacientes.inativar',
      'agenda.ver','agenda.criar','agenda.editar','agenda.cancelar','agenda.chegada',
      'disponibilidade.gerenciar',
      'profissionais.ver','profissionais.criar','profissionais.editar','profissionais.inativar','profissionais.excluir',
      'prontuario.ver','prontuario.evoluir',
      'financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber',
      'orcamentos.ver','orcamentos.gerenciar',
      'financeiro.ver','financeiro.estornar','financeiro.cobranca_cancelar',
      'financeiro.lancamentos_gerenciar','financeiro.contas_pagar_gerenciar','financeiro.categorias_gerenciar',
      'planos.gerenciar'
    ]::public.app_permission[]
    when 'professional' then array[
      'modulo.ver','pacientes.ver','agenda.ver','agenda.criar',
      'prontuario.ver','prontuario.evoluir',
      'financeiro.atendimento_ver','financeiro.cobranca_gerenciar','financeiro.receber',
      'orcamentos.ver','orcamentos.gerenciar'
    ]::public.app_permission[]
    when 'finance' then array[
      'modulo.ver','agenda.ver','financeiro.atendimento_ver','financeiro.cobranca_gerenciar',
      'financeiro.receber','financeiro.ver','financeiro.estornar','financeiro.cobranca_cancelar',
      'financeiro.lancamentos_gerenciar','financeiro.contas_pagar_gerenciar','financeiro.categorias_gerenciar',
      'indicadores.ver','orcamentos.ver','orcamentos.aprovar','orcamentos.cancelar','planos.gerenciar'
    ]::public.app_permission[]
    else '{}'::public.app_permission[]
  end;
$function$;

delete from public.clinic_member_permissions p
 using public.clinic_members m
 where m.id = p.member_id and m.role = 'professional' and p.permission = 'agenda.chegada';
