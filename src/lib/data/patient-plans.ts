/**
 * Convênios e planos vinculados ao paciente.
 * Toda regra (clínica, módulo, paciente e permissão) é do banco.
 */
import { supabase } from "@/integrations/supabase/client";
import { describeFinanceError } from "./finance";

export interface PatientPlan {
  id: string;
  planId: string;
  planName: string;
  operator: string | null;
  planActive: boolean;
  cardNumber: string | null;
  holderName: string | null;
  validUntil: string | null;
  notes: string | null;
  active: boolean;
}

export function describePatientPlanError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("patient_plans_unique"))
    return "Este plano já está vinculado ao paciente.";
  if (m.includes("vínculo de plano não encontrado"))
    return "Vínculo não encontrado ou fora do seu acesso.";
  return describeFinanceError(message);
}

export async function listPatientPlans(
  patientId: string,
  onlyActive = false,
): Promise<PatientPlan[]> {
  const args: Record<string, unknown> = { _patient_id: patientId };
  if (onlyActive) args["_only_active"] = true;
  const { data, error } = await supabase.rpc("list_patient_plans", args as never);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Record<string, never>[]).map((r) => ({
    id: r["id"] as unknown as string,
    planId: r["plan_id"] as unknown as string,
    planName: r["plan_name"] as unknown as string,
    operator: (r["operator"] as unknown as string | null) ?? null,
    planActive: r["plan_active"] as unknown as boolean,
    cardNumber: (r["card_number"] as unknown as string | null) ?? null,
    holderName: (r["holder_name"] as unknown as string | null) ?? null,
    validUntil: (r["valid_until"] as unknown as string | null) ?? null,
    notes: (r["notes"] as unknown as string | null) ?? null,
    active: r["active"] as unknown as boolean,
  }));
}

export async function savePatientPlan(input: {
  patientId: string;
  planId: string;
  cardNumber?: string | null;
  holderName?: string | null;
  validUntil?: string | null;
  notes?: string | null;
  active: boolean;
  id?: string | null;
}): Promise<string> {
  const args: Record<string, unknown> = {
    _patient_id: input.patientId,
    _plan_id: input.planId,
    _active: input.active,
  };
  if (input.cardNumber) args["_card_number"] = input.cardNumber;
  if (input.holderName) args["_holder_name"] = input.holderName;
  if (input.validUntil) args["_valid_until"] = input.validUntil;
  if (input.notes) args["_notes"] = input.notes;
  if (input.id) args["_id"] = input.id;
  const { data, error } = await supabase.rpc("save_patient_plan", args as never);
  if (error) throw new Error(error.message);
  return data as unknown as string;
}
