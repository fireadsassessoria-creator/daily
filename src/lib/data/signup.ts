/**
 * Fluxo comercial de contratação (planos públicos, criação da clínica e
 * situação da contratação). Toda validação real acontece no servidor:
 * preço, plano, cupom, e-mail e limites são recalculados lá.
 */
import { supabase } from "@/integrations/supabase/client";

export interface PublicPlan {
  id: string;
  name: string;
  description: string | null;
  monthlyPriceCents: number | null;
  includedModules: number;
  includedUsers: number;
  extraModulePriceCents: number | null;
  isDefault: boolean;
  onRequest: boolean;
}

export interface PendingWorkspace {
  clinicId: string;
  name: string;
  lifecycleStatus: string;
  commercialStatus: string | null;
  planName: string | null;
  contractedModules: number;
  monthlyTotalCents: number | null;
  nextDueOn: string | null;
  createdAt: string;
}

export interface SignupResult {
  clinicId: string;
  planName: string;
  contractedModules: number;
  monthlyTotalCents: number | null;
  commercialStatus: string;
  lifecycleStatus: string;
  couponCode: string | null;
  benefitEndsOn: string | null;
  operational: boolean;
  created: boolean;
}

type Json = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Escolha de plano vinda de /planos: só o identificador público, revalidado no servidor. */
export const PLAN_CHOICE_KEY = "daily.plano-escolhido";

/**
 * Rascunho comercial guardado no navegador entre /planos, a criação da conta e o
 * onboarding. Guarda apenas escolhas públicas: nunca preço, e-mail ou dados sensíveis.
 * O servidor recalcula plano, valor, módulos e cupom em signup_clinic.
 */
export const SIGNUP_DRAFT_KEY = "daily.contratacao-rascunho";

export interface SignupDraft {
  planId: string;
  contractedModules: number;
  couponCode: string;
}

export function saveSignupDraft(draft: SignupDraft) {
  try {
    localStorage.setItem(
      SIGNUP_DRAFT_KEY,
      JSON.stringify({
        planId: draft.planId,
        contractedModules: Math.max(1, Math.min(50, Math.trunc(draft.contractedModules) || 1)),
        couponCode: draft.couponCode.trim().toUpperCase(),
      }),
    );
  } catch {
    /* navegador sem armazenamento: o onboarding apenas não vem pré-preenchido */
  }
}

export function readSignupDraft(): SignupDraft | null {
  try {
    const raw = localStorage.getItem(SIGNUP_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SignupDraft> | null;
    const planId = typeof parsed?.planId === "string" ? parsed.planId : "";
    if (!planId) return null;
    const qtd = Number(parsed?.contractedModules ?? 1);
    return {
      planId,
      contractedModules: Math.max(1, Math.min(50, Number.isFinite(qtd) ? Math.trunc(qtd) : 1)),
      couponCode: typeof parsed?.couponCode === "string" ? parsed.couponCode : "",
    };
  } catch {
    return null;
  }
}

export function clearSignupDraft() {
  try {
    localStorage.removeItem(SIGNUP_DRAFT_KEY);
  } catch {
    /* ignorado */
  }
}

export function savePlanChoice(planId: string) {
  try {
    localStorage.setItem(PLAN_CHOICE_KEY, planId);
  } catch {
    /* navegador sem armazenamento: o onboarding apenas não vem pré-selecionado */
  }
}

export function readPlanChoice(): string | null {
  try {
    return localStorage.getItem(PLAN_CHOICE_KEY);
  } catch {
    return null;
  }
}

export function clearPlanChoice() {
  try {
    localStorage.removeItem(PLAN_CHOICE_KEY);
  } catch {
    /* ignorado */
  }
}

export async function listPublicPlans(): Promise<PublicPlan[]> {
  const { data, error } = await supabase.rpc("public_list_plans");
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? (data as Json[]) : []).map((p) => ({
    id: str(p["id"]),
    name: str(p["name"]),
    description: strOrNull(p["description"]),
    monthlyPriceCents: numOrNull(p["monthly_price_cents"]),
    includedModules: num(p["included_modules"]),
    includedUsers: num(p["included_users"]),
    extraModulePriceCents: numOrNull(p["extra_module_price_cents"]),
    isDefault: p["is_default"] === true,
    onRequest: p["on_request"] === true,
  }));
}

/** Prévia local do valor mensal; o servidor recalcula ao contratar. */
export function monthlyTotalCents(plan: PublicPlan | null | undefined, contractedModules: number): number | null {
  if (!plan || plan.monthlyPriceCents === null) return null;
  const extras = Math.max(contractedModules - plan.includedModules, 0);
  return plan.monthlyPriceCents + extras * (plan.extraModulePriceCents ?? 0);
}

export async function signupClinic(input: {
  clinicName: string;
  moduleName: string;
  moduleColor: string;
  planId: string;
  contractedModules: number;
  couponCode?: string | null;
  requestId: string;
}): Promise<SignupResult> {
  const args: {
    _clinic_name: string;
    _module_name: string;
    _plan_id: string;
    _request_id: string;
    _contracted_modules: number;
    _module_color: string;
    _coupon_code?: string;
  } = {
    _clinic_name: input.clinicName.trim(),
    _module_name: input.moduleName.trim(),
    _plan_id: input.planId,
    _request_id: input.requestId,
    _contracted_modules: input.contractedModules,
    _module_color: input.moduleColor,
  };
  if (input.couponCode?.trim()) args._coupon_code = input.couponCode.trim();
  const { data, error } = await supabase.rpc("signup_clinic", args);
  if (error) throw new Error(error.message);
  const j = (data ?? {}) as Json;
  return {
    clinicId: str(j["clinic_id"]),
    planName: str(j["plan_name"]),
    contractedModules: num(j["contracted_modules"]),
    monthlyTotalCents: numOrNull(j["monthly_total_cents"]),
    commercialStatus: str(j["commercial_status"]),
    lifecycleStatus: str(j["lifecycle_status"]),
    couponCode: strOrNull(j["coupon_code"]),
    benefitEndsOn: strOrNull(j["benefit_ends_on"]),
    operational: j["operational"] === true,
    created: j["created"] === true,
  };
}

export async function listPendingWorkspaces(): Promise<PendingWorkspace[]> {
  const { data, error } = await supabase.rpc("my_pending_workspaces");
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? (data as Json[]) : []).map((w) => ({
    clinicId: str(w["clinic_id"]),
    name: str(w["name"]),
    lifecycleStatus: str(w["lifecycle_status"]),
    commercialStatus: strOrNull(w["commercial_status"]),
    planName: strOrNull(w["plan_name"]),
    contractedModules: num(w["contracted_modules"]),
    monthlyTotalCents: numOrNull(w["monthly_total_cents"]),
    nextDueOn: strOrNull(w["next_due_on"]),
    createdAt: str(w["created_at"]),
  }));
}

export function describeSignupError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("cupom")) return message;
  if (m.includes("sob consulta")) return message;
  if (m.includes("plano indisponível")) return "Plano indisponível para contratação.";
  if (m.includes("failed to fetch") || m.includes("networkerror"))
    return "Falha de conexão com o servidor. Tente novamente.";
  if (m.includes("duplicate key")) return "Esta contratação já foi registrada.";
  return message;
}
