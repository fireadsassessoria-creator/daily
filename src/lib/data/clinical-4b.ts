/**
 * Etapa 4B — anamnese configurável e anexos clínicos privados.
 * Toda a autorização e a imutabilidade são do banco (RPCs SECURITY DEFINER
 * e políticas do Storage). Aqui só chamamos e traduzimos a resposta.
 */
import { supabase } from "@/integrations/supabase/client";
import { describeClinicalError } from "./clinical";

/* ------------------------------------------------------------- anamnese --- */

export const QUESTION_KINDS = [
  { value: "texto_curto", label: "Texto curto" },
  { value: "texto_longo", label: "Texto longo" },
  { value: "sim_nao", label: "Sim ou não" },
  { value: "escolha_unica", label: "Escolha única" },
] as const;

export type QuestionKind = (typeof QUESTION_KINDS)[number]["value"];

export interface AnamnesisQuestion {
  id: string;
  label: string;
  kind: QuestionKind;
  options: string[];
}

export interface AnamnesisTemplate {
  id: string;
  name: string;
  active: boolean;
  questions: AnamnesisQuestion[];
}

export interface AnamnesisResponse {
  id: string;
  clinicalDate: string;
  createdAt: string;
  authorEmail: string | null;
  snapshot: { name: string; questions: AnamnesisQuestion[] };
  answers: Record<string, string>;
}

export const ANAMNESIS_PAGE = 10;

export function questionKindLabel(kind: string): string {
  return QUESTION_KINDS.find((k) => k.value === kind)?.label ?? kind;
}

function fail(message: string): never {
  throw new Error(describeClinicalError(message));
}

export function erroClinico(e: unknown): string {
  return describeClinicalError(e instanceof Error ? e.message : String(e));
}

export async function listAnamnesisTemplates(
  clinicId: string,
  moduleId: string,
  onlyActive = true,
): Promise<AnamnesisTemplate[]> {
  const { data, error } = await supabase.rpc("list_anamnesis_templates", {
    _clinic_id: clinicId,
    _module_id: moduleId,
    _only_active: onlyActive,
  });
  if (error) fail(error.message);
  return (data ?? []) as unknown as AnamnesisTemplate[];
}

export async function saveAnamnesisTemplate(input: {
  clinicId: string;
  moduleId: string;
  name: string;
  questions: AnamnesisQuestion[];
  templateId?: string | null;
  active?: boolean;
}): Promise<string> {
  const { data, error } = await supabase.rpc("save_anamnesis_template", {
    _clinic_id: input.clinicId,
    _module_id: input.moduleId,
    _name: input.name,
    _questions: input.questions as unknown as never,
    _active: input.active ?? true,
    ...(input.templateId ? { _template_id: input.templateId } : {}),
  });
  if (error) fail(error.message);
  return data as string;
}

export async function saveAnamnesisResponse(input: {
  patientId: string;
  templateId: string;
  answers: Record<string, string>;
  requestId: string;
  clinicalDate?: string | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc("save_anamnesis_response", {
    _patient_id: input.patientId,
    _template_id: input.templateId,
    _answers: input.answers as unknown as never,
    _request_id: input.requestId,
    ...(input.clinicalDate ? { _clinical_date: input.clinicalDate } : {}),
  });
  if (error) fail(error.message);
  return data as string;
}

export async function listAnamnesisResponses(
  patientId: string,
  page = 0,
  pageSize = ANAMNESIS_PAGE,
): Promise<{ items: AnamnesisResponse[]; total: number }> {
  const { data, error } = await supabase.rpc("list_anamnesis_responses", {
    _patient_id: patientId,
    _limit: pageSize,
    _offset: page * pageSize,
  });
  if (error) fail(error.message);
  const payload = (data ?? { total: 0, items: [] }) as unknown as {
    total: number;
    items: AnamnesisResponse[];
  };
  return { items: payload.items ?? [], total: Number(payload.total ?? 0) };
}

/* --------------------------------------------------------------- anexos --- */

export const ATTACHMENT_CATEGORIES = [
  { value: "documento", label: "Documento" },
  { value: "exame", label: "Exame" },
  { value: "foto", label: "Foto" },
  { value: "outro", label: "Outro" },
] as const;

export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number]["value"];

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png"] as const;
const ALLOWED_EXT = ["pdf", "jpg", "jpeg", "png"];

export interface ClinicalAttachment {
  id: string;
  category: AttachmentCategory;
  displayName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  authorEmail: string | null;
}

export function categoryLabel(value: string): string {
  return ATTACHMENT_CATEGORIES.find((c) => c.value === value)?.label ?? value;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** Conferência no cliente; o servidor valida de novo e é ele que decide. */
export function checkFile(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!ALLOWED_EXT.includes(ext)) return "Somente arquivos PDF, JPG ou PNG.";
  if (!(ALLOWED_MIME as readonly string[]).includes(file.type))
    return "Somente arquivos PDF, JPG ou PNG.";
  if (file.size <= 0) return "Arquivo vazio.";
  if (file.size > ATTACHMENT_MAX_BYTES) return "O arquivo deve ter até 10 MB.";
  return null;
}

export async function listClinicalAttachments(
  patientId: string,
  category?: string | null,
): Promise<ClinicalAttachment[]> {
  const { data, error } = await supabase.rpc("list_clinical_attachments", {
    _patient_id: patientId,
    ...(category ? { _category: category } : {}),
  });
  if (error) fail(error.message);
  return (data ?? []) as unknown as ClinicalAttachment[];
}

/** Reserva o caminho no servidor, envia o arquivo e só então conclui o registro. */
export async function uploadClinicalAttachment(input: {
  patientId: string;
  category: AttachmentCategory;
  displayName: string;
  file: File;
  requestId: string;
}): Promise<void> {
  const local = checkFile(input.file);
  if (local) throw new Error(local);

  const { data, error } = await supabase.rpc("reserve_clinical_attachment", {
    _patient_id: input.patientId,
    _category: input.category,
    _display_name: input.displayName,
    _mime_type: input.file.type,
    _size_bytes: input.file.size,
    _request_id: input.requestId,
  });
  if (error) fail(error.message);
  const reserva = data as unknown as { id: string; path: string };

  const up = await supabase.storage
    .from("prontuario")
    .upload(reserva.path, input.file, { contentType: input.file.type, upsert: false });
  if (up.error && !up.error.message.toLowerCase().includes("already exists")) {
    throw new Error("Não foi possível enviar o arquivo. Tente novamente.");
  }

  const fin = await supabase.rpc("finalize_clinical_attachment", { _attachment_id: reserva.id });
  if (fin.error) fail(fin.error.message);
}

/** Autoriza no servidor e devolve um endereço temporário para abrir o arquivo. */
export async function openClinicalAttachment(attachmentId: string): Promise<string> {
  const { data, error } = await supabase.rpc("authorize_attachment_download", {
    _attachment_id: attachmentId,
  });
  if (error) fail(error.message);
  const signed = await supabase.storage.from("prontuario").createSignedUrl(data as string, 60);
  if (signed.error || !signed.data?.signedUrl) throw new Error("Não foi possível abrir o arquivo.");
  return signed.data.signedUrl;
}
