CREATE OR REPLACE FUNCTION public.role_max_permissions(_role text)
 RETURNS app_permission[] LANGUAGE sql IMMUTABLE SET search_path TO 'public'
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
      'modulo.ver','pacientes.ver','agenda.ver','agenda.criar','agenda.chegada',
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