import { createFileRoute } from "@tanstack/react-router";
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
import { describePlatformError } from "@/lib/data/platform";
import {
  brl,
  centsToInput,
  listPlans,
  parseBrlToCents,
  savePlan,
  setPlanActive,
  type CommercialPlan,
} from "@/lib/data/commercial";

export const Route = createFileRoute("/_authenticated/plataforma/planos")({
  ssr: false,
  component: PlanosPage,
});

interface Draft {
  id: string | null;
  name: string;
  description: string;
  price: string;
  modules: string;
  users: string;
  trial: string;
  extraModule: string;
  extraUser: string;
}

const emptyDraft = (): Draft => ({
  id: null,
  name: "",
  description: "",
  price: "",
  modules: "1",
  users: "15",
  trial: "30",
  extraModule: "",
  extraUser: "",
});

const toDraft = (p: CommercialPlan): Draft => ({
  id: p.id,
  name: p.name,
  description: p.description ?? "",
  price: centsToInput(p.monthlyPriceCents),
  modules: String(p.includedModules),
  users: String(p.includedUsers),
  trial: String(p.trialDays),
  extraModule: centsToInput(p.extraModulePriceCents),
  extraUser: centsToInput(p.extraUserPriceCents),
});

function PlanosPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["platform-plans"], queryFn: listPlans, retry: false });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmar, setConfirmar] = useState<CommercialPlan | null>(null);

  async function salvar() {
    if (!draft || busy) return;
    if (!draft.name.trim()) {
      toast.error("Informe o nome do plano.");
      return;
    }
    setBusy(true);
    try {
      await savePlan({
        planId: draft.id,
        name: draft.name,
        description: draft.description,
        monthlyPriceCents: parseBrlToCents(draft.price),
        includedModules: Number(draft.modules) || 1,
        includedUsers: Number(draft.users) || 1,
        trialDays: Number(draft.trial) || 0,
        extraModulePriceCents: parseBrlToCents(draft.extraModule),
        extraUserPriceCents: parseBrlToCents(draft.extraUser),
      });
      toast.success(draft.id ? "Plano atualizado." : "Plano criado.");
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: ["platform-plans"] });
    } catch (e) {
      toast.error(describePlatformError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  async function alternar(p: CommercialPlan) {
    setBusy(true);
    try {
      await setPlanActive(p.id, !p.active);
      toast.success(p.active ? "Plano inativado." : "Plano reativado.");
      setConfirmar(null);
      await queryClient.invalidateQueries({ queryKey: ["platform-plans"] });
    } catch (e) {
      toast.error(describePlatformError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  const plans = query.data ?? [];

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Planos comerciais</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Condições comerciais usadas nas assinaturas das clínicas. Os valores são opcionais e servem apenas de
            referência: não há cobrança automática nesta etapa.
          </p>
        </div>
        <Button onClick={() => setDraft(emptyDraft())}>Novo plano</Button>
      </div>

      {query.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando planos…</p>
      ) : query.error ? (
        <p className="text-sm text-destructive">{describePlatformError((query.error as Error).message)}</p>
      ) : plans.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center shadow-sm">
          <h2 className="text-base font-medium">Nenhum plano cadastrado</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
            Crie o primeiro plano para poder vinculá-lo às clínicas.
          </p>
        </div>
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">Planos comerciais</caption>
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2">Plano</th>
                <th scope="col" className="px-3 py-2">Situação</th>
                <th scope="col" className="px-3 py-2">Mensal</th>
                <th scope="col" className="px-3 py-2">Módulos</th>
                <th scope="col" className="px-3 py-2">Usuários</th>
                <th scope="col" className="px-3 py-2">Teste</th>
                <th scope="col" className="px-3 py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id} className="border-t border-border transition-colors hover:bg-muted/35">
                  <td className="px-3 py-2">
                    <span className="font-medium">{p.name}</span>
                    {p.isDefault ? (
                      <Badge variant="secondary" className="ml-2">
                        Padrão
                      </Badge>
                    ) : null}
                    {p.description ? (
                      <p className="text-xs text-muted-foreground">{p.description}</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={p.active ? "default" : "outline"}>{p.active ? "Ativo" : "Inativo"}</Badge>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{brl(p.monthlyPriceCents)}</td>
                  <td className="px-3 py-2 text-muted-foreground">{p.includedModules}</td>
                  <td className="px-3 py-2 text-muted-foreground">{p.includedUsers}</td>
                  <td className="px-3 py-2 text-muted-foreground">{p.trialDays} dias</td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setDraft(toDraft(p))}>
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={p.isDefault && p.active}
                        onClick={() => setConfirmar(p)}
                      >
                        {p.active ? "Inativar" : "Reativar"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Editar plano" : "Novo plano"}</DialogTitle>
            <DialogDescription>
              Preços são opcionais. Deixe em branco enquanto a condição comercial não estiver definida.
            </DialogDescription>
          </DialogHeader>
          {draft ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label htmlFor="plano-nome">Nome</Label>
                <Input
                  id="plano-nome"
                  className="mt-1"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="plano-desc">Descrição curta (opcional)</Label>
                <Textarea
                  id="plano-desc"
                  className="mt-1"
                  rows={2}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="plano-preco">Mensalidade (R$, opcional)</Label>
                <Input
                  id="plano-preco"
                  className="mt-1"
                  inputMode="decimal"
                  value={draft.price}
                  onChange={(e) => setDraft({ ...draft, price: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="plano-teste">Dias de teste</Label>
                <Input
                  id="plano-teste"
                  className="mt-1"
                  type="number"
                  min={0}
                  value={draft.trial}
                  onChange={(e) => setDraft({ ...draft, trial: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="plano-modulos">Módulos incluídos</Label>
                <Input
                  id="plano-modulos"
                  className="mt-1"
                  type="number"
                  min={1}
                  value={draft.modules}
                  onChange={(e) => setDraft({ ...draft, modules: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="plano-usuarios">Usuários incluídos</Label>
                <Input
                  id="plano-usuarios"
                  className="mt-1"
                  type="number"
                  min={1}
                  value={draft.users}
                  onChange={(e) => setDraft({ ...draft, users: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="plano-extra-modulo">Módulo adicional (R$, opcional)</Label>
                <Input
                  id="plano-extra-modulo"
                  className="mt-1"
                  inputMode="decimal"
                  value={draft.extraModule}
                  onChange={(e) => setDraft({ ...draft, extraModule: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="plano-extra-usuario">Pacote de usuário adicional (R$, opcional)</Label>
                <Input
                  id="plano-extra-usuario"
                  className="mt-1"
                  inputMode="decimal"
                  value={draft.extraUser}
                  onChange={(e) => setDraft({ ...draft, extraUser: e.target.value })}
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void salvar()} disabled={busy}>
              {busy ? "Salvando…" : "Confirmar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmar !== null} onOpenChange={(open) => !open && setConfirmar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmar?.active ? "Inativar plano" : "Reativar plano"}</DialogTitle>
            <DialogDescription>
              {confirmar?.active
                ? "O plano deixa de aparecer para novas assinaturas. As clínicas que já o usam continuam como estão e nada é apagado."
                : "O plano volta a ficar disponível para novas assinaturas."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmar(null)}>
              Cancelar
            </Button>
            <Button onClick={() => confirmar && void alternar(confirmar)} disabled={busy}>
              {busy ? "Salvando…" : "Confirmar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
