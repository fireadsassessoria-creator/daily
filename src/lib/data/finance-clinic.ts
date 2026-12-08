/**
 * Etapa 5A — financeiro da clínica (categorias, lançamentos, contas a pagar,
 * fluxo de caixa e totais). Toda regra (permissão, escopo por módulo, valores,
 * idempotência e transições) é do banco: aqui só chamamos e traduzimos.
 */
import { supabase } from "@/integrations/supabase/client";
import { describeFinanceError } from "./finance";

export type FinanceKind = "entrada" | "saida";
export type EntryStatus = "previsto" | "realizado" | "cancelado";
export type PayableStatus = "pendente" | "paga" | "cancelada";
export type FlowOrigin = "manual" | "conta" | "atendimento";
export type CostType = "fixo" | "variavel";

export const COST_LABEL: Record<CostType, string> = {
  fixo: "Fixo",
  variavel: "Variável",
};

export const KIND_LABEL: Record<FinanceKind, string> = {
  entrada: "Entrada",
  saida: "Saída",
};

export const ORIGIN_LABEL: Record<FlowOrigin, string> = {
  manual: "Manual",
  conta: "Conta a pagar",
  atendimento: "Atendimento",
};

export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = {
  previsto: "Previsto",
  realizado: "Realizado",
  cancelado: "Cancelado",
};

export const PAYABLE_STATUS_LABEL: Record<PayableStatus, string> = {
  pendente: "Pendente",
  paga: "Paga",
  cancelada: "Cancelada",
};

export function describeClinicFinanceError(message: string): string {
  const m = message.toLowerCase();
  // mensagens do fechamento mensal já chegam prontas em português
  if (m.includes("mês") || m.includes("saldo inicial") || m.includes("reabr")) return message;
  if (m.includes("categoria incompatível")) return "A categoria escolhida não é do mesmo tipo do lançamento.";
  if (m.includes("categoria não encontrada")) return "Esta categoria não está vinculada ao módulo escolhido.";
  if (m.includes("maior que zero")) return "Informe um valor maior que zero.";
  if (m.includes("conta paga não permite")) return "Conta já paga não permite alterar valor, módulo ou categoria.";
  if (m.includes("conta cancelada")) return "Conta cancelada não pode ser paga nem reaberta.";
  if (m.includes("já paga não pode ser cancelada"))
    return "Conta já paga não pode ser cancelada; registre a correção financeira.";
  if (m.includes("editar conta pendente")) return "Só é possível editar conta pendente.";
  if (m.includes("editar lançamento previsto")) return "Só é possível editar lançamento previsto criado manualmente.";
  if (m.includes("conta a pagar é cancelada pela própria conta"))
    return "Esta saída pertence a uma conta a pagar; use a própria conta.";
  if (m.includes("somente contas marcadas como recorrentes"))
    return "A preparação do próximo mês aceita somente contas marcadas como recorrentes.";
  if (m.includes("cancelada não pode ser replicada")) return "Conta cancelada não pode ser replicada.";
  if (m.includes("fixa ou variável")) return "Informe se a despesa é fixa ou variável.";
  if (m.includes("duplicate key")) return "Já existe uma categoria com este nome e tipo nesta clínica.";
  if (m.includes("não podem ser excluídos")) return "Registros financeiros não podem ser excluídos.";
  return describeFinanceError(message);
}

/* ------------------------------------------------------------- categorias -- */

export interface FinanceCategory {
  id: string;
  moduleId: string;
  /** Nomes dos módulos vinculados, separados por vírgula. */
  moduleName: string;
  /** Módulos aos quais a categoria está vinculada. */
  moduleIds: string[];
  moduleNames: string[];
  name: string;
  kind: FinanceKind;
  active: boolean;
  inUse: boolean;
}

export async function listFinanceCategories(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  kind?: FinanceKind | null;
  onlyActive?: boolean;
}): Promise<FinanceCategory[]> {
  const args: Record<string, unknown> = { _clinic_id: input.clinicId };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  if (input.kind) args["_kind"] = input.kind;
  if (input.onlyActive) args["_only_active"] = true;
  const { data, error } = await supabase.rpc("list_finance_categories", args as never);
  if (error) throw new Error(error.message);
  return (
    (data ?? []) as unknown as {
      id: string;
      module_id: string;
      module_name: string;
      name: string;
      kind: FinanceKind;
      active: boolean;
      in_use: boolean;
      module_ids: string[] | null;
      module_names: string[] | null;
    }[]
  ).map((r) => ({
    id: r.id,
    moduleId: r.module_id,
    moduleName: r.module_name,
    moduleIds: r.module_ids ?? [r.module_id],
    moduleNames: r.module_names ?? [r.module_name],
    name: r.name,
    kind: r.kind,
    active: r.active,
    inUse: r.in_use,
  }));
}

export async function saveFinanceCategory(input: {
  clinicId: string;
  moduleIds: string[];
  name: string;
  kind: FinanceKind;
  id?: string | null;
  active?: boolean;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _module_ids: input.moduleIds,
    _name: input.name,
    _kind: input.kind,
    _active: input.active ?? true,
  };
  if (input.id) args["_id"] = input.id;
  const { data, error } = await supabase.rpc(
    "save_finance_category_modules" as never,
    args as never,
  );
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

/* ------------------------------------------------------------ lançamentos -- */

export async function saveFinanceEntry(input: {
  clinicId: string;
  moduleId: string;
  kind: FinanceKind;
  categoryId: string;
  description: string;
  amountCents: number;
  competenceDate: string;
  effectiveDate: string;
  status: "previsto" | "realizado";
  requestId: string;
  costType?: CostType | null;
  notes?: string | null;
  id?: string | null;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _module_id: input.moduleId,
    _kind: input.kind,
    _category_id: input.categoryId,
    _description: input.description,
    _amount_cents: input.amountCents,
    _competence_date: input.competenceDate,
    _effective_date: input.effectiveDate,
    _status: input.status,
    _request_id: input.requestId,
  };
  if (input.costType) args["_cost_type"] = input.costType;
  if (input.notes) args["_notes"] = input.notes;
  if (input.id) args["_id"] = input.id;
  const { data, error } = await supabase.rpc("save_finance_entry", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function cancelFinanceEntry(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("cancel_finance_entry", { _id: id, _reason: reason });
  if (error) throw new Error(error.message);
}

/* -------------------------------------------------------- contas a pagar -- */

export interface Payable {
  id: string;
  moduleId: string;
  moduleName: string;
  categoryName: string;
  description: string;
  supplier: string | null;
  amountCents: number;
  dueDate: string;
  status: PayableStatus;
  paidOn: string | null;
  notes: string | null;
  costType: CostType;
  isRecurring: boolean;
  replicatedFromId: string | null;
  hasReplica: boolean;
  /** Conta rateada entre módulos: identificador, número de partes e total de todas as partes. */
  splitGroupId: string | null;
  splitParts: number;
  splitTotalCents: number;
}

export async function listPayables(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  from?: string | null;
  to?: string | null;
  situacao?: string | null;
  search?: string | null;
  custo?: string | null;
  recorrencia?: string | null;
  page?: number;
  pageSize?: number;
}): Promise<{ rows: Payable[]; total: number }> {
  const pageSize = input.pageSize ?? 20;
  const page = input.page ?? 1;
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _limit: pageSize,
    _offset: (page - 1) * pageSize,
  };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  if (input.from) args["_from"] = input.from;
  if (input.to) args["_to"] = input.to;
  if (input.situacao) args["_situacao"] = input.situacao;
  if (input.search) args["_search"] = input.search;
  if (input.custo && input.custo !== "todos") args["_custo"] = input.custo;
  if (input.recorrencia && input.recorrencia !== "todas") args["_recorrencia"] = input.recorrencia;
  const { data, error } = await supabase.rpc("list_payables", args as never);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as {
    id: string;
    module_id: string;
    module_name: string;
    category_name: string;
    description: string;
    supplier: string | null;
    amount_cents: number;
    due_date: string;
    status: PayableStatus;
    paid_on: string | null;
    notes: string | null;
    cost_type: CostType;
    is_recurring: boolean;
    replicated_from_id: string | null;
    has_replica: boolean;
    total_count: number;
    split_group_id?: string | null;
    split_parts?: number | null;
    split_total_cents?: number | null;
  }[];
  return {
    rows: rows.map((r) => ({
      id: r.id,
      moduleId: r.module_id,
      moduleName: r.module_name,
      categoryName: r.category_name,
      description: r.description,
      supplier: r.supplier,
      amountCents: r.amount_cents,
      dueDate: r.due_date,
      status: r.status,
      paidOn: r.paid_on,
      notes: r.notes,
      costType: r.cost_type ?? "variavel",
      isRecurring: !!r.is_recurring,
      replicatedFromId: r.replicated_from_id,
      hasReplica: !!r.has_replica,
      splitGroupId: r.split_group_id ?? null,
      splitParts: Number(r.split_parts ?? 0),
      splitTotalCents: Number(r.split_total_cents ?? 0),
    })),
    total: Number(rows[0]?.total_count ?? 0),
  };
}

export async function savePayable(input: {
  clinicId: string;
  moduleId: string;
  categoryId: string;
  description: string;
  amountCents: number;
  dueDate: string;
  requestId: string;
  costType: CostType;
  isRecurring?: boolean;
  supplier?: string | null;
  notes?: string | null;
  id?: string | null;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _module_id: input.moduleId,
    _category_id: input.categoryId,
    _cost_type: input.costType,
    _is_recurring: input.isRecurring ?? false,
    _description: input.description,
    _amount_cents: input.amountCents,
    _due_date: input.dueDate,
    _request_id: input.requestId,
  };
  if (input.supplier) args["_supplier"] = input.supplier;
  if (input.notes) args["_notes"] = input.notes;
  if (input.id) args["_id"] = input.id;
  const { data, error } = await supabase.rpc("save_payable", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

/** Divide o valor em partes iguais; centavos que sobram vão para os primeiros módulos (ordem alfabética). */
export function splitAmount<T extends { id: string; name: string }>(
  amountCents: number,
  modules: T[],
): { module: T; amountCents: number }[] {
  const ordenados = [...modules].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const n = ordenados.length;
  if (n === 0) return [];
  const base = Math.floor(amountCents / n);
  const resto = amountCents - base * n;
  return ordenados.map((m, i) => ({ module: m, amountCents: base + (i < resto ? 1 : 0) }));
}

/** Cria uma conta rateada: uma conta por módulo, cada uma com a sua parte do valor. */
export async function savePayableSplit(input: {
  clinicId: string;
  moduleIds: string[];
  categoryId: string;
  description: string;
  amountCents: number;
  dueDate: string;
  requestId: string;
  costType: CostType;
  isRecurring?: boolean;
  supplier?: string | null;
  notes?: string | null;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _module_ids: input.moduleIds,
    _category_id: input.categoryId,
    _cost_type: input.costType,
    _is_recurring: input.isRecurring ?? false,
    _description: input.description,
    _amount_cents: input.amountCents,
    _due_date: input.dueDate,
    _request_id: input.requestId,
  };
  if (input.supplier) args["_supplier"] = input.supplier;
  if (input.notes) args["_notes"] = input.notes;
  const { data, error } = await supabase.rpc("save_payable_split" as never, args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function payPayable(input: {
  id: string;
  paidOn: string;
  requestId: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc("pay_payable", {
    _id: input.id,
    _paid_on: input.paidOn,
    _request_id: input.requestId,
  });
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function cancelPayable(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("cancel_payable", { _id: id, _reason: reason });
  if (error) throw new Error(error.message);
}

export async function replicatePayable(id: string, requestId: string): Promise<string> {
  const { data, error } = await supabase.rpc("replicate_payable", { _id: id, _request_id: requestId });
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function replicatePayables(ids: string[]): Promise<{ criadas: number; existentes: number }> {
  const { data, error } = await supabase.rpc("replicate_payables", { _ids: ids });
  if (error) throw new Error(error.message);
  const r = (data ?? {}) as { criadas?: number; existentes?: number };
  return { criadas: Number(r.criadas ?? 0), existentes: Number(r.existentes ?? 0) };
}

/* -------------------------------------------------------------- fluxo/resumo */

export interface FlowRow {
  id: string;
  occurredOn: string;
  moduleId: string;
  moduleName: string;
  origin: FlowOrigin;
  kind: FinanceKind;
  status: EntryStatus;
  description: string;
  categoryName: string;
  amountCents: number;
  costType: CostType | null;
}

export async function listFinanceFlow(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  from?: string | null;
  to?: string | null;
  tipo?: string | null;
  situacao?: string | null;
  origem?: string | null;
  custo?: string | null;
  page?: number;
  pageSize?: number;
}): Promise<{ rows: FlowRow[]; total: number }> {
  const pageSize = input.pageSize ?? 30;
  const page = input.page ?? 1;
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _limit: pageSize,
    _offset: (page - 1) * pageSize,
  };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  if (input.from) args["_from"] = input.from;
  if (input.to) args["_to"] = input.to;
  if (input.tipo && input.tipo !== "todos") args["_tipo"] = input.tipo;
  if (input.situacao && input.situacao !== "todas") args["_situacao"] = input.situacao;
  if (input.origem && input.origem !== "todas") args["_origem"] = input.origem;
  if (input.custo && input.custo !== "todos") args["_custo"] = input.custo;
  const { data, error } = await supabase.rpc("finance_flow", args as never);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as {
    id: string;
    occurred_on: string;
    module_id: string;
    module_name: string;
    origin: FlowOrigin;
    kind: FinanceKind;
    status: EntryStatus;
    description: string;
    category_name: string;
    amount_cents: number;
    cost_type: CostType | null;
    total_count: number;
  }[];
  return {
    rows: rows.map((r) => ({
      id: r.id,
      occurredOn: r.occurred_on,
      moduleId: r.module_id,
      moduleName: r.module_name,
      origin: r.origin,
      kind: r.kind,
      status: r.status,
      description: r.description,
      categoryName: r.category_name,
      amountCents: r.amount_cents,
      costType: r.cost_type ?? null,
    })),
    total: Number(rows[0]?.total_count ?? 0),
  };
}

export interface FinanceSummary {
  entradasRealizadas: number;
  saidasRealizadas: number;
  saldoRealizado: number;
  entradasPrevistas: number;
  saidasPrevistas: number;
  saidasFixas: number;
  saidasVariaveis: number;
  contasVencidasCents: number;
  contasVencidasCount: number;
}

export async function getFinanceSummary(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  from?: string | null;
  to?: string | null;
}): Promise<FinanceSummary> {
  const args: Record<string, unknown> = { _clinic_id: input.clinicId };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  if (input.from) args["_from"] = input.from;
  if (input.to) args["_to"] = input.to;
  const { data, error } = await supabase.rpc("finance_summary", args as never);
  if (error) throw new Error(error.message);
  const s = (data ?? {}) as unknown as Partial<FinanceSummary>;
  return {
    entradasRealizadas: Number(s.entradasRealizadas ?? 0),
    saidasRealizadas: Number(s.saidasRealizadas ?? 0),
    saldoRealizado: Number(s.saldoRealizado ?? 0),
    entradasPrevistas: Number(s.entradasPrevistas ?? 0),
    saidasPrevistas: Number(s.saidasPrevistas ?? 0),
    saidasFixas: Number(s.saidasFixas ?? 0),
    saidasVariaveis: Number(s.saidasVariaveis ?? 0),
    contasVencidasCents: Number(s.contasVencidasCents ?? 0),
    contasVencidasCount: Number(s.contasVencidasCount ?? 0),
  };
}

/** Data em dd/mm/aaaa a partir de "aaaa-mm-dd". */
export function dateBR(iso: string | null): string {
  return iso ? iso.split("-").reverse().join("/") : "—";
}

/* ------------------------------------------- fechamento mensal (etapa 5B) -- */

export type PeriodStatus = "aberto" | "fechado";

export interface FinancePeriod {
  status: PeriodStatus;
  openingCents: number;
  openingLocked: boolean;
  entradasCents: number;
  saidasCents: number;
  resultadoCents: number;
  saldoFinalCents: number;
  closings: number;
  closedAt: string | null;
  reopenReason: string | null;
  reopenedAt: string | null;
  pendentesCount: number;
  pendentesCents: number;
  vencidasCount: number;
  vencidasCents: number;
  futuro: boolean;
  podeFechar: boolean;
  podeReabrir: boolean;
  proximoFechavel: string;
}

/** Competência (primeiro dia) a partir de "aaaa-mm". */
export const competenceOf = (mes: string) => `${mes}-01`;

function toPeriod(raw: unknown): FinancePeriod {
  const p = (raw ?? {}) as Record<string, unknown>;
  const n = (k: string) => Number(p[k] ?? 0);
  return {
    status: (p["status"] as PeriodStatus) ?? "aberto",
    openingCents: n("openingCents"),
    openingLocked: !!p["openingLocked"],
    entradasCents: n("entradasCents"),
    saidasCents: n("saidasCents"),
    resultadoCents: n("resultadoCents"),
    saldoFinalCents: n("saldoFinalCents"),
    closings: n("closings"),
    closedAt: (p["closedAt"] as string | null) ?? null,
    reopenReason: (p["reopenReason"] as string | null) ?? null,
    reopenedAt: (p["reopenedAt"] as string | null) ?? null,
    pendentesCount: n("pendentesCount"),
    pendentesCents: n("pendentesCents"),
    vencidasCount: n("vencidasCount"),
    vencidasCents: n("vencidasCents"),
    futuro: !!p["futuro"],
    podeFechar: !!p["podeFechar"],
    podeReabrir: !!p["podeReabrir"],
    proximoFechavel: String(p["proximoFechavel"] ?? ""),
  };
}

export async function getFinancePeriod(clinicId: string, moduleId: string, mes: string): Promise<FinancePeriod> {
  const { data, error } = await supabase.rpc("finance_period_get", {
    _clinic_id: clinicId,
    _module_id: moduleId,
    _competence: competenceOf(mes),
  } as never);
  if (error) throw new Error(error.message);
  return toPeriod(data);
}

export async function setPeriodOpening(
  clinicId: string,
  moduleId: string,
  mes: string,
  openingCents: number,
): Promise<FinancePeriod> {
  const { data, error } = await supabase.rpc("finance_period_set_opening", {
    _clinic_id: clinicId,
    _module_id: moduleId,
    _competence: competenceOf(mes),
    _opening_cents: openingCents,
  } as never);
  if (error) throw new Error(error.message);
  return toPeriod(data);
}

export async function closeFinancePeriod(clinicId: string, moduleId: string, mes: string): Promise<FinancePeriod> {
  const { data, error } = await supabase.rpc("close_finance_period", {
    _clinic_id: clinicId,
    _module_id: moduleId,
    _competence: competenceOf(mes),
  } as never);
  if (error) throw new Error(error.message);
  return toPeriod(data);
}

export async function reopenFinancePeriod(
  clinicId: string,
  moduleId: string,
  mes: string,
  reason: string,
): Promise<FinancePeriod> {
  const { data, error } = await supabase.rpc("reopen_finance_period", {
    _clinic_id: clinicId,
    _module_id: moduleId,
    _competence: competenceOf(mes),
    _reason: reason,
  } as never);
  if (error) throw new Error(error.message);
  return toPeriod(data);
}

export interface PeriodHistoryRow {
  competence: string;
  moduleId: string;
  moduleName: string;
  status: PeriodStatus;
  openingCents: number;
  entradasCents: number;
  saidasCents: number;
  resultadoCents: number;
  saldoFinalCents: number;
}

export async function listPeriodHistory(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  months?: number;
}): Promise<PeriodHistoryRow[]> {
  const args: Record<string, unknown> = { _clinic_id: input.clinicId, _months: input.months ?? 12 };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  const { data, error } = await supabase.rpc("finance_period_history", args as never);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
    competence: String(r["competence"] ?? ""),
    moduleId: String(r["moduleId"] ?? ""),
    moduleName: String(r["moduleName"] ?? ""),
    status: (r["status"] as PeriodStatus) ?? "aberto",
    openingCents: Number(r["openingCents"] ?? 0),
    entradasCents: Number(r["entradasCents"] ?? 0),
    saidasCents: Number(r["saidasCents"] ?? 0),
    resultadoCents: Number(r["resultadoCents"] ?? 0),
    saldoFinalCents: Number(r["saldoFinalCents"] ?? 0),
  }));
}
