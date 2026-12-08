/**
 * Etapa 5B — indicadores e relatórios essenciais.
 * Todo cálculo é do banco (RPCs com validação de clínica, módulos e permissão
 * indicadores.ver). Aqui só chamamos e traduzimos os nomes.
 */
import { supabase } from "@/integrations/supabase/client";

export interface IndicatorsSummary {
  total: number;
  porEstado: Record<string, number>;
  faltas: number;
  baseFaltas: number;
  minutosDisponiveis: number;
  minutosOcupados: number;
  recebidoLiquido: number;
  aReceberCents: number;
  vencidoCents: number;
  saidasRealizadas: number;
  entradasRealizadas: number;
  resultadoCents: number;
  retornos: number;
  remarcacoes: number;
}

export interface ProductionRow {
  professionalId: string;
  professionalName: string;
  concluidos: number;
  cobradoCents: number;
  recebidoCents: number;
}

export interface DetailRow {
  occurred: string;
  titulo: string;
  subtitulo: string | null;
  modulo: string;
  situacao: string | null;
  amountCents: number | null;
  totalCents: number | null;
}

export type DetailKind =
  | "atendimentos"
  | "faltas"
  | "ocupacao"
  | "retornos"
  | "recebimentos"
  | "saidas"
  | "resultado"
  | "a_receber"
  | "vencido";

interface Filtro {
  clinicId: string;
  moduleIds: string[];
  from: string;
  to: string;
  professionalId?: string | null;
}

function args(f: Filtro): Record<string, unknown> {
  const a: Record<string, unknown> = {
    _clinic_id: f.clinicId,
    _module_ids: f.moduleIds,
    _from: f.from,
    _to: f.to,
  };
  if (f.professionalId) a["_professional_id"] = f.professionalId;
  return a;
}

export function describeIndicatorsError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("período inválido")) return "Informe um período válido: a data final não pode ser anterior à inicial.";
  if (m.includes("permission denied") || m.includes("row-level security"))
    return "Acesso negado pelo servidor para estes indicadores.";
  if (m.includes("failed to fetch")) return "Falha de conexão com o servidor.";
  return message;
}

export async function getIndicatorsSummary(f: Filtro): Promise<IndicatorsSummary> {
  const { data, error } = await supabase.rpc("indicators_summary", args(f) as never);
  if (error) throw new Error(error.message);
  const s = (data ?? {}) as Record<string, unknown>;
  const n = (k: string) => Number(s[k] ?? 0);
  return {
    total: n("total"),
    porEstado: (s["porEstado"] as Record<string, number>) ?? {},
    faltas: n("faltas"),
    baseFaltas: n("baseFaltas"),
    minutosDisponiveis: n("minutosDisponiveis"),
    minutosOcupados: n("minutosOcupados"),
    recebidoLiquido: n("recebidoLiquido"),
    aReceberCents: n("aReceberCents"),
    vencidoCents: n("vencidoCents"),
    saidasRealizadas: n("saidasRealizadas"),
    entradasRealizadas: n("entradasRealizadas"),
    resultadoCents: n("resultadoCents"),
    retornos: n("retornos"),
    remarcacoes: n("remarcacoes"),
  };
}

export async function listProduction(f: Filtro): Promise<ProductionRow[]> {
  const { data, error } = await supabase.rpc("indicators_by_professional", args(f) as never);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as {
    professional_id: string;
    professional_name: string;
    concluidos: number;
    cobrado_cents: number;
    recebido_cents: number;
  }[]).map((r) => ({
    professionalId: r.professional_id,
    professionalName: r.professional_name,
    concluidos: Number(r.concluidos),
    cobradoCents: Number(r.cobrado_cents),
    recebidoCents: Number(r.recebido_cents),
  }));
}

export interface PaymentMethodRow {
  method: string;
  receivedCents: number;
  refundedCents: number;
  netCents: number;
}

/** Recebido líquido (pagamentos − estornos no período) separado por forma de pagamento. */
export async function listPaymentMethods(f: Filtro): Promise<PaymentMethodRow[]> {
  const { data, error } = await supabase.rpc(
    "indicators_payment_methods" as never,
    args(f) as never,
  );
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as {
    method: string;
    received_cents: number;
    refunded_cents: number;
  }[];
  return rows
    .map((r) => ({
      method: r.method,
      receivedCents: Number(r.received_cents),
      refundedCents: Number(r.refunded_cents),
      netCents: Number(r.received_cents) - Number(r.refunded_cents),
    }))
    .sort((a, b) => b.netCents - a.netCents);
}

export async function listIndicatorDetails(
  f: Filtro & { kind: DetailKind; page?: number },
): Promise<{ rows: DetailRow[]; total: number }> {
  const page = f.page ?? 1;
  const { data, error } = await supabase.rpc("indicators_details", {
    ...args(f),
    _kind: f.kind,
    _limit: 20,
    _offset: (page - 1) * 20,
  } as never);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as {
    occurred: string;
    titulo: string;
    subtitulo: string | null;
    modulo: string;
    situacao: string | null;
    amount_cents: number | null;
    total_cents: number | null;
    total_count: number;
  }[];
  return {
    rows: rows.map((r) => ({
      occurred: r.occurred,
      titulo: r.titulo,
      subtitulo: r.subtitulo,
      modulo: r.modulo,
      situacao: r.situacao,
      amountCents: r.amount_cents,
      totalCents: r.total_cents,
    })),
    total: Number(rows[0]?.total_count ?? 0),
  };
}

/** Primeiro e último dia do mês atual no fuso da clínica. */
export function currentMonthRange(tz = "America/Sao_Paulo"): { from: string; to: string } {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const [ano, mes] = hoje.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano!, mes!, 0)).getUTCDate();
  const mm = String(mes).padStart(2, "0");
  return { from: `${ano}-${mm}-01`, to: `${ano}-${mm}-${String(ultimo).padStart(2, "0")}` };
}

export function percentLabel(part: number, total: number): string {
  if (!total) return "—";
  return `${((part / total) * 100).toFixed(1).replace(".", ",")}%`;
}

export function minutesLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

/** Período imediatamente anterior, com a mesma quantidade de dias. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const inicio = new Date(`${from}T12:00:00Z`);
  const fim = new Date(`${to}T12:00:00Z`);
  const dias = Math.round((fim.getTime() - inicio.getTime()) / 86_400_000) + 1;
  const anteriorFim = new Date(inicio);
  anteriorFim.setUTCDate(anteriorFim.getUTCDate() - 1);
  const anteriorInicio = new Date(anteriorFim);
  anteriorInicio.setUTCDate(anteriorInicio.getUTCDate() - dias + 1);
  return {
    from: anteriorInicio.toISOString().slice(0, 10),
    to: anteriorFim.toISOString().slice(0, 10),
  };
}

export function comparisonLabel(current: number, previous: number | null): {
  text: string;
  direction: "up" | "down" | "same" | "none";
} {
  if (previous === null || previous === 0) return { text: "Sem base de comparação", direction: "none" };
  const variation = ((current - previous) / Math.abs(previous)) * 100;
  if (variation === 0) return { text: "0% versus período anterior", direction: "same" };
  return {
    text: `${Math.abs(variation).toFixed(1).replace(".", ",")}% versus período anterior`,
    direction: variation > 0 ? "up" : "down",
  };
}
