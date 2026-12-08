import { toast } from "sonner";
import type { MutationResult } from "./store";

/**
 * Mensagem honesta para o resultado de uma gravação.
 * Nunca afirma sucesso nem "nada foi salvo" sem evidência do servidor.
 */
export function reportResult(res: MutationResult, successMessage: string): boolean {
  if (res.outcome === "ignorado") return false;
  if (res.ok) {
    if (res.outcome === "salvo-sem-atualizar") {
      toast.warning("Alteração gravada", { description: res.reason });
    } else {
      toast.success(successMessage);
    }
    return true;
  }
  if (res.outcome === "incerto") {
    toast.warning("Resultado incerto", {
      description: res.reason ?? "Não foi possível confirmar a gravação. Atualize e confira.",
    });
    return false;
  }
  toast.error("Alteração não realizada", {
    description: res.reason ?? "O servidor recusou a operação.",
  });
  return false;
}
