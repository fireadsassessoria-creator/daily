/**
 * Etapa 6A — orçamentos, planos/convênios e contas a receber.
 * Toda regra (permissão, numeração, parcelas, imutabilidade) é do banco:
 * aqui só chamamos as RPCs e traduzimos a resposta.
 */
import { supabase } from "@/integrations/supabase/client";
import { describeFinanceError } from "./finance";

export type BudgetStatus = "rascunho" | "enviado" | "aprovado" | "recusado" | "cancelado";
export type BudgetPayer = "paciente" | "convenio" | "ambos";

export const BUDGET_STATUS_LABEL: Record<BudgetStatus, string> = {
  rascunho: "Rascunho",
  enviado: "Enviado",
  aprovado: "Aprovado",
  recusado: "Recusado",
  cancelado: "Cancelado",
};

export const PAYER_LABEL: Record<BudgetPayer, string> = {
  paciente: "Paciente",
  convenio: "Convênio",
  ambos: "Paciente e convênio",
};

export interface BudgetPlan {
  id: string;
  moduleId: string;
  moduleName: string;
  name: string;
  operator: string | null;
  notes: string | null;
  active: boolean;
  inUse: boolean;
}

export interface BudgetListRow {
  id: string;
  number: number;
  status: BudgetStatus;
  payer: BudgetPayer;
  planName: string | null;
  validUntil: string | null;
  totalCents: number;
  createdAt: string;
}

export interface BudgetItem {
  id?: string;
  position?: number;
  description: string;
  quantity: number;
  unitCents: number;
  subtotalCents?: number;
}

export interface BudgetInstallmentRefund {
  id: string;
  amountCents: number;
  reason: string;
  refundedOn: string;
  createdAt: string;
}

export interface BudgetInstallmentPayment {
  id: string;
  amountCents: number;
  paidOn: string;
  method: string;
  createdAt: string;
  refundedCents: number;
  refunds: BudgetInstallmentRefund[];
}

export interface BudgetInstallment {
  id: string;
  number: number;
  amountCents: number;
  dueDate: string;
  chargeId: string | null;
  chargeStatus: string | null;
  receivedCents: number;
  payments: BudgetInstallmentPayment[];
}


export interface BudgetEvent {
  action: string;
  status: string | null;
  totalCents: number | null;
  detail: string | null;
  createdAt: string;
}

export interface BudgetDetail {
  id: string;
  clinicId: string;
  moduleId: string;
  patientId: string;
  number: number;
  status: BudgetStatus;
  payer: BudgetPayer;
  planId: string | null;
  planName: string | null;
  validUntil: string | null;
  notes: string | null;
  discountCents: number;
  grossCents: number;
  totalCents: number;
  rejectReason: string | null;
  cancelReason: string | null;
  approvedAt: string | null;
  items: Required<BudgetItem>[];
  installments: BudgetInstallment[];
  events: BudgetEvent[];
}

export function describeBudgetError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("duplicate key") && m.includes("budget_plans_module_name"))
    return "Já existe um plano com esse nome neste módulo.";
  if (m.includes("orçamento não encontrado") || m.includes("plano não encontrado"))
    return "Registro não encontrado ou fora do seu acesso.";
  return describeFinanceError(message);
}

/* -------------------------------------------------------- planos/convênios -- */

export async function listBudgetPlans(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  onlyActive?: boolean;
}): Promise<BudgetPlan[]> {
  const args: Record<string, unknown> = { _clinic_id: input.clinicId };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  if (input.onlyActive) args["_only_active"] = true;
  const { data, error } = await supabase.rpc("list_budget_plans", args as never);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Record<string, never>[]).map((r) => ({
    id: r["id"] as unknown as string,
    moduleId: r["module_id"] as unknown as string,
    moduleName: r["module_name"] as unknown as string,
    name: r["name"] as unknown as string,
    operator: (r["operator"] as unknown as string | null) ?? null,
    notes: (r["notes"] as unknown as string | null) ?? null,
    active: r["active"] as unknown as boolean,
    inUse: r["in_use"] as unknown as boolean,
  }));
}

export async function saveBudgetPlan(input: {
  clinicId: string;
  moduleId: string;
  name: string;
  operator?: string | null;
  notes?: string | null;
  active: boolean;
  id?: string | null;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _module_id: input.moduleId,
    _name: input.name,
    _active: input.active,
  };
  if (input.operator) args["_operator"] = input.operator;
  if (input.notes) args["_notes"] = input.notes;
  if (input.id) args["_id"] = input.id;
  const { data, error } = await supabase.rpc("save_budget_plan", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

/* --------------------------------------------------------------- orçamentos -- */

export async function listBudgets(patientId: string): Promise<BudgetListRow[]> {
  const { data, error } = await supabase.rpc("list_budgets", { _patient_id: patientId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Record<string, never>[]).map((r) => ({
    id: r["id"] as unknown as string,
    number: r["number"] as unknown as number,
    status: r["status"] as unknown as BudgetStatus,
    payer: r["payer"] as unknown as BudgetPayer,
    planName: (r["plan_name"] as unknown as string | null) ?? null,
    validUntil: (r["valid_until"] as unknown as string | null) ?? null,
    totalCents: r["total_cents"] as unknown as number,
    createdAt: r["created_at"] as unknown as string,
  }));
}

export async function getBudget(id: string): Promise<BudgetDetail> {
  const { data, error } = await supabase.rpc("get_budget", { _budget_id: id });
  if (error) throw new Error(error.message);
  return data as unknown as BudgetDetail;
}

export async function saveBudget(input: {
  patientId: string;
  payer: BudgetPayer;
  items: BudgetItem[];
  planId?: string | null;
  validUntil?: string | null;
  notes?: string | null;
  discountCents: number;
  id?: string | null;
  requestId?: string | null;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _patient_id: input.patientId,
    _payer: input.payer,
    _items: input.items.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unitCents: i.unitCents,
    })),
    _discount_cents: input.discountCents,
  };
  if (input.planId) args["_plan_id"] = input.planId;
  if (input.validUntil) args["_valid_until"] = input.validUntil;
  if (input.notes) args["_notes"] = input.notes;
  if (input.id) args["_id"] = input.id;
  if (input.requestId) args["_request_id"] = input.requestId;
  const { data, error } = await supabase.rpc("save_budget", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function setBudgetStatus(
  id: string,
  status: BudgetStatus,
  reason?: string | null,
): Promise<void> {
  const args: Record<string, unknown> = { _budget_id: id, _status: status };
  if (reason) args["_reason"] = reason;
  const { error } = await supabase.rpc("set_budget_status", args as never);
  if (error) throw new Error(error.message);
}

export async function approveBudget(input: {
  id: string;
  firstDue: string;
  installments: number;
  requestId: string;
}): Promise<number> {
  const { data, error } = await supabase.rpc("approve_budget", {
    _budget_id: input.id,
    _first_due: input.firstDue,
    _installments: input.installments,
    _request_id: input.requestId,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/* --------------------------------------------------------- contas a receber -- */

export interface ReceivableRow {
  chargeId: string;
  origin: "atendimento" | "orcamento";
  appointmentId: string | null;
  patientName: string;
  moduleId: string;
  moduleName: string;
  reference: string;
  budgetId: string | null;
  dueDate: string;
  amountCents: number;
  receivedCents: number;
  status: "ativa" | "cancelada";
}

export async function listReceivables(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  from?: string | null;
  to?: string | null;
  situacao?: string | null;
  origem?: string | null;
  search?: string | null;
  page?: number;
  pageSize?: number;
}): Promise<{ rows: ReceivableRow[]; total: number }> {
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
  if (input.origem) args["_origem"] = input.origem;
  if (input.search) args["_search"] = input.search;
  const { data, error } = await supabase.rpc("list_receivables", args as never);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as Record<string, never>[];
  return {
    rows: rows.map((r) => ({
      chargeId: r["charge_id"] as unknown as string,
      origin: r["origin"] as unknown as "atendimento" | "orcamento",
      appointmentId: (r["appointment_id"] as unknown as string | null) ?? null,
      patientName: r["patient_name"] as unknown as string,
      moduleId: r["module_id"] as unknown as string,
      moduleName: r["module_name"] as unknown as string,
      reference: r["reference"] as unknown as string,
      budgetId: (r["budget_id"] as unknown as string | null) ?? null,
      dueDate: r["due_date"] as unknown as string,
      amountCents: r["amount_cents"] as unknown as number,
      receivedCents: r["received_cents"] as unknown as number,
      status: r["status"] as unknown as "ativa" | "cancelada",
    })),
    total: Number((rows[0]?.["total_count"] as unknown as number | undefined) ?? 0),
  };
}
