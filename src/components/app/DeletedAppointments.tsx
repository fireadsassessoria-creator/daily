import { useEffect, useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface Row {
  appointment_id: string;
  patient_name: string;
  professional_name: string | null;
  starts_at: string | null;
  actor_name: string;
  deleted_at: string;
}

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

/** Exclusões recentes de agendamentos (lidas da trilha de auditoria, com acesso checado no banco). */
export function DeletedAppointments({
  clinicId,
  moduleIds,
  refreshKey,
}: {
  clinicId: string;
  moduleIds: string[];
  refreshKey?: unknown;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [aberto, setAberto] = useState(false);
  const chave = moduleIds.join(",");

  useEffect(() => {
    if (!chave) return setRows([]);
    let vivo = true;
    void supabase
      .rpc("list_deleted_appointments" as never, { _clinic_id: clinicId, _module_ids: chave.split(","), _limit: 30 } as never)
      .then(({ data }) => vivo && setRows(((data ?? []) as unknown as Row[])));
    return () => {
      vivo = false;
    };
  }, [clinicId, chave, refreshKey]);

  if (rows.length === 0) return null;
  return (
    <section className="min-w-0 rounded-lg border border-border bg-card p-3 text-xs shadow-panel">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left text-sm font-semibold"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
      >
        <Trash2 className="size-4 text-muted-foreground" aria-hidden />
        Exclusões recentes ({rows.length})
        <ChevronDown className={`ml-auto size-4 transition-transform ${aberto ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {aberto ? (
        <ul className="mt-2 space-y-2">
          {rows.map((r) => (
            <li key={r.appointment_id} className="border-l border-border pl-2 text-muted-foreground">
              <span className="block font-medium text-foreground">{r.patient_name}</span>
              Agendado para {fmt(r.starts_at)}
              {r.professional_name ? ` · ${r.professional_name}` : ""}
              <span className="block">
                Excluído por {r.actor_name} em {fmt(r.deleted_at)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
