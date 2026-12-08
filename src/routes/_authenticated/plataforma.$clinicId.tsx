import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClinicCommercial } from "@/components/app/ClinicCommercial";
import {
  LIFECYCLE_STATUSES,
  dateBR,
  dateTimeBR,
  describePlatformError,
  getPlatformClinic,
  lifecycleLabel,
  setPlatformClinicStatus,
  type LifecycleStatus,
} from "@/lib/data/platform";

export const Route = createFileRoute("/_authenticated/plataforma/$clinicId")({
  ssr: false,
  component: PlataformaClinica,
});

function PlataformaClinica() {
  const { clinicId } = useParams({ from: "/_authenticated/plataforma/$clinicId" });
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["platform-clinic", clinicId],
    queryFn: () => getPlatformClinic(clinicId),
    retry: false,
  });

  const [novo, setNovo] = useState<LifecycleStatus | "">("");
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);

  const clinic = query.data?.clinic;
  const exigeMotivo = novo === "suspensa" || novo === "cancelada";

  async function confirmar() {
    if (!novo || busy) return;
    if (exigeMotivo && !motivo.trim()) {
      toast.error("Informe o motivo para suspender ou cancelar a clínica.");
      return;
    }
    setBusy(true);
    try {
      const res = await setPlatformClinicStatus({
        clinicId,
        status: novo,
        reason: motivo,
        requestId: crypto.randomUUID(),
      });
      if (res.changed) toast.success(`Situação alterada para “${lifecycleLabel(res.status)}”.`);
      else toast.info("A situação já estava assim; nada foi alterado.");
      setNovo("");
      setMotivo("");
      await queryClient.invalidateQueries({ queryKey: ["platform-clinic", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["platform-clinics"] });
    } catch (e) {
      toast.error(describePlatformError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (query.error)
    return <p className="text-sm text-destructive">{describePlatformError((query.error as Error).message)}</p>;
  if (!clinic) return <p className="text-sm text-muted-foreground">Clínica não encontrada.</p>;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{clinic.name}</h1>
          <div className="mt-1 text-sm text-muted-foreground">
            Situação atual: <Badge variant="outline">{lifecycleLabel(clinic.lifecycleStatus)}</Badge>
          </div>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/plataforma">Voltar à lista</Link>
        </Button>
      </div>

      <dl className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 text-sm shadow-panel sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Proprietário</dt>
          <dd className="font-medium">{clinic.ownerName ?? clinic.ownerEmail ?? "—"}</dd>
          {clinic.ownerName && clinic.ownerEmail ? (
            <dd className="text-xs text-muted-foreground">{clinic.ownerEmail}</dd>
          ) : null}
        </div>
        <div>
          <dt className="text-muted-foreground">Criada em</dt>
          <dd className="font-medium">{dateBR(clinic.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Fuso horário</dt>
          <dd className="font-medium">{clinic.timezone ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Módulos ativos / total</dt>
          <dd className="font-medium">
            {clinic.modulesActive}/{clinic.modulesTotal}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Membros ativos</dt>
          <dd className="font-medium">{clinic.membersActive}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Última mudança de situação</dt>
          <dd className="font-medium">{dateTimeBR(clinic.statusChangedAt)}</dd>
        </div>
        {clinic.statusReason ? (
          <div className="sm:col-span-3">
            <dt className="text-muted-foreground">Motivo registrado</dt>
            <dd className="font-medium">{clinic.statusReason}</dd>
          </div>
        ) : null}
      </dl>

      <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
        <h2 className="text-base font-medium">Alterar situação</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Suspender ou cancelar bloqueia imediatamente o uso da clínica pela equipe dela. Nenhum dado é apagado.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="nova-situacao">Nova situação</Label>
            <Select value={novo} onValueChange={(v) => setNovo(v as LifecycleStatus)}>
            <SelectTrigger id="nova-situacao" className="mt-1 w-full sm:w-[200px]">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {LIFECYCLE_STATUSES.filter((s) => s !== clinic.lifecycleStatus).map((s) => (
                  <SelectItem key={s} value={s}>
                    {lifecycleLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <ClinicCommercial clinicId={clinicId} />

      <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
        <h2 className="mb-3 text-base font-medium">Histórico de situação</h2>
        {query.data && query.data.events.length > 0 ? (
          <ul className="space-y-2 text-sm">
            {query.data.events.map((e) => (
              <li key={e.id} className="border-b border-border pb-2 last:border-0 last:pb-0">
                <span className="font-medium">
                  {lifecycleLabel(e.fromStatus)} → {lifecycleLabel(e.toStatus)}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {dateTimeBR(e.createdAt)} · {e.actorEmail ?? "—"}
                </span>
                {e.reason ? <p className="text-muted-foreground">Motivo: {e.reason}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma mudança de situação registrada.</p>
        )}
      </div>

      <Dialog
        open={novo !== ""}
        onOpenChange={(open) => {
          if (!open) {
            setNovo("");
            setMotivo("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar mudança de situação</DialogTitle>
            <DialogDescription>
              {clinic.name}: de “{lifecycleLabel(clinic.lifecycleStatus)}” para “{lifecycleLabel(novo || null)}”.
              {exigeMotivo ? " A equipe da clínica perde o acesso operacional imediatamente." : ""}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="motivo">Motivo {exigeMotivo ? "(obrigatório)" : "(opcional)"}</Label>
            <Textarea
              id="motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className="mt-1"
              rows={3}
              placeholder="Ex.: contrato encerrado, inadimplência, período de teste concluído"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setNovo("");
                setMotivo("");
              }}
            >
              Cancelar
            </Button>
            <Button onClick={() => void confirmar()} disabled={busy}>
              {busy ? "Salvando…" : "Confirmar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
