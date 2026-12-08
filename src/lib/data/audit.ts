/**
 * Histórico de ações (trilha central no banco). A identidade do autor é
 * capturada no servidor; a leitura respeita clínica e acesso ao registro.
 */
import { supabase } from "@/integrations/supabase/client";

export type AuditEntity = "patient" | "appointment" | "charge" | "professional";

export interface AuditEntry {
  action: string;
  changes: Record<string, unknown> | null;
  actorName: string;
  createdAt: string;
}

export async function listAudit(entity: AuditEntity, entityId: string, limit = 50): Promise<AuditEntry[]> {
  const { data, error } = await supabase.rpc("list_audit" as never, {
    _entity: entity,
    _entity_id: entityId,
    _limit: limit,
  } as never);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
    action: String(r["action"]),
    changes: (r["changes"] as Record<string, unknown> | null) ?? null,
    actorName: String(r["actor_name"] ?? "Sistema"),
    createdAt: String(r["created_at"]),
  }));
}

const LABELS: Record<string, string> = {
  criado: "Criado",
  alterado: "Alterado",
  excluido: "Excluído",
  cancelado: "Cancelado",
  chegada: "Chegada registrada",
  remarcado: "Remarcado",
  observacao: "Observação alterada",
  recebimento: "Recebimento registrado",
  estorno: "Estorno registrado",
  convenio_vinculado: "Convênio vinculado",
  convenio_alterado: "Vínculo de convênio alterado",
  convenio_removido: "Vínculo de convênio removido",
};

export function auditLabel(action: string): string {
  return LABELS[action] ?? "Alterado";
}
