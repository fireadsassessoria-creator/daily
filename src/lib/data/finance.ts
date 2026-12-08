/**
 * Etapa 3B — financeiro do atendimento.
 * Toda regra (permissão, saldo, estorno, concorrência e idempotência) é do
 * banco: aqui só chamamos as operações e traduzimos a resposta.
 */
import { supabase } from "@/integrations/supabase/client";
import { describeAgendaError } from "./agenda";

export type ChargeStatus = "ativa" | "cancelada";

export type PaymentMethod =
  | "pix"
  | "dinheiro"
  | "cartao_debito"
  | "cartao_credito"
  | "transferencia"
  | "outro";

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "pix", label: "Pix" },
  { value: "dinheiro", label: "Dinheiro" },
  { value: "cartao_debito", label: "Cartão de débito" },
  { value: "cartao_credito", label: "Cartão de crédito" },
  { value: "transferencia", label: "Transferência" },
  { value: "outro", label: "Outro" },
];

export function methodLabel(value: string): string {
  return PAYMENT_METHODS.find((m) => m.value === value)?.label ?? value;
}

export interface Refund {
  id: string;
  amountCents: number;
  reason: string;
  refundedOn: string;
  createdAt: string;
  actorEmail: string | null;
}

export interface Payment {
  id: string;
  amountCents: number;
  paidOn: string;
  method: PaymentMethod;
  notes: string | null;
  createdAt: string;
  actorEmail: string | null;
  refundedCents: number;
  refunds: Refund[];
}

export type ChargePayer = "particular" | "convenio";

export const CHARGE_PAYER_LABEL: Record<ChargePayer, string> = {
  particular: "Particular",
  convenio: "Convênio/plano de saúde",
};

export interface Charge {
  id: string;
  clinicId: string;
  moduleId: string;
  patientId: string;
  appointmentId: string;
  amountCents: number;
  description: string | null;
  dueDate: string;
  status: ChargeStatus;
  cancelReason: string | null;
  cancelledAt: string | null;
  receivedCents: number;
  payer: ChargePayer;
  patientPlanId: string | null;
  planId: string | null;
  planName: string | null;
  planOperator: string | null;
  planExpectedCents: number;
  planBillingStatus: PlanBillingStatus;
  payableCents: number;
}

export type PlanBillingStatus =
  | "nao_aplicavel"
  | "aguardando_faturamento"
  | "faturado"
  | "recebido_parcial"
  | "recebido";

export const PLAN_BILLING_LABEL: Record<PlanBillingStatus, string> = {
  nao_aplicavel: "Particular",
  aguardando_faturamento: "Aguardando faturamento",
  faturado: "Faturado/solicitado",
  recebido_parcial: "Recebido parcialmente",
  recebido: "Recebido",
};

export interface AppointmentFinance {
  charge: Charge | null;
  payments: Payment[];
}


/* --------------------------------------------------------------- dinheiro -- */

/** Valores sempre em centavos inteiros; nada de ponto flutuante nas contas. */
export function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Maior valor aceito pelo campo inteiro de centavos no banco. */
const MAX_CENTS = 2147483647;

/**
 * Converte texto em centavos, sem ponto flutuante e sem adivinhar:
 * "200" → 20000, "0,01" → 1, "1.234" → 123400 (agrupamento pt-BR),
 * "1.234,56" → 123456, "1234.56" → 123456. Inválido, negativo,
 * com mais de duas casas ou acima do limite do banco → `null`.
 */
export function parseMoney(text: string): number | null {
  const limpo = text.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (limpo === "") return null;

  let inteiro: string;
  let decimal = "";

  const grupos = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(limpo);
  const virgula = /^(\d+),(\d{1,2})$/.exec(limpo);
  const ponto = /^(\d+)\.(\d{1,2})$/.exec(limpo);

  if (grupos) {
    inteiro = (grupos[1] as string).replace(/\./g, "");
    decimal = grupos[2] ?? "";
  } else if (virgula) {
    inteiro = virgula[1] as string;
    decimal = virgula[2] as string;
  } else if (ponto) {
    inteiro = ponto[1] as string;
    decimal = ponto[2] as string;
  } else if (/^\d+$/.test(limpo)) {
    inteiro = limpo;
  } else {
    return null;
  }

  const centavos = Number(inteiro) * 100 + Number((decimal + "00").slice(0, 2));
  if (!Number.isSafeInteger(centavos) || centavos < 0 || centavos > MAX_CENTS) return null;
  return centavos;
}


export function moneyInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export function describeFinanceError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("acima do saldo")) return "Valor acima do saldo pendente.";
  if (m.includes("ainda pode ser estornado")) return "Valor acima do que ainda pode ser estornado.";
  if (m.includes("cancelada não aceita")) return "Cobrança cancelada não aceita novos recebimentos.";
  if (m.includes("abaixo do total já recebido"))
    return "O valor da cobrança não pode ficar abaixo do total já recebido.";
  if (m.includes("escolha o plano do paciente")) return "Escolha o plano do paciente.";
  if (m.includes("plano inativo")) return "Este plano está inativo para o paciente.";
  if (m.includes("plano não encontrado"))
    return "Plano não encontrado para este paciente neste módulo.";
  if (m.includes("valor esperado do plano"))
    return "Valor esperado do plano mais a coparticipação deve ser igual ao valor do atendimento.";
  if (m.includes("forma de pagamento")) return "Informe a forma de pagamento em todas as linhas.";
  if (m.includes("particular não é faturada") || m.includes("particular não recebe repasse"))
    return "Esta cobrança é particular: faturamento e repasse valem apenas para convênio.";
  if (m.includes("marque a solicitação ao convênio"))
    return "Marque a solicitação ao convênio antes de registrar o repasse.";
  if (m.includes("saldo esperado do convênio"))
    return "Valor acima do saldo esperado do convênio.";
  if (m.includes("cobrança cancelada não aceita faturamento"))
    return "Cobrança cancelada não aceita faturamento.";
  if (m.includes("sem permissão para faturar"))
    return "Você não tem permissão para faturar convênios neste módulo.";
  if (m.includes("cobrança não encontrada") || m.includes("recebimento não encontrado"))
    return "Registro não encontrado ou fora do seu acesso.";

  return describeAgendaError(message);
}

/* ------------------------------------------------------------- operações -- */

export async function getAppointmentFinance(appointmentId: string): Promise<AppointmentFinance> {
  const { data, error } = await supabase.rpc("get_appointment_finance", {
    _appointment_id: appointmentId,
  });
  if (error) throw new Error(error.message);
  return (data as unknown as AppointmentFinance) ?? { charge: null, payments: [] };
}

export async function saveCharge(input: {
  appointmentId: string;
  amountCents: number;
  description?: string | null;
  dueDate?: string | null;
  payer?: ChargePayer;
  patientPlanId?: string | null;
  planExpectedCents?: number;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _appointment_id: input.appointmentId,
    _amount_cents: input.amountCents,
    _payer: input.payer ?? "particular",
    _plan_expected_cents: input.payer === "convenio" ? (input.planExpectedCents ?? 0) : 0,
  };
  if (input.payer === "convenio" && input.patientPlanId)
    args["_patient_plan_id"] = input.patientPlanId;
  if (input.description) args["_description"] = input.description;
  if (input.dueDate) args["_due_date"] = input.dueDate;
  const { data, error } = await supabase.rpc("save_charge", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

/** Uma operação, várias formas de pagamento: tudo ou nada, sem duplo envio. */
export async function registerPayments(input: {
  chargeId: string;
  paidOn: string;
  lines: { method: PaymentMethod; amountCents: number }[];
  notes?: string | null;
  requestId: string;
}): Promise<number> {
  const args: Record<string, unknown> = {
    _charge_id: input.chargeId,
    _paid_on: input.paidOn,
    _lines: input.lines.map((l) => ({ method: l.method, amount_cents: l.amountCents })),
    _request_id: input.requestId,
  };
  if (input.notes) args["_notes"] = input.notes;
  const { data, error } = await supabase.rpc("register_charge_payments", args as never);
  if (error) throw new Error(friendlyPaymentError(error.message));
  return Number(data ?? 0);
}


export async function registerPayment(input: {
  chargeId: string;
  amountCents: number;
  paidOn: string;
  method: PaymentMethod;
  notes?: string | null;
  requestId: string;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _charge_id: input.chargeId,
    _amount_cents: input.amountCents,
    _paid_on: input.paidOn,
    _method: input.method,
    _request_id: input.requestId,
  };
  if (input.notes) args["_notes"] = input.notes;
  const { data, error } = await supabase.rpc("register_charge_payment", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function refundPayment(input: {
  paymentId: string;
  amountCents: number;
  reason: string;
  refundedOn: string;
  requestId: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc("refund_charge_payment", {
    _payment_id: input.paymentId,
    _amount_cents: input.amountCents,
    _reason: input.reason,
    _refunded_on: input.refundedOn,
    _request_id: input.requestId,
  });
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function cancelCharge(chargeId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("cancel_charge", { _charge_id: chargeId, _reason: reason });
  if (error) throw new Error(error.message);
}

export interface ChargeListRow {
  chargeId: string;
  appointmentId: string;
  moduleId: string;
  moduleName: string;
  patientName: string;
  professionalName: string;
  startsAt: string;
  amountCents: number;
  receivedCents: number;
  dueDate: string;
  status: ChargeStatus;
  /** Formas usadas nos recebimentos, já descontados os estornos. */
  paymentMethods: { method: string; netCents: number }[];
}

/** Soma o recebido líquido (pagamento − estornos) por forma de pagamento de cada cobrança. */
async function loadPaymentMethods(
  chargeIds: string[],
): Promise<Map<string, { method: string; netCents: number }[]>> {
  const result = new Map<string, { method: string; netCents: number }[]>();
  if (chargeIds.length === 0) return result;
  const [pagamentos, estornos] = await Promise.all([
    supabase
      .from("charge_payments")
      .select("id, charge_id, method, amount_cents, created_at")
      .in("charge_id", chargeIds)
      .order("created_at", { ascending: true }),
    supabase.from("charge_refunds").select("payment_id, amount_cents").in("charge_id", chargeIds),
  ]);
  if (pagamentos.error) throw new Error(pagamentos.error.message);
  if (estornos.error) throw new Error(estornos.error.message);
  const estornado = new Map<string, number>();
  for (const e of (estornos.data ?? []) as { payment_id: string; amount_cents: number }[]) {
    estornado.set(e.payment_id, (estornado.get(e.payment_id) ?? 0) + e.amount_cents);
  }
  for (const p of (pagamentos.data ?? []) as {
    id: string;
    charge_id: string;
    method: string;
    amount_cents: number;
  }[]) {
    const liquido = p.amount_cents - (estornado.get(p.id) ?? 0);
    if (liquido <= 0) continue;
    const lista = result.get(p.charge_id) ?? [];
    const existente = lista.find((l) => l.method === p.method);
    if (existente) existente.netCents += liquido;
    else lista.push({ method: p.method, netCents: liquido });
    result.set(p.charge_id, lista);
  }
  return result;
}

export async function listCharges(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  from?: string | null;
  to?: string | null;
  situacao?: string | null;
  search?: string | null;
  professionalId?: string | null;
  page?: number;
  pageSize?: number;
}): Promise<{ rows: ChargeListRow[]; total: number }> {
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
  if (input.professionalId) args["_professional_id"] = input.professionalId;
  const { data, error } = await supabase.rpc("list_charges", args as never);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as {
    charge_id: string;
    appointment_id: string;
    module_id: string;
    module_name: string;
    patient_name: string;
    professional_name: string;
    starts_at: string;
    amount_cents: number;
    received_cents: number;
    due_date: string;
    status: ChargeStatus;
    total_count: number;
  }[];
  const formas = await loadPaymentMethods(rows.map((r) => r.charge_id));
  return {
    rows: rows.map((r) => ({
      chargeId: r.charge_id,
      appointmentId: r.appointment_id,
      moduleId: r.module_id,
      moduleName: r.module_name,
      patientName: r.patient_name,
      professionalName: r.professional_name,
      startsAt: r.starts_at,
      amountCents: r.amount_cents,
      receivedCents: r.received_cents,
      dueDate: r.due_date,
      status: r.status,
      paymentMethods: formas.get(r.charge_id) ?? [],
    })),
    total: Number(rows[0]?.total_count ?? 0),
  };
}

/** Situação financeira em texto, sem inferir cobrança pela ausência de valor. */
export function chargeSituation(charge: Charge | null): {
  label: string;
  detail: string;
  pendingCents: number;
} {
  if (!charge)
    return {
      label: "Valor ainda não definido",
      detail: "Nenhuma cobrança foi criada para este atendimento.",
      pendingCents: 0,
    };
  const liquido = charge.receivedCents;
  if (charge.status === "cancelada") {
    return liquido > 0
      ? {
          label: "Devolução pendente",
          detail: `Cobrança cancelada com ${formatBRL(liquido)} ainda em poder da clínica. Registre o estorno após devolver.`,
          pendingCents: 0,
        }
      : {
          label: "Cobrança cancelada",
          detail: "Sem saldo a cobrar e sem valor a devolver.",
          pendingCents: 0,
        };
  }
  if (charge.amountCents === 0)
    return { label: "Sem cobrança", detail: "Atendimento sem valor a cobrar.", pendingCents: 0 };
  const cobravel = charge.payer === "convenio" ? charge.payableCents : charge.amountCents;
  if (charge.payer === "convenio" && cobravel === 0)
    return {
      label: "Aguardando faturamento",
      detail: `${formatBRL(charge.planExpectedCents)} esperados do convênio. Sem coparticipação do paciente.`,
      pendingCents: 0,
    };
  const pendente = cobravel - liquido;
  const convenio =
    charge.payer === "convenio"
      ? ` ${formatBRL(charge.planExpectedCents)} do convênio aguardam faturamento.`
      : "";

  if (pendente <= 0)
    return { label: "Pago", detail: `Sem saldo pendente.${convenio}`, pendingCents: 0 };
  if (liquido > 0)
    return {
      label: "Parcial",
      detail: `Faltam ${formatBRL(pendente)}.${convenio}`,
      pendingCents: pendente,
    };
  return {
    label: "Em aberto",
    detail: `Faltam ${formatBRL(pendente)}.${convenio}`,
    pendingCents: pendente,
  };

}

/* ----------------------------------------- convênios: faturamento e repasse -- */

/** Marca a cobrança de convênio como solicitada (não movimenta o caixa). */
export async function markPlanBilled(input: {
  chargeId: string;
  requestedOn?: string | null;
  protocol?: string | null;
  requestId: string;
}): Promise<boolean> {
  const args: Record<string, unknown> = {
    _charge_id: input.chargeId,
    _request_id: input.requestId,
  };
  if (input.requestedOn) args["_requested_on"] = input.requestedOn;
  if (input.protocol) args["_protocol"] = input.protocol;
  const { data, error } = await supabase.rpc("mark_charge_plan_billed", args as never);
  if (error) throw new Error(error.message);
  return Boolean(data);
}

/** Registra o repasse do convênio (parcial ou total); só este valor entra no caixa. */
export async function registerPlanPayment(input: {
  chargeId: string;
  amountCents: number;
  paidOn: string;
  method: PaymentMethod;
  notes?: string | null;
  requestId: string;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _charge_id: input.chargeId,
    _amount_cents: input.amountCents,
    _paid_on: input.paidOn,
    _method: input.method,
    _request_id: input.requestId,
  };
  if (input.notes) args["_notes"] = input.notes;
  const { data, error } = await supabase.rpc("register_plan_payment", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export interface PlanChargeRow {
  chargeId: string;
  appointmentId: string | null;
  moduleId: string;
  moduleName: string;
  patientName: string;
  planName: string;
  planOperator: string | null;
  startsAt: string | null;
  dueDate: string;
  amountCents: number;
  planExpectedCents: number;
  planReceivedCents: number;
  planBillingStatus: PlanBillingStatus;
  planRequestedOn: string | null;
  planProtocol: string | null;
  planLastReceivedOn: string | null;
  status: ChargeStatus;
}

export async function listPlanCharges(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  planId?: string | null;
  from?: string | null;
  to?: string | null;
  situacao?: string | null;
  search?: string | null;
  page?: number;
  pageSize?: number;
}): Promise<{ rows: PlanChargeRow[]; total: number }> {
  const pageSize = input.pageSize ?? 20;
  const page = input.page ?? 1;
  const args: Record<string, unknown> = {
    _clinic_id: input.clinicId,
    _limit: pageSize,
    _offset: (page - 1) * pageSize,
  };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  if (input.planId) args["_plan_id"] = input.planId;
  if (input.from) args["_from"] = input.from;
  if (input.to) args["_to"] = input.to;
  if (input.situacao) args["_situacao"] = input.situacao;
  if (input.search) args["_search"] = input.search;
  const { data, error } = await supabase.rpc("list_plan_charges", args as never);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as Record<string, never>[];
  return {
    rows: rows.map((r) => ({
      chargeId: r["charge_id"] as unknown as string,
      appointmentId: (r["appointment_id"] as unknown as string | null) ?? null,
      moduleId: r["module_id"] as unknown as string,
      moduleName: r["module_name"] as unknown as string,
      patientName: r["patient_name"] as unknown as string,
      planName: r["plan_name"] as unknown as string,
      planOperator: (r["plan_operator"] as unknown as string | null) ?? null,
      startsAt: (r["starts_at"] as unknown as string | null) ?? null,
      dueDate: r["due_date"] as unknown as string,
      amountCents: Number(r["amount_cents"]),
      planExpectedCents: Number(r["plan_expected_cents"]),
      planReceivedCents: Number(r["plan_received_cents"]),
      planBillingStatus: r["plan_billing_status"] as unknown as PlanBillingStatus,
      planRequestedOn: (r["plan_requested_on"] as unknown as string | null) ?? null,
      planProtocol: (r["plan_protocol"] as unknown as string | null) ?? null,
      planLastReceivedOn: (r["plan_last_received_on"] as unknown as string | null) ?? null,
      status: r["status"] as unknown as ChargeStatus,
    })),
    total: Number((rows[0] as Record<string, never> | undefined)?.["total_count"] ?? 0),
  };
}

export interface PlanOperatorRow {
  operador: string;
  plano: string;
  esperadoCents: number;
  recebidoCents: number;
  saldoCents: number;
}

export interface PlanFinanceSummary {
  particularRecebido: number;
  particularAberto: number;
  convenioAguardando: number;
  convenioSolicitado: number;
  convenioRecebido: number;
  convenioSaldoEsperado: number;
  porOperadora: PlanOperatorRow[];
}

export async function getPlanFinanceSummary(input: {
  clinicId: string;
  moduleIds?: string[] | null;
  from?: string | null;
  to?: string | null;
}): Promise<PlanFinanceSummary> {
  const args: Record<string, unknown> = { _clinic_id: input.clinicId };
  if (input.moduleIds) args["_module_ids"] = input.moduleIds;
  if (input.from) args["_from"] = input.from;
  if (input.to) args["_to"] = input.to;
  const { data, error } = await supabase.rpc("plan_finance_summary", args as never);
  if (error) throw new Error(error.message);
  const s = (data ?? {}) as Record<string, unknown>;
  const n = (k: string) => Number(s[k] ?? 0);
  return {
    particularRecebido: n("particularRecebido"),
    particularAberto: n("particularAberto"),
    convenioAguardando: n("convenioAguardando"),
    convenioSolicitado: n("convenioSolicitado"),
    convenioRecebido: n("convenioRecebido"),
    convenioSaldoEsperado: n("convenioSaldoEsperado"),
    porOperadora: ((s["porOperadora"] as PlanOperatorRow[] | undefined) ?? []).map((o) => ({
      operador: o.operador,
      plano: o.plano,
      esperadoCents: Number(o.esperadoCents),
      recebidoCents: Number(o.recebidoCents),
      saldoCents: Number(o.saldoCents),
    })),
  };
}

export interface ProfessionalChargeSummary {
  professionalId: string;
  professionalName: string;
  appointments: number;
  generatedCents: number;
  receivedCents: number;
  pendingCents: number;
}

/** Resumo por profissional das cobranças ativas de atendimentos (cobranças canceladas não entram). */
export async function listChargesByProfessional(input: {
  clinicId: string;
  moduleIds: string[];
  from?: string | null;
  to?: string | null;
  professionalId?: string | null;
}): Promise<ProfessionalChargeSummary[]> {
  const args: Record<string, unknown> = { _clinic_id: input.clinicId, _module_ids: input.moduleIds };
  if (input.from) args["_from"] = input.from;
  if (input.to) args["_to"] = input.to;
  if (input.professionalId) args["_professional_id"] = input.professionalId;
  const { data, error } = await supabase.rpc("charges_by_professional" as never, args as never);
  if (error) throw new Error(error["message"]);
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
    professionalId: String(r["professional_id"]),
    professionalName: String(r["professional_name"]),
    appointments: Number(r["appointments_count"] ?? 0),
    generatedCents: Number(r["generated_cents"] ?? 0),
    receivedCents: Number(r["received_cents"] ?? 0),
    pendingCents: Number(r["pending_cents"] ?? 0),
  }));
}

const KNOWN_PAYMENT_ERRORS = [
  "Sessão inválida", "Operação inválida", "Cobrança não encontrada", "Sem permissão",
  "Cobrança cancelada", "Informe", "Valor inválido", "Valor acima do saldo",
];

/** Mostra mensagens de negócio como estão; erros técnicos viram um texto claro. */
export function friendlyPaymentError(message: string): string {
  if (KNOWN_PAYMENT_ERRORS.some((k) => message.startsWith(k))) return message;
  return "Não foi possível registrar o pagamento. Nada foi salvo; confira os valores e tente novamente.";
}
