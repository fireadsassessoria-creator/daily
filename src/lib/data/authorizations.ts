/**
 * Autorizações de convênio (guias com sessões), fechamento por paciente e notas.
 * Regras de permissão, saldo e duplicidade ficam no banco.
 */
import { supabase } from "@/integrations/supabase/client";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? null : String(v));
const n = (v: unknown) => Number(v ?? 0);

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw new Error(error.message);
  return data;
}

export interface PatientAuthorization {
  id: string;
  patientPlanId: string;
  planName: string;
  specialtyId: string | null;
  specialtyName: string | null;
  number: string;
  validFrom: string;
  validUntil: string;
  totalSessions: number;
  priorUsedSessions: number;
  usedSessions: number;
  remainingSessions: number;
  unitPriceCents: number;
  totalCents: number;
  status: "ativa" | "cancelada";
  notes: string | null;
  invoicedSessions: number;
  items: AuthorizationItem[];
}

export interface AuthorizationItem {
  id: string;
  specialtyId: string | null;
  specialtyName: string | null;
  totalSessions: number;
  priorUsedSessions: number;
  unitPriceCents: number;
  usedSessions: number;
  reservedSessions: number;
  pendingSessions: number;
}

export async function listPatientAuthorizations(patientId: string): Promise<PatientAuthorization[]> {
  const data = (await rpc("list_patient_authorizations", { _patient_id: patientId })) as Row[] | null;
  return (data ?? []).map((r) => ({
    id: String(r["id"]),
    patientPlanId: String(r["patient_plan_id"]),
    planName: String(r["plan_name"]),
    specialtyId: s(r["specialty_id"]),
    specialtyName: s(r["specialty_name"]),
    number: String(r["number"]),
    validFrom: String(r["valid_from"]),
    validUntil: String(r["valid_until"]),
    totalSessions: n(r["total_sessions"]),
    priorUsedSessions: n(r["prior_used_sessions"]),
    usedSessions: n(r["used_sessions"]),
    remainingSessions: n(r["remaining_sessions"]),
    unitPriceCents: n(r["unit_price_cents"]),
    totalCents: n(r["total_cents"]),
    status: r["status"] as "ativa" | "cancelada",
    notes: s(r["notes"]),
    invoicedSessions: n(r["invoiced_sessions"]),
    items: ((r["items"] as Row[] | null) ?? []).map((i) => ({
      id: String(i["id"]),
      specialtyId: s(i["specialty_id"]),
      specialtyName: s(i["specialty_name"]),
      totalSessions: n(i["total_sessions"]),
      priorUsedSessions: n(i["prior_used_sessions"]),
      unitPriceCents: n(i["unit_price_cents"]),
      usedSessions: n(i["used_sessions"]),
      reservedSessions: n(i["reserved_sessions"]),
      pendingSessions: n(i["pending_sessions"]),
    })),
  }));
}

export async function savePatientAuthorization(input: {
  id?: string | null;
  patientPlanId: string;
  number: string;
  validFrom: string;
  validUntil: string;
  items: { id?: string | null; specialtyId: string | null; totalSessions: number; priorUsedSessions: number; unitPriceCents: number }[];
  notes?: string | null;
  status: "ativa" | "cancelada";
}): Promise<string> {
  const args: Record<string, unknown> = {
    _patient_plan_id: input.patientPlanId,
    _number: input.number,
    _valid_from: input.validFrom,
    _valid_until: input.validUntil,
    _items: input.items.map((i) => ({
      id: i.id ?? null,
      specialty_id: i.specialtyId,
      total_sessions: i.totalSessions,
      prior_used_sessions: i.priorUsedSessions,
      unit_price_cents: i.unitPriceCents,
    })),
    _status: input.status,
  };
  if (input.notes) args["_notes"] = input.notes;
  if (input.id) args["_id"] = input.id;
  return String(await rpc("save_patient_authorization_items", args));
}

/** Alerta quando restam ≤3 sessões ou faltam ≤15 dias para o fim da vigência. */
export function authorizationAlert(a: PatientAuthorization, today: string): string | null {
  if (a.status !== "ativa") return null;
  if (a.validUntil < today) return "Autorização vencida";
  if (a.remainingSessions <= 0) return "Sessões esgotadas";
  const dias = Math.round((Date.parse(a.validUntil) - Date.parse(today)) / 86400000);
  const partes: string[] = [];
  if (a.remainingSessions <= 3) partes.push(`restam ${a.remainingSessions} sessão(ões)`);
  if (dias <= 15) partes.push(`vence em ${dias} dia(s)`);
  return partes.length ? `Atenção: ${partes.join(" e ")} — solicitar nova guia à família` : null;
}

export interface ClosingSession {
  chargeId: string;
  moduleId: string;
  moduleName: string;
  patientId: string;
  patientName: string;
  planId: string;
  planName: string;
  authorizationNumber: string | null;
  sessionDate: string;
  amountCents: number;
}

export async function listPlanClosing(input: {
  clinicId: string;
  moduleIds: string[];
  competence: string;
}): Promise<ClosingSession[]> {
  const data = (await rpc("list_plan_closing", {
    _clinic_id: input.clinicId,
    _module_ids: input.moduleIds,
    _competence: input.competence,
  })) as Row[] | null;
  return (data ?? []).map((r) => ({
    chargeId: String(r["charge_id"]),
    moduleId: String(r["module_id"]),
    moduleName: String(r["module_name"]),
    patientId: String(r["patient_id"]),
    patientName: String(r["patient_name"]),
    planId: String(r["plan_id"]),
    planName: String(r["plan_name"]),
    authorizationNumber: s(r["authorization_number"]),
    sessionDate: String(r["session_date"]),
    amountCents: n(r["amount_cents"]),
  }));
}

export async function createPlanInvoice(input: {
  chargeIds: string[];
  number: string;
  competence: string;
  issuedOn: string;
  expectedOn?: string | null;
  requestId: string;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _charge_ids: input.chargeIds,
    _number: input.number,
    _competence: input.competence,
    _issued_on: input.issuedOn,
    _request_id: input.requestId,
  };
  if (input.expectedOn) args["_expected_on"] = input.expectedOn;
  return String(await rpc("create_plan_invoice", args));
}

export interface PlanInvoice {
  id: string;
  moduleId: string;
  moduleName: string;
  patientName: string;
  planName: string;
  number: string;
  competence: string;
  issuedOn: string;
  expectedOn: string | null;
  amountCents: number;
  receivedCents: number;
  sessions: number;
  status: "emitida" | "recebida_parcial" | "recebida" | "cancelada";
}

export async function listPlanInvoices(input: {
  clinicId: string;
  moduleIds: string[];
  situacao?: "aberta" | "recebida" | null;
}): Promise<PlanInvoice[]> {
  const args: Record<string, unknown> = { _clinic_id: input.clinicId, _module_ids: input.moduleIds };
  if (input.situacao) args["_situacao"] = input.situacao;
  const data = (await rpc("list_plan_invoices", args)) as Row[] | null;
  return (data ?? []).map((r) => ({
    id: String(r["id"]),
    moduleId: String(r["module_id"]),
    moduleName: String(r["module_name"]),
    patientName: String(r["patient_name"]),
    planName: String(r["plan_name"]),
    number: String(r["number"]),
    competence: String(r["competence"]),
    issuedOn: String(r["issued_on"]),
    expectedOn: s(r["expected_on"]),
    amountCents: n(r["amount_cents"]),
    receivedCents: n(r["received_cents"]),
    sessions: n(r["sessions"]),
    status: r["status"] as PlanInvoice["status"],
  }));
}

export async function registerPlanInvoicePayment(input: {
  invoiceId: string;
  amountCents: number;
  paidOn: string;
  method: string;
  notes?: string | null;
  requestId: string;
}): Promise<number> {
  const args: Record<string, unknown> = {
    _invoice_id: input.invoiceId,
    _amount_cents: input.amountCents,
    _paid_on: input.paidOn,
    _method: input.method,
    _request_id: input.requestId,
  };
  if (input.notes) args["_notes"] = input.notes;
  return n(await rpc("register_plan_invoice_payment", args));
}

export async function cancelPlanInvoice(invoiceId: string, reason: string): Promise<void> {
  await rpc("cancel_plan_invoice", { _invoice_id: invoiceId, _reason: reason });
}

export interface AppointmentAuthorization {
  itemId: string | null;
  number: string | null;
  planName: string;
  specialtyName: string | null;
  linked: boolean;
  hasCharge: boolean;
  sessionNumber: number | null;
  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;
  reservedSessions: number;
  pendingSessions: number;
  reservationState: "utilizada" | "reservada" | "liberada" | "falta_pendente" | null;
  validUntil: string | null;
  specialtyId: string | null;
  effectiveSpecialtyId: string | null;
  unitPriceCents: number;
  patientPlanId: string | null;
}

/** Guia do atendimento: item ligado à cobrança, senão o escolhido no agendamento (saldo do item). */
export async function getAppointmentAuthorization(appointmentId: string): Promise<AppointmentAuthorization | null> {
  const r = (await rpc("get_appointment_authorization", { _appointment_id: appointmentId })) as Row | null;
  if (!r) return null;
  return {
    itemId: s(r["item_id"]),
    number: s(r["number"]),
    planName: String(r["plan_name"] ?? ""),
    specialtyName: s(r["specialty_name"]),
    linked: Boolean(r["linked"]),
    hasCharge: Boolean(r["has_charge"]),
    sessionNumber: r["session_number"] == null ? null : n(r["session_number"]),
    totalSessions: n(r["total_sessions"]),
    usedSessions: n(r["used_sessions"]),
    remainingSessions: n(r["remaining_sessions"]),
    reservedSessions: n(r["reserved_sessions"]),
    pendingSessions: n(r["pending_sessions"]),
    reservationState: (s(r["reservation_state"]) as AppointmentAuthorization["reservationState"]) ?? null,
    validUntil: s(r["valid_until"]),
    specialtyId: s(r["specialty_id"]),
    effectiveSpecialtyId: s(r["effective_specialty_id"]),
    unitPriceCents: n(r["unit_price_cents"]),
    patientPlanId: s(r["patient_plan_id"]),
  };
}

/** Lança a cobrança de convênio do item reservado (idempotente; não registra recebimento). */
export async function launchAppointmentPlanCharge(appointmentId: string, copayCents: number, description: string | null, dueDate: string | null): Promise<string> {
  return String(await rpc("launch_appointment_plan_charge", { _appointment_id: appointmentId, _copay_cents: copayCents, _description: description, _due_date: dueDate }));
}

export interface AuthorizationOption {
  itemId: string;
  number: string;
  planName: string;
  specialtyName: string | null;
  validUntil: string;
  usedSessions: number;
  totalSessions: number;
  reservedSessions: number;
  pendingSessions: number;
  remainingSessions: number;
}

/** Itens de guia ativos, vigentes, da especialidade e com saldo (mesma regra da cobrança). */
export async function listAuthorizationOptions(input: {
  patientId: string; moduleId: string; day: string; specialtyId: string; appointmentId?: string | null;
}): Promise<AuthorizationOption[]> {
  const data = (await rpc("list_appointment_authorization_options", {
    _patient_id: input.patientId, _module_id: input.moduleId, _day: input.day,
    _specialty_id: input.specialtyId, _appointment_id: input.appointmentId ?? null,
  })) as Row[] | null;
  return (data ?? []).map((r) => ({
    itemId: String(r["item_id"]),
    number: String(r["number"]),
    planName: String(r["plan_name"] ?? ""),
    specialtyName: s(r["specialty_name"]),
    validUntil: String(r["valid_until"]),
    usedSessions: n(r["used_sessions"]),
    totalSessions: n(r["total_sessions"]),
    reservedSessions: n(r["reserved_sessions"]),
    pendingSessions: n(r["pending_sessions"]),
    remainingSessions: n(r["remaining_sessions"]),
  }));
}

/** Grava especialidade e guia do agendamento: reserva 1 sessão (não a conta como utilizada). */
export async function setAppointmentAuthorization(appointmentId: string, specialtyId: string | null, itemId: string | null): Promise<void> {
  await rpc("set_appointment_authorization", { _appointment_id: appointmentId, _specialty_id: specialtyId, _item_id: itemId });
}
