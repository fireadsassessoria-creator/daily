/**
 * Etapa 6B.2 — gestão comercial manual (planos, assinaturas e limites).
 * Toda autorização é do banco (RPCs SECURITY DEFINER). Nenhuma informação
 * clínica, financeira ou de agenda circula por aqui.
 */
import { supabase } from "@/integrations/supabase/client";

export const COMMERCIAL_STATUSES = [
  "teste",
  "ativa",
  "pagamento_pendente",
  "suspensa",
  "cancelada",
] as const;
export type CommercialStatus = (typeof COMMERCIAL_STATUSES)[number];

export const COMMERCIAL_LABEL: Record<CommercialStatus, string> = {
  teste: "Em teste",
  ativa: "Ativa",
  pagamento_pendente: "Pagamento pendente",
  suspensa: "Suspensa",
  cancelada: "Cancelada",
};

export function commercialLabel(v: string | null | undefined): string {
  return v && v in COMMERCIAL_LABEL ? COMMERCIAL_LABEL[v as CommercialStatus] : "—";
}

export interface CommercialPlan {
  id: string;
  name: string;
  description: string | null;
  monthlyPriceCents: number | null;
  includedModules: number;
  includedUsers: number;
  trialDays: number;
  extraModulePriceCents: number | null;
  extraUserPriceCents: number | null;
  isDefault: boolean;
  active: boolean;
}

export interface Subscription {
  planId: string;
  commercialStatus: string;
  startedOn: string | null;
  trialEndsOn: string | null;
  nextDueOn: string | null;
  benefitEndsOn: string | null;
  contractedModules: number;
  moduleLimit: number;
  userLimit: number;
  adminNotes: string | null;
}

export interface CommercialCoupon {
  code: string;
  discountPercent: number;
  benefitEndsOn: string | null;
}

export interface CommercialUsage {
  modulesActive: number;
  usersActive: number;
  invitesPending: number;
}


export interface SubscriptionEvent {
  id: string;
  action: string;
  reason: string | null;
  createdAt: string;
  actorEmail: string | null;
}

type Json = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

function toPlan(p: Json): CommercialPlan {
  return {
    id: str(p["id"]),
    name: str(p["name"]),
    description: strOrNull(p["description"]),
    monthlyPriceCents: numOrNull(p["monthly_price_cents"]),
    includedModules: num(p["included_modules"]),
    includedUsers: num(p["included_users"]),
    trialDays: num(p["trial_days"]),
    extraModulePriceCents: numOrNull(p["extra_module_price_cents"]),
    extraUserPriceCents: numOrNull(p["extra_user_price_cents"]),
    isDefault: p["is_default"] === true,
    active: p["active"] === true,
  };
}

function toSubscription(s: Json | null): Subscription | null {
  if (!s) return null;
  return {
    planId: str(s["plan_id"]),
    commercialStatus: str(s["commercial_status"]),
    startedOn: strOrNull(s["started_on"]),
    trialEndsOn: strOrNull(s["trial_ends_on"]),
    nextDueOn: strOrNull(s["next_due_on"]),
    benefitEndsOn: strOrNull(s["benefit_ends_on"]),
    contractedModules: num(s["contracted_modules"]) || 1,
    moduleLimit: num(s["module_limit"]),
    userLimit: num(s["user_limit"]),
    adminNotes: strOrNull(s["admin_notes"]),
  };
}

function toCoupon(c: Json | null | undefined): CommercialCoupon | null {
  if (!c || typeof c !== "object") return null;
  const code = strOrNull(c["code"]);
  if (!code) return null;
  return {
    code,
    discountPercent: num(c["discount_percent"]),
    benefitEndsOn: strOrNull(c["benefit_ends_on"]),
  };
}


function toUsage(u: Json | null): CommercialUsage {
  return {
    modulesActive: num(u?.["modules_active"]),
    usersActive: num(u?.["users_active"]),
    invitesPending: num(u?.["invites_pending"]),
  };
}

export async function listPlans(): Promise<CommercialPlan[]> {
  const { data, error } = await supabase.rpc("platform_list_plans");
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? (data as Json[]) : []).map(toPlan);
}

export async function savePlan(input: {
  planId?: string | null;
  name: string;
  description?: string | null;
  monthlyPriceCents?: number | null;
  includedModules: number;
  includedUsers: number;
  trialDays: number;
  extraModulePriceCents?: number | null;
  extraUserPriceCents?: number | null;
}): Promise<void> {
  const args: {
    _name: string;
    _included_modules: number;
    _included_users: number;
    _trial_days: number;
    _plan_id?: string;
    _description?: string;
    _monthly_price_cents?: number;
    _extra_module_price_cents?: number;
    _extra_user_price_cents?: number;
  } = {
    _name: input.name,
    _included_modules: input.includedModules,
    _included_users: input.includedUsers,
    _trial_days: input.trialDays,
  };
  if (input.planId) args._plan_id = input.planId;
  if (input.description?.trim()) args._description = input.description.trim();
  if (typeof input.monthlyPriceCents === "number") args._monthly_price_cents = input.monthlyPriceCents;
  if (typeof input.extraModulePriceCents === "number") args._extra_module_price_cents = input.extraModulePriceCents;
  if (typeof input.extraUserPriceCents === "number") args._extra_user_price_cents = input.extraUserPriceCents;
  const { error } = await supabase.rpc("platform_save_plan", args);
  if (error) throw new Error(error.message);
}

export async function setPlanActive(planId: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc("platform_set_plan_active", { _plan_id: planId, _active: active });
  if (error) throw new Error(error.message);
}

export async function getPlatformSubscription(clinicId: string): Promise<{
  subscription: Subscription | null;
  plan: CommercialPlan | null;
  usage: CommercialUsage;
  plans: CommercialPlan[];
  events: SubscriptionEvent[];
  monthlyTotalCents: number | null;
  coupon: CommercialCoupon | null;
}> {
  const { data, error } = await supabase.rpc("platform_get_subscription", { _clinic_id: clinicId });
  if (error) throw new Error(error.message);
  const j = (data ?? {}) as Json;
  const planRaw = j["plan"] as Json | null;
  const events = Array.isArray(j["events"]) ? (j["events"] as Json[]) : [];
  return {
    subscription: toSubscription((j["subscription"] ?? null) as Json | null),
    plan: planRaw ? toPlan(planRaw) : null,
    usage: toUsage((j["usage"] ?? null) as Json | null),
    plans: (Array.isArray(j["plans"]) ? (j["plans"] as Json[]) : []).map(toPlan),
    monthlyTotalCents: numOrNull(j["monthly_total_cents"]),
    coupon: toCoupon((j["coupon"] ?? null) as Json | null),
    events: events.map((e) => ({
      id: str(e["id"]),
      action: str(e["action"]),
      reason: strOrNull(e["reason"]),
      createdAt: str(e["created_at"]),
      actorEmail: strOrNull(e["actor_email"]),
    })),
  };
}

export const COMMERCIAL_ACTIONS = [
  { value: "confirmar_pagamento", label: "Confirmar pagamento e ativar", requerMotivo: false },
  { value: "pagamento_pendente", label: "Marcar pagamento pendente", requerMotivo: true },
  { value: "suspender", label: "Suspender", requerMotivo: true },
  { value: "cancelar", label: "Cancelar", requerMotivo: true },
] as const;

export type CommercialAction = (typeof COMMERCIAL_ACTIONS)[number]["value"];

/** Ação comercial da plataforma: assinatura e acesso mudam na mesma transação. */
export async function platformCommercialAction(input: {
  clinicId: string;
  action: CommercialAction;
  reason?: string | null;
}): Promise<boolean> {
  const args: { _clinic_id: string; _action: string; _request_id: string; _reason?: string } = {
    _clinic_id: input.clinicId,
    _action: input.action,
    _request_id: crypto.randomUUID(),
  };
  if (input.reason?.trim()) args._reason = input.reason.trim();
  const { data, error } = await supabase.rpc("platform_commercial_action", args);
  if (error) throw new Error(error.message);
  return ((data ?? {}) as Json)["changed"] === true;
}


export async function updateSubscription(input: {
  clinicId: string;
  planId: string;
  commercialStatus: string;
  moduleLimit: number;
  userLimit: number;
  trialEndsOn?: string | null;
  nextDueOn?: string | null;
  adminNotes?: string | null;
  reason?: string | null;
}): Promise<boolean> {
  const args: {
    _clinic_id: string;
    _plan_id: string;
    _commercial_status: string;
    _module_limit: number;
    _user_limit: number;
    _request_id: string;
    _trial_ends_on?: string;
    _next_due_on?: string;
    _admin_notes?: string;
    _reason?: string;
  } = {
    _clinic_id: input.clinicId,
    _plan_id: input.planId,
    _commercial_status: input.commercialStatus,
    _module_limit: input.moduleLimit,
    _user_limit: input.userLimit,
    _request_id: crypto.randomUUID(),
  };
  if (input.trialEndsOn) args._trial_ends_on = input.trialEndsOn;
  if (input.nextDueOn) args._next_due_on = input.nextDueOn;
  if (input.adminNotes?.trim()) args._admin_notes = input.adminNotes.trim();
  if (input.reason?.trim()) args._reason = input.reason.trim();
  const { data, error } = await supabase.rpc("platform_update_subscription", args);
  if (error) throw new Error(error.message);
  return ((data ?? {}) as Json)["changed"] === true;
}

export async function clinicSubscriptionOverview(clinicId: string): Promise<{
  subscription: Subscription | null;
  planName: string | null;
  planDescription: string | null;
  usage: CommercialUsage;
  monthlyTotalCents: number | null;
  coupon: CommercialCoupon | null;
}> {
  const { data, error } = await supabase.rpc("clinic_subscription_overview", { _clinic_id: clinicId });
  if (error) throw new Error(error.message);
  const j = (data ?? {}) as Json;
  const plan = (j["plan"] ?? null) as Json | null;
  return {
    subscription: toSubscription((j["subscription"] ?? null) as Json | null),
    planName: plan ? strOrNull(plan["name"]) : null,
    planDescription: plan ? strOrNull(plan["description"]) : null,
    usage: toUsage((j["usage"] ?? null) as Json | null),
    monthlyTotalCents: numOrNull(j["monthly_total_cents"]),
    coupon: toCoupon((j["coupon"] ?? null) as Json | null),
  };
}


export const brl = (cents: number | null | undefined) =>
  cents === null || cents === undefined
    ? "Não definido"
    : (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Converte "1.234,56" ou "1234.56" em centavos; vazio vira null. */
export function parseBrlToCents(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export const centsToInput = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? "" : (cents / 100).toFixed(2).replace(".", ",");

export const dateOnlyBR = (v: string | null | undefined) =>
  v ? new Date(`${v}T12:00:00`).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
