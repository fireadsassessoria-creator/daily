/**
 * Etapa 4A — prontuário e evolução clínica.
 * Toda a autorização, a imutabilidade e a coerência de vínculo são do banco
 * (RPCs SECURITY DEFINER). Aqui só chamamos e traduzimos a resposta.
 */
import { supabase } from "@/integrations/supabase/client";

export const NOTE_MAX = 20000;
export const TITLE_MAX = 120;
export const NOTES_PAGE = 20;

export interface ClinicalNote {
  id: string;
  kind: "evolucao" | "adendo";
  parentNoteId: string | null;
  title: string | null;
  content: string;
  clinicalDate: string;
  appointmentId: string | null;
  appointmentStartsAt: string | null;
  authorEmail: string | null;
  createdAt: string;
  authorName: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
  canManage: boolean;
}

export interface NoteHistoryEntry {
  noteId: string;
  action: "editado" | "excluido";
  prevTitle: string | null;
  prevContent: string;
  prevClinicalDate: string;
  actorName: string | null;
  createdAt: string;
}

export interface NoteTemplate {
  id: string;
  name: string;
  body: string;
  active: boolean;
}

export function describeClinicalError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("não pode ser alterada")) return "Este registro não pode ser alterado por aqui.";
  if (m.includes("registro não encontrado")) return "Este registro não está mais disponível.";
  if (m.includes("paciente não encontrado"))
    return "Este prontuário não está disponível para a sua conta neste módulo.";
  if (m.includes("sem permissão")) return raw;
  if (m.includes("atendimento não corresponde"))
    return "O atendimento indicado não pertence a este paciente.";
  if (m.includes("adendo deve apontar")) return "O adendo precisa apontar para a evolução original.";
  if (m.includes("sessão inválida")) return "Sessão expirada. Entre novamente.";
  if (m.includes("permission denied") || m.includes("row-level security"))
    return "Você não tem acesso ao prontuário deste paciente.";
  return raw;
}

function fail(message: string): never {
  throw new Error(describeClinicalError(message));
}

export async function listClinicalNotes(
  patientId: string,
  page = 0,
  pageSize = NOTES_PAGE,
): Promise<{ notes: ClinicalNote[]; total: number }> {
  const { data, error } = await supabase.rpc("list_clinical_notes", {
    _patient_id: patientId,
    _limit: pageSize,
    _offset: page * pageSize,
  });
  if (error) fail(error.message);
  const rows = (data ?? []) as Array<{
    id: string;
    kind: string;
    parent_note_id: string | null;
    title: string | null;
    content: string;
    clinical_date: string;
    appointment_id: string | null;
    appointment_starts_at: string | null;
    author_email: string | null;
    created_at: string;
    total_count: number;
    author_name: string | null;
    updated_at: string | null;
    updated_by_name: string | null;
    can_manage: boolean | null;
  }>;
  return {
    notes: rows.map((r) => ({
      id: r.id,
      kind: r.kind === "adendo" ? "adendo" : "evolucao",
      parentNoteId: r.parent_note_id,
      title: r.title,
      content: r.content,
      clinicalDate: r.clinical_date,
      appointmentId: r.appointment_id,
      appointmentStartsAt: r.appointment_starts_at,
      authorEmail: r.author_email,
      createdAt: r.created_at,
      authorName: r.author_name,
      updatedAt: r.updated_at,
      updatedByName: r.updated_by_name,
      canManage: !!r.can_manage,
    })),
    total: Number(rows[0]?.total_count ?? 0),
  };
}

export async function saveClinicalNote(input: {
  patientId: string;
  content: string;
  clinicalDate?: string | null;
  title?: string | null;
  appointmentId?: string | null;
  requestId: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc("save_clinical_note", {
    _patient_id: input.patientId,
    _content: input.content,
    _request_id: input.requestId,
    ...(input.clinicalDate ? { _clinical_date: input.clinicalDate } : {}),
    ...(input.title ? { _title: input.title } : {}),
    ...(input.appointmentId ? { _appointment_id: input.appointmentId } : {}),
  });
  if (error) fail(error.message);
  return data as string;
}

export async function addAddendum(noteId: string, content: string, requestId: string): Promise<string> {
  const { data, error } = await supabase.rpc("add_clinical_note_addendum", {
    _note_id: noteId,
    _content: content,
    _request_id: requestId,
  });
  if (error) fail(error.message);
  return data as string;
}

export async function listNoteTemplates(
  clinicId: string,
  moduleId: string,
  onlyActive = true,
): Promise<NoteTemplate[]> {
  const { data, error } = await supabase.rpc("list_note_templates", {
    _clinic_id: clinicId,
    _module_id: moduleId,
    _only_active: onlyActive,
  });
  if (error) fail(error.message);
  return ((data ?? []) as Array<{ id: string; name: string; body: string; active: boolean }>).map((t) => ({
    id: t.id,
    name: t.name,
    body: t.body ?? "",
    active: t.active,
  }));
}

export async function saveNoteTemplate(input: {
  clinicId: string;
  moduleId: string;
  name: string;
  body?: string | null;
  templateId?: string | null;
  active?: boolean;
}): Promise<string> {
  const { data, error } = await supabase.rpc("save_note_template", {
    _clinic_id: input.clinicId,
    _module_id: input.moduleId,
    _name: input.name,
    _active: input.active ?? true,
    ...(input.body != null ? { _body: input.body } : {}),
    ...(input.templateId ? { _template_id: input.templateId } : {}),
  });
  if (error) fail(error.message);
  return data as string;
}

/** "2026-03-04" → "04/03/2026" */
export function dateBR(iso: string): string {
  return iso.slice(0, 10).split("-").reverse().join("/");
}

/** Data e hora reais da gravação, no fuso da clínica. */
export function stampBR(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export async function editClinicalNote(input: {
  noteId: string;
  content: string;
  title?: string | null;
  clinicalDate?: string | null;
}): Promise<void> {
  const { error } = await supabase.rpc("edit_clinical_note" as never, {
    _note_id: input.noteId,
    _content: input.content,
    _title: input.title ?? null,
    _clinical_date: input.clinicalDate ?? null,
  } as never);
  if (error) fail(error.message);
}

export async function deleteClinicalNote(noteId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_clinical_note" as never, { _note_id: noteId } as never);
  if (error) fail(error.message);
}

export async function listNoteHistory(patientId: string): Promise<NoteHistoryEntry[]> {
  const { data, error } = await supabase.rpc("list_clinical_note_history" as never, {
    _patient_id: patientId,
  } as never);
  if (error) fail(error.message);
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
    noteId: String(r["note_id"]),
    action: r["action"] === "excluido" ? "excluido" : "editado",
    prevTitle: (r["prev_title"] as string | null) ?? null,
    prevContent: String(r["prev_content"] ?? ""),
    prevClinicalDate: String(r["prev_clinical_date"]),
    actorName: (r["actor_name"] as string | null) ?? null,
    createdAt: String(r["created_at"]),
  }));
}
