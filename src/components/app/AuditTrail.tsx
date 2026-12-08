import { useEffect, useState } from "react";
import { ChevronDown, History } from "lucide-react";
import { auditLabel, listAudit, type AuditEntity, type AuditEntry } from "@/lib/data/audit";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Linha discreta "Criado por… · Alterado por…" com histórico expansível. */
export function AuditTrail({
  entity,
  entityId,
  refreshKey,
}: {
  entity: AuditEntity;
  entityId: string;
  refreshKey?: unknown;
}) {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let vivo = true;
    listAudit(entity, entityId)
      .then((r) => vivo && setRows(r))
      .catch(() => vivo && setRows([]));
    return () => {
      vivo = false;
    };
  }, [entity, entityId, refreshKey]);

  if (!rows || rows.length === 0) return null;
  const criado = rows.find((r) => r.action === "criado");
  const ultima = rows[0];

  return (
    <div className="text-xs text-muted-foreground">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-left hover:text-foreground"
        aria-expanded={aberto}
      >
        <History className="size-3.5" aria-hidden />
        {criado ? (
          <span>
            Criado por {criado.actorName} em {fmt(criado.createdAt)}
          </span>
        ) : null}
        {ultima && ultima !== criado ? (
          <span>
            · {auditLabel(ultima.action)} por {ultima.actorName} em {fmt(ultima.createdAt)}
          </span>
        ) : null}
        <ChevronDown className={`size-3.5 transition-transform ${aberto ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {aberto ? (
        <ul className="mt-2 space-y-1 border-l border-border pl-3">
          {rows.map((r, i) => (
            <li key={`${r.createdAt}_${i}`}>
              <span className="font-medium text-foreground">{auditLabel(r.action)}</span> · {r.actorName} ·{" "}
              {fmt(r.createdAt)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
