/**
 * Etapa 2B.1 — funções fixas de acesso da clínica.
 * A checagem real acontece no banco (RLS + RPC). O que está aqui serve para
 * navegação e para esconder ações que a pessoa não pode executar.
 */

export const CLINIC_ROLES = ["owner", "admin", "reception", "professional", "finance"] as const;

export type ClinicRole = (typeof CLINIC_ROLES)[number];

/** Funções que podem ser convidadas (proprietário não é convidável). */
export const INVITABLE_ROLES: ClinicRole[] = ["admin", "reception", "professional", "finance"];

export const ROLE_LABEL: Record<ClinicRole, string> = {
  owner: "Proprietário",
  admin: "Administrador da clínica",
  reception: "Recepção",
  professional: "Profissional",
  finance: "Financeiro",
};

export const ROLE_DESCRIPTION: Record<ClinicRole, string> = {
  owner: "Controle total da própria clínica, inclusive equipe e convites.",
  admin: "Configurações e equipe; não altera nem remove o proprietário.",
  reception: "Agenda, pacientes, profissionais e financeiro do atendimento.",
  professional: "Agenda, prontuário, valores do atendimento e orçamentos.",
  finance: "Financeiro e indicadores.",
};

export type AppArea =
  | "agenda"
  | "pacientes"
  | "financeiro"
  | "profissionais"
  | "indicadores"
  | "configuracoes"
  | "equipe";

/** Matriz de navegação por função (a segurança real está no banco). */
export const AREA_ROLES: Record<AppArea, ClinicRole[]> = {
  agenda: ["owner", "admin", "reception", "professional", "finance"],
  pacientes: ["owner", "admin", "reception", "professional"],
  financeiro: ["owner", "admin", "finance"],
  profissionais: ["owner", "admin", "reception"],
  indicadores: ["owner", "admin", "finance"],
  configuracoes: ["owner", "admin"],
  equipe: ["owner", "admin"],
};

export function canAccess(area: AppArea, role: ClinicRole | null, permissions: readonly string[] = []): boolean {
  if (!role) return false;
  if (AREA_ROLES[area].includes(role)) return true;
  // Recepção com acesso adicional ao Financeiro (concedido pessoa a pessoa).
  return area === "financeiro" && role === "reception" && permissions.includes("financeiro.ver");
}

export function isClinicRole(value: string | null | undefined): value is ClinicRole {
  return !!value && (CLINIC_ROLES as readonly string[]).includes(value);
}

export function roleLabel(value: string | null | undefined): string {
  return isClinicRole(value) ? ROLE_LABEL[value] : "—";
}

/* =========================================================================
 * Etapa 2B.2 — permissões das ações que já existem.
 * A checagem real é do banco (RLS + RPC). Aqui só rotulamos e escondemos.
 * ========================================================================= */

export const PERMISSIONS = [
  // Ações da clínica inteira
  { value: "clinica.editar", scope: "clinica", label: "Editar dados da clínica" },
  { value: "modulos.criar", scope: "clinica", label: "Criar módulos" },
  { value: "equipe.gerenciar", scope: "clinica", label: "Gerenciar equipe e convites" },
  { value: "historico.ver", scope: "clinica", label: "Consultar histórico de acessos" },
  // Ações dentro dos módulos autorizados
  { value: "modulo.ver", scope: "modulo", label: "Ver o módulo" },
  { value: "modulos.editar", scope: "modulo", label: "Editar nome e cor do módulo" },
  { value: "modulos.inativar", scope: "modulo", label: "Inativar ou reativar o módulo" },
  { value: "modulos.excluir", scope: "modulo", label: "Excluir o módulo" },
  { value: "especialidades.criar", scope: "modulo", label: "Cadastrar especialidades" },
  { value: "especialidades.editar", scope: "modulo", label: "Editar especialidades" },
  { value: "especialidades.excluir", scope: "modulo", label: "Excluir especialidades" },
  { value: "profissionais.ver", scope: "modulo", label: "Ver profissionais" },
  { value: "profissionais.criar", scope: "modulo", label: "Cadastrar profissionais" },
  { value: "profissionais.editar", scope: "modulo", label: "Editar profissionais" },
  { value: "profissionais.inativar", scope: "modulo", label: "Inativar ou reativar profissionais" },
  { value: "profissionais.excluir", scope: "modulo", label: "Excluir profissionais" },
  // Etapa 3A — pacientes e agenda
  { value: "pacientes.ver", scope: "modulo", label: "Ver pacientes" },
  { value: "pacientes.criar", scope: "modulo", label: "Cadastrar pacientes" },
  { value: "pacientes.editar", scope: "modulo", label: "Editar pacientes" },
  { value: "pacientes.inativar", scope: "modulo", label: "Inativar ou reativar pacientes" },
  { value: "agenda.ver", scope: "modulo", label: "Ver a agenda" },
  { value: "agenda.criar", scope: "modulo", label: "Agendar" },
  { value: "agenda.editar", scope: "modulo", label: "Remarcar e editar agendamentos" },
  { value: "agenda.cancelar", scope: "modulo", label: "Cancelar agendamentos" },
  { value: "agenda.chegada", scope: "modulo", label: "Registrar chegada do paciente" },
  { value: "disponibilidade.gerenciar", scope: "modulo", label: "Gerenciar disponibilidade e bloqueios" },
  // Etapa 3B — financeiro do atendimento
  { value: "financeiro.atendimento_ver", scope: "modulo", label: "Ver valores do atendimento" },
  { value: "financeiro.cobranca_gerenciar", scope: "modulo", label: "Definir e editar a cobrança do atendimento" },
  { value: "financeiro.receber", scope: "modulo", label: "Registrar recebimento" },
  { value: "financeiro.estornar", scope: "modulo", label: "Estornar recebimento" },
  { value: "financeiro.cobranca_cancelar", scope: "modulo", label: "Cancelar cobrança" },
  { value: "financeiro.ver", scope: "modulo", label: "Ver a lista geral do financeiro" },
  // Etapa 4A — prontuário
  { value: "prontuario.ver", scope: "modulo", label: "Ver o prontuário" },
  { value: "prontuario.evoluir", scope: "modulo", label: "Registrar evolução e adendos" },
  { value: "prontuario.modelos_gerenciar", scope: "modulo", label: "Gerenciar modelos de evolução" },
  // Etapa 5A — financeiro da clínica
  { value: "financeiro.lancamentos_gerenciar", scope: "modulo", label: "Gerenciar lançamentos financeiros" },
  { value: "financeiro.contas_pagar_gerenciar", scope: "modulo", label: "Gerenciar contas a pagar" },
  { value: "financeiro.categorias_gerenciar", scope: "modulo", label: "Gerenciar categorias financeiras" },
  // Etapa 5B — indicadores
  { value: "indicadores.ver", scope: "modulo", label: "Ver indicadores e relatórios" },
  // Etapa 6A — orçamentos e planos
  { value: "orcamentos.ver", scope: "modulo", label: "Ver orçamentos" },
  { value: "orcamentos.gerenciar", scope: "modulo", label: "Criar e editar orçamentos" },
  { value: "orcamentos.aprovar", scope: "modulo", label: "Aprovar orçamentos e gerar parcelas" },
  { value: "orcamentos.cancelar", scope: "modulo", label: "Cancelar orçamentos" },
  { value: "planos.gerenciar", scope: "modulo", label: "Gerenciar planos e convênios" },
] as const;



export type Permission = (typeof PERMISSIONS)[number]["value"];

export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.value);

export const CLINIC_PERMISSIONS = PERMISSIONS.filter((p) => p.scope === "clinica");
export const MODULE_PERMISSIONS = PERMISSIONS.filter((p) => p.scope === "modulo");

export function permissionLabel(value: string): string {
  return PERMISSIONS.find((p) => p.value === value)?.label ?? value;
}

/** Acesso adicional ao Financeiro que pode ser liberado para a Recepção. */
export const RECEPTION_FINANCE_EXTRA: Permission[] = [
  "financeiro.ver",
  "financeiro.estornar",
  "financeiro.cobranca_cancelar",
  "financeiro.lancamentos_gerenciar",
  "financeiro.contas_pagar_gerenciar",
  "financeiro.categorias_gerenciar",
  "planos.gerenciar",
];

/** Teto por função: espelha role_max_permissions() no banco. */
export function roleMaxPermissions(role: ClinicRole | string): Permission[] {
  if (role === "owner" || role === "admin") return ALL_PERMISSIONS;
  if (role === "reception")
    return [
      "modulo.ver",
      "pacientes.ver",
      "pacientes.criar",
      "pacientes.editar",
      "pacientes.inativar",
      "agenda.ver",
      "agenda.criar",
      "agenda.editar",
      "agenda.cancelar",
      "agenda.chegada",
      "disponibilidade.gerenciar",
      "profissionais.ver",
      "profissionais.criar",
      "profissionais.editar",
      "profissionais.inativar",
      "profissionais.excluir",
      "prontuario.ver",
      "prontuario.evoluir",
      "financeiro.atendimento_ver",
      "financeiro.cobranca_gerenciar",
      "financeiro.receber",
      "orcamentos.ver",
      "orcamentos.gerenciar",
      ...RECEPTION_FINANCE_EXTRA,
    ];
  if (role === "professional")
    return [
      "modulo.ver",
      "pacientes.ver",
      "agenda.ver",
      "agenda.criar",
      "prontuario.ver",
      "prontuario.evoluir",
      "financeiro.atendimento_ver",
      "financeiro.cobranca_gerenciar",
      "financeiro.receber",
      "orcamentos.ver",
      "orcamentos.gerenciar",
    ];

  if (role === "finance")
    return [
      "modulo.ver",
      "agenda.ver",
      "financeiro.atendimento_ver",
      "financeiro.cobranca_gerenciar",
      "financeiro.receber",
      "financeiro.ver",
      "financeiro.estornar",
      "financeiro.cobranca_cancelar",
      "financeiro.lancamentos_gerenciar",
      "financeiro.contas_pagar_gerenciar",
      "financeiro.categorias_gerenciar",
      "indicadores.ver",
      "orcamentos.ver",
      "orcamentos.aprovar",
      "orcamentos.cancelar",
      "planos.gerenciar",
    ];
  return [];
}


export function isPermission(value: string): value is Permission {
  return (ALL_PERMISSIONS as string[]).includes(value);
}

