import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { dateTimeBR, describePlatformError } from "@/lib/data/platform";
import {
  COMMERCIAL_ACTIONS,
  COMMERCIAL_STATUSES,
  brl,
  commercialLabel,
  dateOnlyBR,
  getPlatformSubscription,
  platformCommercialAction,
  updateSubscription,
  type CommercialAction,
} from "@/lib/data/commercial";


interface Form {
  planId: string;
  status: string;
  moduleLimit: string;
  userLimit: string;
  trialEndsOn: string;
  nextDueOn: string;
  notes: string;
  reason: string;
}

/** Seção comercial da clínica na área da plataforma (sem dados clínicos). */
export function ClinicCommercial({ clinicId }: { clinicId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["platform-subscription", clinicId],
    queryFn: () => getPlatformSubscription(clinicId),
    retry: false,
  });
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [acao, setAcao] = useState<CommercialAction | null>(null);
  const [motivoAcao, setMotivoAcao] = useState("");

  const sub = query.data?.subscription ?? null;
  const uso = query.data?.usage;
  const adicionais = Math.max(0, (sub?.contractedModules ?? 1) - (query.data?.plan?.includedModules ?? 1));


  function abrir() {
    const planos = query.data?.plans ?? [];
    setForm({
      planId: sub?.planId ?? planos[0]?.id ?? "",
      status: sub?.commercialStatus ?? "teste",
      moduleLimit: String(sub?.moduleLimit ?? 1),
      userLimit: String(sub?.userLimit ?? 15),
      trialEndsOn: sub?.trialEndsOn ?? "",
      nextDueOn: sub?.nextDueOn ?? "",
      notes: sub?.adminNotes ?? "",
      reason: "",
    });
  }

  async function confirmar() {
    if (!form || busy) return;
    if (!form.planId) {
      toast.error("Selecione um plano.");
      return;
    }
    setBusy(true);
    try {
      const changed = await updateSubscription({
        clinicId,
        planId: form.planId,
        commercialStatus: form.status,
        moduleLimit: Number(form.moduleLimit) || 1,
        userLimit: Number(form.userLimit) || 1,
        trialEndsOn: form.trialEndsOn || null,
        nextDueOn: form.nextDueOn || null,
        adminNotes: form.notes,
        reason: form.reason,
      });
      toast[changed ? "success" : "info"](changed ? "Assinatura atualizada." : "Nada foi alterado.");
      setForm(null);
      await queryClient.invalidateQueries({ queryKey: ["platform-subscription", clinicId] });
    } catch (e) {
      toast.error(describePlatformError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  async function executarAcao() {
    if (!acao || busy) return;
    const def = COMMERCIAL_ACTIONS.find((a) => a.value === acao);
    if (def?.requerMotivo && !motivoAcao.trim()) {
      toast.error("Informe o motivo desta mudança comercial.");
      return;
    }
    setBusy(true);
    try {
      const changed = await platformCommercialAction({ clinicId, action: acao, reason: motivoAcao });
      toast[changed ? "success" : "info"](changed ? "Situação comercial atualizada." : "Nada foi alterado.");
      setAcao(null);
      setMotivoAcao("");
      await queryClient.invalidateQueries({ queryKey: ["platform-subscription", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["platform-clinic", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["platform-clinics"] });
    } catch (e) {
      toast.error(describePlatformError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-medium">Plano e assinatura</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Controle comercial manual. Confirmar o pagamento libera o uso da clínica; pendência, suspensão e
            cancelamento bloqueiam o acesso na mesma operação.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={abrir} disabled={query.isLoading || !!query.error}>
          Ajustar assinatura
        </Button>
      </div>

      {query.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando dados comerciais…</p>
      ) : query.error ? (
        <p className="text-sm text-destructive">{describePlatformError((query.error as Error).message)}</p>
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Plano</dt>
              <dd className="font-medium">{query.data?.plan?.name ?? "Sem plano vinculado"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Estado comercial</dt>
              <dd>
                <Badge variant="outline">{commercialLabel(sub?.commercialStatus)}</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Valor base do plano</dt>
              <dd className="font-medium">{brl(query.data?.plan?.monthlyPriceCents ?? null)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Módulos contratados</dt>
              <dd className="font-medium">{sub?.contractedModules ?? 1}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Módulos adicionais</dt>
              <dd className="font-medium">
                {adicionais} × {brl(query.data?.plan?.extraModulePriceCents ?? null)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Total mensal calculado</dt>
              <dd className="font-medium">
                {query.data?.monthlyTotalCents === null || query.data?.monthlyTotalCents === undefined
                  ? "Sob consulta"
                  : brl(query.data.monthlyTotalCents)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Início</dt>
              <dd className="font-medium">{dateOnlyBR(sub?.startedOn)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Fim do teste</dt>
              <dd className="font-medium">{dateOnlyBR(sub?.trialEndsOn)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Próximo vencimento</dt>
              <dd className="font-medium">{dateOnlyBR(sub?.nextDueOn)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Cupom aplicado</dt>
              <dd className="font-medium">
                {query.data?.coupon
                  ? `${query.data.coupon.code} (${query.data.coupon.discountPercent}%)`
                  : "Nenhum"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Fim do benefício</dt>
              <dd className="font-medium">{dateOnlyBR(sub?.benefitEndsOn)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Módulos ativos / limite</dt>
              <dd className="font-medium">
                {uso?.modulesActive ?? 0}/{sub?.moduleLimit ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Usuários ativos / limite</dt>
              <dd className="font-medium">
                {uso?.usersActive ?? 0}/{sub?.userLimit ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Convites pendentes</dt>
              <dd className="font-medium">{uso?.invitesPending ?? 0}</dd>
            </div>
            {sub?.adminNotes ? (
              <div className="sm:col-span-3">
                <dt className="text-muted-foreground">Observação administrativa</dt>
                <dd className="font-medium">{sub.adminNotes}</dd>
              </div>
            ) : null}
          </dl>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            {COMMERCIAL_ACTIONS.map((a) => (
              <Button
                key={a.value}
                size="sm"
                variant={a.value === "confirmar_pagamento" ? "default" : "outline"}
                onClick={() => {
                  setAcao(a.value);
                  setMotivoAcao("");
                }}
                disabled={!sub}
              >
                {a.label}
              </Button>
            ))}
          </div>


          <h3 className="mt-4 text-sm font-medium">Histórico comercial</h3>
          {query.data && query.data.events.length > 0 ? (
            <ul className="mt-2 space-y-1 text-sm">
              {query.data.events.map((e) => (
                <li key={e.id} className="text-muted-foreground">
                  <span className="font-medium text-foreground">{e.action.replaceAll("_", " ")}</span> ·{" "}
                  {dateTimeBR(e.createdAt)}
                  {e.actorEmail ? ` · ${e.actorEmail}` : ""}
                  {e.reason ? ` · ${e.reason}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Nenhuma alteração comercial registrada.</p>
          )}
        </>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ajustar assinatura</DialogTitle>
            <DialogDescription>
              Reduzir um limite nunca apaga nem desativa nada: apenas impede novas criações e ativações até
              regularizar.
            </DialogDescription>
          </DialogHeader>
          {form ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label htmlFor="assin-plano">Plano</Label>
                <Select value={form.planId} onValueChange={(v) => setForm({ ...form, planId: v })}>
                  <SelectTrigger id="assin-plano" className="mt-1">
                    <SelectValue placeholder="Selecionar" />
                  </SelectTrigger>
                  <SelectContent>
                    {(query.data?.plans ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="assin-estado">Estado comercial</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger id="assin-estado" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMERCIAL_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {commercialLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="assin-teste">Fim do teste</Label>
                <Input
                  id="assin-teste"
                  className="mt-1"
                  type="date"
                  value={form.trialEndsOn}
                  onChange={(e) => setForm({ ...form, trialEndsOn: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="assin-venc">Próximo vencimento</Label>
                <Input
                  id="assin-venc"
                  className="mt-1"
                  type="date"
                  value={form.nextDueOn}
                  onChange={(e) => setForm({ ...form, nextDueOn: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="assin-mod">Limite de módulos</Label>
                <Input
                  id="assin-mod"
                  className="mt-1"
                  type="number"
                  min={1}
                  value={form.moduleLimit}
                  onChange={(e) => setForm({ ...form, moduleLimit: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="assin-user">Limite de usuários</Label>
                <Input
                  id="assin-user"
                  className="mt-1"
                  type="number"
                  min={1}
                  value={form.userLimit}
                  onChange={(e) => setForm({ ...form, userLimit: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="assin-obs">Observação administrativa (opcional)</Label>
                <Textarea
                  id="assin-obs"
                  className="mt-1"
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="assin-motivo">Motivo da alteração (opcional)</Label>
                <Input
                  id="assin-motivo"
                  className="mt-1"
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void confirmar()} disabled={busy}>
              {busy ? "Salvando…" : "Confirmar alteração"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!acao} onOpenChange={(o) => !o && setAcao(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{COMMERCIAL_ACTIONS.find((a) => a.value === acao)?.label ?? "Ação comercial"}</DialogTitle>
            <DialogDescription>
              {acao === "confirmar_pagamento"
                ? "A clínica passa a ativa e o acesso é liberado imediatamente."
                : "O acesso da clínica é bloqueado. Nenhum dado é apagado."}
            </DialogDescription>
          </DialogHeader>
          {COMMERCIAL_ACTIONS.find((a) => a.value === acao)?.requerMotivo ? (
            <div>
              <Label htmlFor="acao-motivo">Motivo</Label>
              <Textarea
                id="acao-motivo"
                className="mt-1"
                rows={2}
                value={motivoAcao}
                onChange={(e) => setMotivoAcao(e.target.value)}
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAcao(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void executarAcao()} disabled={busy}>
              {busy ? "Aplicando…" : "Confirmar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

