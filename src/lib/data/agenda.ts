/**
 * Etapa 3A — pacientes e agenda operacional.
 * Toda a autorização real é do banco (RLS, gatilhos e RPCs). Aqui só
 * consultamos, gravamos e traduzimos as respostas para o português.
 */
import { supabase } from "@/integrations/supabase/client";

export const CLINIC_TZ = "America/Sao_Paulo";

export type AppointmentStatus =
  | "agendado"
  | "confirmado"
  | "chegou"
  | "em_atendimento"
  | "concluido"
  | "faltou"
  | "cancelado";

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  agendado: "Agendado",
  confirmado: "Confirmado",
  chegou: "Chegou",
  em_atendimento: "Em atendimento",
  concluido: "Concluído",
  faltou: "Faltou",
  cancelado: "Cancelado",
};

export const ACTIVE_STATUSES: AppointmentStatus[] = [
  "agendado",
  "confirmado",
  "chegou",
  "em_atendimento",
  "concluido",
  "faltou",
];

export interface Patient {
  id: string;
  clinicId: string;
  moduleId: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  email: string | null;
  notes: string | null;
  active: boolean;
  createdAt: string;
  /** responsável padrão escolhido no cadastro; nulo em cadastros antigos (tratar como particular) */
  payerType: "particular" | "convenio" | null;
  preferredPlanId: string | null;
}

export interface Appointment {
  id: string;
  clinicId: string;
  moduleId: string;
  patientId: string;
  patientName: string;
  professionalId: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  notes: string | null;
  arrivedAt: string | null;
  cancelReason: string | null;
  originAppointmentId: string | null;
  allowOverlap: boolean;
}

export interface Availability {
  id: string;
  clinicId: string;
  professionalId: string;
  moduleId: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
}

export interface Block {
  id: string;
  clinicId: string;
  professionalId: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
}

/* ---------------------------------------------------------------- fuso ---- */

function tzParts(date: Date, tz: string) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const map: Record<string, number> = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== "literal") map[p.type] = Number(p.value);
  }
  return map as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

function tzOffsetMs(date: Date, tz: string) {
  const p = tzParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour === 24 ? 0 : p.hour, p.minute, p.second);
  return asUtc - date.getTime();
}

/** "2026-09-04" + minutos do dia (no fuso da clínica) → instante real. */
export function zonedToInstant(dayISO: string, minutes: number, tz = CLINIC_TZ): Date {
  const [y, m, d] = dayISO.split("-").map(Number);
  const naive = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, Math.floor(minutes / 60), minutes % 60, 0);
  let guess = new Date(naive - tzOffsetMs(new Date(naive), tz));
  // segunda passada resolve mudanças de offset
  guess = new Date(naive - tzOffsetMs(guess, tz));
  return guess;
}

/** Instante → dia e minutos no fuso da clínica. */
export function instantToZoned(value: string | Date, tz = CLINIC_TZ) {
  const date = typeof value === "string" ? new Date(value) : value;
  const p = tzParts(date, tz);
  const day = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  const hour = p.hour === 24 ? 0 : p.hour;
  return { day, minutes: hour * 60 + p.minute };
}

export function dayISO(date: Date, tz = CLINIC_TZ): string {
  return instantToZoned(date, tz).day;
}

export function minutesToHHMM(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function hhmmToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** Horário do agendamento formatado no fuso da clínica. */
export function timeLabel(value: string, tz = CLINIC_TZ): string {
  return minutesToHHMM(instantToZoned(value, tz).minutes);
}

export function durationMinutes(startsAt: string, endsAt: string): number {
  return Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60000);
}

export const WEEKDAY_LABEL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Dia da semana (0-6) de uma data ISO no fuso da clínica. */
export function weekdayOf(dayISOValue: string): number {
  const [y, m, d] = dayISOValue.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

export function addDaysISO(dayISOValue: string, days: number): string {
  const [y, m, d] = dayISOValue.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatDayLong(dayISOValue: string): string {
  const [y, m, d] = dayISOValue.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).toLocaleDateString("pt-BR", {
    timeZone: "UTC",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export function formatDayShort(value: string): string {
  const { day } = instantToZoned(value);
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

/* --------------------------------------------------------------- erros ---- */

export function describeAgendaError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("appointments_no_overlap") || m.includes("exclusion constraint"))
    // Nunca revelar paciente ou módulo de um conflito que a pessoa não pode ver.
    return "Profissional indisponível neste horário.";
  if (m.includes("appointments_request_idx") || m.includes("patients_request_idx"))
    return "Este registro já foi criado.";
  if (m.includes("fora da disponibilidade")) return "Horário fora da disponibilidade do profissional neste módulo.";
  if (m.includes("indisponível neste horário")) return "Profissional indisponível neste horário.";
  if (m.includes("exclusão bloqueada") || m.includes("convênio ativo") || m.includes("particular ou convênio"))
    return message.replace(/^.*?(Exclusão bloqueada|Selecione um convênio|Escolha se)/, "$1");
  if (m.includes("row-level security") || m.includes("permission denied") || m.includes("sem permissão"))
    return "Sem permissão para esta ação neste módulo.";
  if (m.includes("failed to fetch") || m.includes("load failed") || m.includes("network"))
    return "Falha de conexão com o servidor.";
  return message;
}

/* ------------------------------------------------------------ consultas ---- */

interface PatientRow {
  id: string;
  clinic_id: string;
  module_id: string;
  name: string;
  phone: string | null;
  birth_date: string | null;
  email: string | null;
  notes: string | null;
  active: boolean;
  created_at: string;
  payer_type?: string | null;
  preferred_plan_id?: string | null;
}

const toPatient = (r: PatientRow): Patient => ({
  id: r.id,
  clinicId: r.clinic_id,
  moduleId: r.module_id,
  name: r.name,
  phone: r.phone,
  birthDate: r.birth_date,
  email: r.email,
  notes: r.notes,
  active: r.active,
  createdAt: r.created_at,
  payerType: r.payer_type === "convenio" || r.payer_type === "particular" ? r.payer_type : null,
  preferredPlanId: r.preferred_plan_id ?? null,
});

export const PATIENT_COLUMNS = "id, clinic_id, module_id, name, phone, birth_date, email, notes, active, created_at, payer_type, preferred_plan_id";

export interface PatientQuery {
  moduleIds: string[];
  search?: string;
  situacao?: "todos" | "ativos" | "inativos";
  from?: string | undefined;
  to?: string | undefined;
  page?: number;
  pageSize?: number;
}

export async function listPatients(q: PatientQuery): Promise<{ rows: Patient[]; total: number }> {
  if (q.moduleIds.length === 0) return { rows: [], total: 0 };
  const page = q.page ?? 0;
  const size = q.pageSize ?? 20;
  let query = supabase
    .from("patients")
    .select(PATIENT_COLUMNS, { count: "exact" })
    .in("module_id", q.moduleIds)
    .order("name")
    .range(page * size, page * size + size - 1);

  const termo = (q.search ?? "").trim();
  if (termo) {
    const digits = termo.replace(/\D/g, "");
    query = digits.length >= 3 ? query.or(`name.ilike.%${termo}%,phone.ilike.%${digits}%`) : query.ilike("name", `%${termo}%`);
  }
  if (q.situacao === "ativos") query = query.eq("active", true);
  if (q.situacao === "inativos") query = query.eq("active", false);
  if (q.from) query = query.gte("created_at", zonedToInstant(q.from, 0).toISOString());
  if (q.to) query = query.lt("created_at", zonedToInstant(addDaysISO(q.to, 1), 0).toISOString());

  const { data, error, count } = await query;
  if (error) throw new Error(error.message);
  return { rows: (data ?? []).map((r) => toPatient(r as PatientRow)), total: count ?? 0 };
}

/** Cadastros parecidos no mesmo módulo (nome ou telefone) — nunca unidos automaticamente. */
export async function findSimilarPatients(moduleId: string, name: string, phone: string): Promise<Patient[]> {
  const nome = name.trim();
  const digits = phone.replace(/\D/g, "");
  if (nome.length < 3 && digits.length < 8) return [];
  const filtros: string[] = [];
  if (nome.length >= 3) filtros.push(`name.ilike.%${nome}%`);
  if (digits.length >= 8) filtros.push(`phone.ilike.%${digits}%`);
  const { data, error } = await supabase
    .from("patients")
    .select(PATIENT_COLUMNS)
    .eq("module_id", moduleId)
    .or(filtros.join(","))
    .limit(5);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => toPatient(r as PatientRow));
}

export async function getPatient(id: string): Promise<Patient | null> {
  const { data, error } = await supabase.from("patients").select(PATIENT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toPatient(data as PatientRow) : null;
}

export interface PatientInput {
  name: string;
  phone: string;
  birthDate: string;
  email: string;
  notes: string;
  active: boolean;
}

export async function createPatient(
  clinicId: string,
  moduleId: string,
  input: PatientInput,
  requestId: string,
): Promise<Patient> {
  const payload = {
    clinic_id: clinicId,
    module_id: moduleId,
    name: input.name.trim(),
    phone: input.phone.trim() || null,
    birth_date: input.birthDate || null,
    email: input.email.trim() || null,
    notes: input.notes.trim() || null,
    active: input.active,
    request_id: requestId,
  };
  const { data, error } = await supabase.from("patients").insert(payload).select(PATIENT_COLUMNS).maybeSingle();
  if (error) {
    // Reenvio da mesma tentativa não cria um segundo cadastro.
    if (error.message.toLowerCase().includes("patients_request_idx")) {
      const { data: existente } = await supabase
        .from("patients")
        .select(PATIENT_COLUMNS)
        .eq("module_id", moduleId)
        .eq("request_id", requestId)
        .maybeSingle();
      if (existente) return toPatient(existente as PatientRow);
    }
    throw new Error(error.message);
  }
  if (!data) throw new Error("Cadastro gravado, mas não foi possível lê-lo de volta.");
  return toPatient(data as PatientRow);
}

/** Cadastro/edição atômicos: paciente + escolha Particular/Convênio + vínculo do convênio. */
export async function savePatient(input: {
  patientId: string | null;
  clinicId: string;
  moduleId: string;
  data: PatientInput;
  payer: "particular" | "convenio";
  planId: string | null;
  requestId: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc("save_patient" as never, {
    _patient_id: input.patientId,
    _clinic_id: input.clinicId,
    _module_id: input.moduleId,
    _name: input.data.name,
    _phone: input.data.phone,
    _birth_date: input.data.birthDate || null,
    _email: input.data.email,
    _notes: input.data.notes,
    _active: input.data.active,
    _payer: input.payer,
    _plan_id: input.payer === "convenio" ? input.planId : null,
    _request_id: input.requestId,
  } as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

export async function updatePatient(id: string, input: PatientInput): Promise<void> {
  const { error } = await supabase
    .from("patients")
    .update({
      name: input.name.trim(),
      phone: input.phone.trim() || null,
      birth_date: input.birthDate || null,
      email: input.email.trim() || null,
      notes: input.notes.trim() || null,
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function setPatientActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.from("patients").update({ active }).eq("id", id);
  if (error) throw new Error(error.message);
}

/* ---------------------------------------------------------- agendamentos ---- */

interface AppointmentRow {
  id: string;
  clinic_id: string;
  module_id: string;
  patient_id: string;
  professional_id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  notes: string | null;
  arrived_at: string | null;
  cancel_reason: string | null;
  origin_appointment_id: string | null;
  allow_overlap?: boolean | null;
  patients: { name: string } | { name: string }[] | null;
}

const APPOINTMENT_COLUMNS =
  "id, clinic_id, module_id, patient_id, professional_id, starts_at, ends_at, status, notes, arrived_at, cancel_reason, origin_appointment_id, allow_overlap, patients(name)";

function toAppointment(r: AppointmentRow): Appointment {
  const p = Array.isArray(r.patients) ? r.patients[0] : r.patients;
  return {
    id: r.id,
    clinicId: r.clinic_id,
    moduleId: r.module_id,
    patientId: r.patient_id,
    patientName: p?.name ?? "Paciente",
    professionalId: r.professional_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    status: r.status as AppointmentStatus,
    notes: r.notes,
    arrivedAt: r.arrived_at,
    cancelReason: r.cancel_reason,
    originAppointmentId: r.origin_appointment_id,
    allowOverlap: Boolean(r.allow_overlap),
  };
}

export async function listAppointments(params: {
  clinicId: string;
  moduleIds: string[];
  fromDay: string;
  toDay: string;
}): Promise<Appointment[]> {
  if (params.moduleIds.length === 0) return [];
  const { data, error } = await supabase
    .from("appointments")
    .select(APPOINTMENT_COLUMNS)
    .eq("clinic_id", params.clinicId)
    .in("module_id", params.moduleIds)
    .gte("starts_at", zonedToInstant(params.fromDay, 0).toISOString())
    .lt("starts_at", zonedToInstant(addDaysISO(params.toDay, 1), 0).toISOString())
    .order("starts_at");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => toAppointment(r as unknown as AppointmentRow));
}

export async function getAppointment(id: string): Promise<Appointment | null> {
  const { data, error } = await supabase
    .from("appointments")
    .select(APPOINTMENT_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toAppointment(data as unknown as AppointmentRow) : null;
}

export async function listPatientAppointments(patientId: string): Promise<Appointment[]> {
  const { data, error } = await supabase
    .from("appointments")
    .select(APPOINTMENT_COLUMNS)
    .eq("patient_id", patientId)
    .order("starts_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => toAppointment(r as unknown as AppointmentRow));
}

export async function createAppointment(input: {
  clinicId: string;
  moduleId: string;
  patientId: string;
  professionalId: string;
  day: string;
  startMinute: number;
  duration: number;
  notes: string;
  originAppointmentId?: string | null;
  requestId: string;
  allowOverlap?: boolean;
  specialtyId?: string | null;
  authorizationItemId?: string | null;
}): Promise<void> {
  const starts = zonedToInstant(input.day, input.startMinute);
  const ends = new Date(starts.getTime() + input.duration * 60000);
  const { error } = await supabase.from("appointments").insert({
    ...(input.specialtyId ? { specialty_id: input.specialtyId } : {}),
    ...(input.authorizationItemId ? { authorization_item_id: input.authorizationItemId } : {}),
    clinic_id: input.clinicId,
    module_id: input.moduleId,
    patient_id: input.patientId,
    professional_id: input.professionalId,
    starts_at: starts.toISOString(),
    ends_at: ends.toISOString(),
    notes: input.notes.trim() || null,
    origin_appointment_id: input.originAppointmentId ?? null,
    request_id: input.requestId,
    allow_overlap: Boolean(input.allowOverlap),
  } as never);
  if (error) {
    if (error.message.toLowerCase().includes("appointments_request_idx")) return; // mesma tentativa
    throw new Error(error.message);
  }
}

/** Remarcação: mantém a identidade e o histórico do agendamento. */
export async function rescheduleAppointment(input: {
  id: string;
  professionalId: string;
  day: string;
  startMinute: number;
  duration: number;
  notes: string;
  allowOverlap?: boolean;
}): Promise<void> {
  const starts = zonedToInstant(input.day, input.startMinute);
  const ends = new Date(starts.getTime() + input.duration * 60000);
  const { error } = await supabase
    .from("appointments")
    .update({
      allow_overlap: Boolean(input.allowOverlap),
      professional_id: input.professionalId,
      starts_at: starts.toISOString(),
      ends_at: ends.toISOString(),
      notes: input.notes.trim() || null,
    } as never)
    .eq("id", input.id);
  if (error) throw new Error(error.message);
}

export async function updateAppointmentNotes(id: string, notes: string): Promise<void> {
  const { error } = await supabase.rpc("set_appointment_notes", {
    _appointment_id: id,
    _notes: notes,
  } as never);
  if (error) throw new Error(error.message);
}

export async function cancelAppointment(id: string, reason: string): Promise<void> {
  const motivo = reason.trim();
  const { error } = await supabase.rpc("cancel_appointment", {
    _appointment_id: id,
    ...(motivo ? { _reason: motivo } : {}),
  });
  if (error) throw new Error(error.message);
}

/** Exclusão só para agendamento criado por engano, sem cobrança/prontuário/retorno. */
export async function deleteAppointment(id: string): Promise<void> {
  const { error } = await supabase.rpc("delete_appointment" as never, { _appointment_id: id } as never);
  if (error) throw new Error(error.message);
}

export async function registerArrival(id: string): Promise<void> {
  const { error } = await supabase.rpc("register_arrival", { _appointment_id: id });
  if (error) throw new Error(error.message);
}

/* --------------------------------------------- disponibilidade e bloqueios ---- */

export async function listAvailability(clinicId: string): Promise<Availability[]> {
  const { data, error } = await supabase
    .from("professional_availability")
    .select("id, clinic_id, professional_id, module_id, weekday, start_minute, end_minute")
    .eq("clinic_id", clinicId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    clinicId: r.clinic_id,
    professionalId: r.professional_id,
    moduleId: r.module_id,
    weekday: r.weekday,
    startMinute: r.start_minute,
    endMinute: r.end_minute,
  }));
}

export async function listBlocks(clinicId: string, fromDay: string, toDay: string): Promise<Block[]> {
  const { data, error } = await supabase
    .from("professional_blocks")
    .select("id, clinic_id, professional_id, starts_at, ends_at, reason")
    .eq("clinic_id", clinicId)
    .lt("starts_at", zonedToInstant(addDaysISO(toDay, 1), 0).toISOString())
    .gt("ends_at", zonedToInstant(fromDay, 0).toISOString())
    .order("starts_at");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    clinicId: r.clinic_id,
    professionalId: r.professional_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    reason: r.reason,
  }));
}

export async function listProfessionalBlocks(clinicId: string, professionalId: string): Promise<Block[]> {
  const { data, error } = await supabase
    .from("professional_blocks")
    .select("id, clinic_id, professional_id, starts_at, ends_at, reason")
    .eq("clinic_id", clinicId)
    .eq("professional_id", professionalId)
    .order("starts_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    clinicId: r.clinic_id,
    professionalId: r.professional_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    reason: r.reason,
  }));
}

export async function createAvailability(input: {
  clinicId: string;
  professionalId: string;
  moduleId: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
}): Promise<void> {
  const { error } = await supabase.from("professional_availability").insert({
    clinic_id: input.clinicId,
    professional_id: input.professionalId,
    module_id: input.moduleId,
    weekday: input.weekday,
    start_minute: input.startMinute,
    end_minute: input.endMinute,
  });
  if (error) throw new Error(error.message);
}

export async function deleteAvailability(id: string): Promise<void> {
  const { error } = await supabase.from("professional_availability").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function createBlock(input: {
  clinicId: string;
  professionalId: string;
  day: string;
  startMinute: number;
  endMinute: number;
  reason: string;
}): Promise<void> {
  const { error } = await supabase.from("professional_blocks").insert({
    clinic_id: input.clinicId,
    professional_id: input.professionalId,
    starts_at: zonedToInstant(input.day, input.startMinute).toISOString(),
    ends_at: zonedToInstant(input.day, input.endMinute).toISOString(),
    reason: input.reason.trim() || null,
  });
  if (error) throw new Error(error.message);
}

export async function deleteBlock(id: string): Promise<void> {
  const { error } = await supabase.from("professional_blocks").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/* -------------------------------------------------------------- grade ---- */

export const SLOT_MINUTES = 30;

/** Faixas de atendimento do profissional naquele dia, dentro dos módulos visíveis. */
export function dayWindows(
  availability: Availability[],
  professionalId: string,
  moduleIds: string[],
  day: string,
): { start: number; end: number; moduleId: string }[] {
  const wd = weekdayOf(day);
  return availability
    .filter((a) => a.professionalId === professionalId && a.weekday === wd && moduleIds.includes(a.moduleId))
    .map((a) => ({ start: a.startMinute, end: a.endMinute, moduleId: a.moduleId }))
    .sort((a, b) => a.start - b.start);
}

export function isBlocked(blocks: Block[], professionalId: string, start: Date, end: Date): boolean {
  return blocks.some(
    (b) =>
      b.professionalId === professionalId &&
      new Date(b.startsAt).getTime() < end.getTime() &&
      new Date(b.endsAt).getTime() > start.getTime(),
  );
}
