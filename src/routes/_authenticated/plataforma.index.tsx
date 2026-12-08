import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  LIFECYCLE_STATUSES,
  describePlatformError,

  lifecycleLabel,
  listPlatformClinics,
} from "@/lib/data/platform";
import { brl, commercialLabel, dateOnlyBR } from "@/lib/data/commercial";


const PAGE_SIZE = 20;

export const Route = createFileRoute("/_authenticated/plataforma/")({
  ssr: false,
  component: PlataformaLista,
});

function statusVariant(status: string) {
  if (status === "ativa") return "default" as const;
  if (status === "teste") return "secondary" as const;
  return "outline" as const;
}

function PlataformaLista() {
  const [termo, setTermo] = useState("");
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState<string>("__todas");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setBusca(termo);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [termo]);

  const query = useQuery({
    queryKey: ["platform-clinics", busca, status, page],
    queryFn: () =>
      listPlatformClinics({
        search: busca,
        status: status === "__todas" ? null : status,
        page,
        pageSize: PAGE_SIZE,
      }),
    retry: false,
  });

  const total = query.data?.total ?? 0;
  const rows = query.data?.rows ?? [];
  const paginas = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section>
      <div className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight">Clínicas clientes</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Acompanhamento das clínicas contratantes e da situação operacional de cada uma. Esta área não mostra
          pacientes, prontuários, agenda nem valores.
        </p>
      </div>

      <div className="mb-4 grid min-w-0 grid-cols-1 items-end gap-3 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-[minmax(0,1fr)_180px]">
        <div className="min-w-[220px] flex-1">
          <Label htmlFor="busca-clinica">Buscar por nome</Label>
          <Input
            id="busca-clinica"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            placeholder="Nome da clínica"
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="filtro-situacao">Situação</Label>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          >
          <SelectTrigger id="filtro-situacao" className="mt-1 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__todas">Todas</SelectItem>
              {LIFECYCLE_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {lifecycleLabel(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {query.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando clínicas…</p>
      ) : query.error ? (
        <p className="text-sm text-destructive">{describePlatformError((query.error as Error).message)}</p>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center shadow-sm">
          <h2 className="text-base font-medium">Nenhuma clínica encontrada</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
            Ajuste a busca ou o filtro de situação para ver outras clínicas.
          </p>
        </div>
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-[980px] text-sm">
            <caption className="sr-only">Clínicas clientes da plataforma</caption>
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2">Clínica</th>
                <th scope="col" className="px-3 py-2">Proprietário</th>
                <th scope="col" className="px-3 py-2">Situação</th>
                <th scope="col" className="px-3 py-2">Plano</th>
                <th scope="col" className="px-3 py-2">Comercial</th>
                <th scope="col" className="px-3 py-2">Mensal</th>
                <th scope="col" className="px-3 py-2">Vencimento</th>
                <th scope="col" className="px-3 py-2">Módulos</th>
                <th scope="col" className="px-3 py-2">Membros</th>
                <th scope="col" className="px-3 py-2 text-right">Ação</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-t border-border transition-colors hover:bg-muted/35">
                  <td className="px-3 py-2 font-medium">{c.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {c.ownerName ? (
                      <>
                        <span className="block text-foreground">{c.ownerName}</span>
                        <span className="block text-xs">{c.ownerEmail ?? "—"}</span>
                      </>
                    ) : (
                      (c.ownerEmail ?? "—")
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={statusVariant(c.lifecycleStatus)}>{lifecycleLabel(c.lifecycleStatus)}</Badge>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{c.planName ?? "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground">{commercialLabel(c.commercialStatus)}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {c.monthlyTotalCents === null ? "Sob consulta" : brl(c.monthlyTotalCents)}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{dateOnlyBR(c.nextDueOn)}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {c.modulesActive}/{c.modulesTotal}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{c.membersActive}</td>
                  <td className="px-3 py-2 text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link to="/plataforma/$clinicId" params={{ clinicId: c.id }}>
                        Ver
                      </Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

        </div>
      )}

      {total > PAGE_SIZE ? (
        <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Página {page} de {paginas} — {total} clínicas
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Anterior
            </Button>
            <Button variant="outline" size="sm" disabled={page >= paginas} onClick={() => setPage((p) => p + 1)}>
              Próxima
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
