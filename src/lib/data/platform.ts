/**
 * Etapa 6B.1 — administração da plataforma (donos do SaaS).
 * Toda autorização é do banco (RPCs SECURITY DEFINER + is_platform_admin).
 * Esta área não lê pacientes, prontuários, agenda nem valores financeiros.
 */
import { supabase } from "@/integrations/supabase/client";

export const LIFECYCLE_STATUSES = ["teste", "ativa", "suspensa", "cancelada"] as const;
export type LifecycleStatus = (typeof LIFECYCLE_STATUSES)[number];

export const LIFECYCLE_LABEL: Record<LifecycleStatus, string> = {
  teste: "Em teste",
  ativa: "Ativa",
  suspensa: "Suspensa",
  cancelada: "Cancelada",
};

export function isLifecycleStatus(v: string | null | undefined): v is LifecycleStatus {
  return !!v && (LIFECYCLE_STATUSES as readonly string[]).includes(v);
}

export function lifecycleLabel(v: string | null | undefined): string {
  return isLifecycleStatus(v) ? LIFECYCLE_LABEL[v] : "—";
}

/** Clínica utilizável: apenas teste e ativa (mesma regra do servidor). */
export function isOperationalStatus(v: string | null | undefined): boolean {
  return v === "teste" || v === "ativa";
}

export interface PlatformSession {
  isAdmin: boolean;
  role: string | null;
}

export interface PlatformClinicRow {
  id: string;
  name: string;
  lifecycleStatus: string;
  createdAt: string;
  statusChangedAt: string;
  ownerEmail: string | null;
  ownerName: string | null;
  modulesTotal: number;
  modulesActive: number;
  membersActive: number;
  planName: string | null;
  commercialStatus: string | null;
  monthlyTotalCents: number | null;
  nextDueOn: string | null;
}


export interface PlatformClinicDetail extends PlatformClinicRow {
  statusReason: string | null;
  timezone: string | null;
}

export interface PlatformStatusEvent {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  createdAt: string;
  actorEmail: string | null;
}

type Json = Record<string, unknown>;

function num(v: unknown): number {
  return typeof v === "number" ? v : Number(v ?? 0);
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function strOrNull(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function toRow(r: Json): PlatformClinicRow {
  return {
    id: str(r["id"]),
    name: str(r["name"]),
    lifecycleStatus: str(r["lifecycle_status"]),
    createdAt: str(r["created_at"]),
    statusChangedAt: str(r["status_changed_at"]),
    ownerEmail: strOrNull(r["owner_email"]),
    ownerName: strOrNull(r["owner_name"]),
    modulesTotal: num(r["modules_total"]),
    modulesActive: num(r["modules_active"]),
    membersActive: num(r["members_active"]),
    planName: strOrNull(r["plan_name"]),
    commercialStatus: strOrNull(r["commercial_status"]),
    monthlyTotalCents:
      r["monthly_total_cents"] === null || r["monthly_total_cents"] === undefined
        ? null
        : Number(r["monthly_total_cents"]),
    nextDueOn: strOrNull(r["next_due_on"]),
  };
}


export async function platformSession(): Promise<PlatformSession> {
  const { data, error } = await supabase.rpc("platform_session");
  if (error) throw new Error(error.message);
  const j = (data ?? {}) as Json;
  return { isAdmin: j["is_admin"] === true, role: strOrNull(j["role"]) };
}

export async function listPlatformClinics(input: {
  search?: string;
  status?: string | null;
  page: number;
  pageSize: number;
}): Promise<{ total: number; rows: PlatformClinicRow[] }> {
  const args: { _page: number; _page_size: number; _search?: string; _status?: string } = {
    _page: input.page,
    _page_size: input.pageSize,
  };
  if (input.search?.trim()) args._search = input.search.trim();
  if (input.status) args._status = input.status;
  const { data, error } = await supabase.rpc("platform_list_clinics", args);
  if (error) throw new Error(error.message);
  const j = (data ?? {}) as Json;
  const rows = Array.isArray(j["rows"]) ? (j["rows"] as Json[]) : [];
  return { total: num(j["total"]), rows: rows.map(toRow) };
}

export async function getPlatformClinic(
  clinicId: string,
): Promise<{ clinic: PlatformClinicDetail; events: PlatformStatusEvent[] }> {
  const { data, error } = await supabase.rpc("platform_get_clinic", { _clinic_id: clinicId });
  if (error) throw new Error(error.message);
  const j = (data ?? {}) as Json;
  const c = (j["clinic"] ?? {}) as Json;
  const events = Array.isArray(j["events"]) ? (j["events"] as Json[]) : [];
  return {
    clinic: {
      ...toRow(c),
      statusReason: strOrNull(c["status_reason"]),
      timezone: strOrNull(c["timezone"]),
    },
    events: events.map((e) => ({
      id: str(e["id"]),
      fromStatus: strOrNull(e["from_status"]),
      toStatus: str(e["to_status"]),
      reason: strOrNull(e["reason"]),
      createdAt: str(e["created_at"]),
      actorEmail: strOrNull(e["actor_email"]),
    })),
  };
}

export async function setPlatformClinicStatus(input: {
  clinicId: string;
  status: LifecycleStatus;
  reason?: string | null;
  requestId: string;
}): Promise<{ status: string; changed: boolean }> {
  const args: { _clinic_id: string; _status: string; _reason?: string; _request_id?: string } = {
    _clinic_id: input.clinicId,
    _status: input.status,
    _request_id: input.requestId,
  };
  if (input.reason?.trim()) args._reason = input.reason.trim();
  const { data, error } = await supabase.rpc("platform_set_clinic_status", args);
  if (error) throw new Error(error.message);
  const j = (data ?? {}) as Json;
  return { status: str(j["status"]), changed: j["changed"] === true };
}

export function describePlatformError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("acesso restrito")) return "Esta área é exclusiva da administração da plataforma.";
  if (m.includes("permission denied") || m.includes("not exist"))
    return "Esta área é exclusiva da administração da plataforma.";
  if (m.includes("informe o motivo")) return "Informe o motivo para suspender ou cancelar a clínica.";
  if (m.includes("não encontrada")) return "Clínica não encontrada.";
  if (m.includes("failed to fetch")) return "Falha de conexão com o servidor.";
  return message;
}

export const dateTimeBR = (iso: string) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })
    : "—";

export const dateBR = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
