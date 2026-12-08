/**
 * Parte 2 — gestão financeira de convênios: lista das cobranças com plano,
 * faturamento (solicitação ao convênio) e registro do repasse.
 * Toda regra (permissão, saldo, idempotência) é do banco; aqui só chamamos.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/app/Page";
import { usePrototypeStore } from "@/lib/data/store";
import { listBudgetPlans, type BudgetPlan } from "@/lib/data/budgets";
import {
  describeFinanceError,
  formatBRL,
  getPlanFinanceSummary,
  listPlanCharges,
  markPlanBilled,
  moneyInput,
  parseMoney,
  PAYMENT_METHODS,
  registerPlanPayment,
  PLAN_BILLING_LABEL,
  type PaymentMethod,
  type PlanChargeRow,
  type PlanFinanceSummary,
} from "@/lib/data/finance";
import type { ClinicModule } from "@/lib/data/types";

const TAMANHO = 20;

function dataBR(d: string | null): string {
  return d ? d.split("-").reverse().join("/") : "—";
}

export function PlanReceivables({
  clinicId,
  modules,
}: {
  clinicId: string;
  modules: ClinicModule[];
}) {
  const { canInModule } = usePrototypeStore();

  const [moduloFiltro, setModuloFiltro] = useState("todos");
  const [planoFiltro, setPlanoFiltro] = useState("todos");
  const [situacao, setSituacao] = useState("todas");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [pagina, setPagina] = useState(1);
  const [linhas, setLinhas] = useState<PlanChargeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [resumo, setResumo] = useState<PlanFinanceSummary | null>(null);
  const [planos, setPlanos] = useState<BudgetPlan[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [solicitar, setSolicitar] = useState<PlanChargeRow | null>(null);
  const [repasse, setRepasse] = useState<PlanChargeRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setTermo(busca);
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [busca]);

  const escopo = useMemo(
    () => (moduloFiltro === "todos" ? modules : modules.filter((m) => m.id === moduloFiltro)),
    [modules, moduloFiltro],
  );
  const escopoIds = useMemo(() => escopo.map((m) => m.id), [escopo]);

  useEffect(() => {
    if (!clinicId || escopoIds.length === 0) {
      setPlanos([]);
      return;
    }
    listBudgetPlans({ clinicId, moduleIds: escopoIds })
      .then(setPlanos)
      .catch(() => setPlanos([]));
  }, [clinicId, escopoIds]);

  useEffect(() => {
    if (planoFiltro !== "todos" && !planos.some((p) => p.id === planoFiltro)) {
      setPlanoFiltro("todos");
    }
  }, [planos, planoFiltro]);

  const carregar = useCallback(async () => {
    if (!clinicId || escopoIds.length === 0) {
      setLinhas([]);
      setTotal(0);
      setResumo(null);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const [r, s] = await Promise.all([
        listPlanCharges({
          clinicId,
          moduleIds: escopoIds,
          planId: planoFiltro === "todos" ? null : planoFiltro,
          from: de || null,
          to: ate || null,
          situacao: situacao === "todas" ? null : situacao,
          search: termo || null,
          page: pagina,
          pageSize: TAMANHO,
        }),
        getPlanFinanceSummary({
          clinicId,
          moduleIds: escopoIds,
          from: de || null,
          to: ate || null,
        }),
      ]);
      setLinhas(r.rows);
      setTotal(r.total);
      setResumo(s);
    } catch (e) {
      setErro(describeFinanceError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
  }, [clinicId, escopoIds, planoFiltro, de, ate, situacao, termo, pagina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function podeFaturar(moduleId: string): boolean {
    return canInModule("financeiro.cobranca_gerenciar", moduleId);
  }
  function podeReceber(moduleId: string): boolean {
    return canInModule("financeiro.receber", moduleId);
  }

  const paginas = Math.max(1, Math.ceil(total / TAMANHO));

  return (
    <>
      {resumo ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Aguardando solicitação</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{formatBRL(resumo.convenioAguardando)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Valor esperado ainda não faturado ao convênio.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Solicitado a receber</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{formatBRL(resumo.convenioSolicitado)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Faturado e ainda não repassado (total ou parcial).</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Recebido de convênios</p>
            <p className="mt-2 text-xl font-semibold tabular-nums text-primary">{formatBRL(resumo.convenioRecebido)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Repasses efetivos menos estornos, pela data real.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Saldo esperado</p>
            <p className="mt-2 text-xl font-semibold tabular-nums text-warning-foreground">{formatBRL(resumo.convenioSaldoEsperado)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Total que os convênios ainda devem no período.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Particular</p>
            <p className="mt-2 text-xl font-semibold tabular-nums text-primary">{formatBRL(resumo.particularRecebido)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Recebido no período · em aberto: {formatBRL(resumo.particularAberto)}.</p>
          </div>
        </div>
      ) : null}

      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-2 lg:grid-cols-6">
        <div className="space-y-1.5">
          <Label htmlFor="cv_mod">Módulo</Label>
          <Select value={moduloFiltro} onValueChange={(v) => { setModuloFiltro(v); setPagina(1); }}>
            <SelectTrigger id="cv_mod"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os autorizados</SelectItem>
              {modules.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cv_plano">Operadora/plano</Label>
          <Select value={planoFiltro} onValueChange={(v) => { setPlanoFiltro(v); setPagina(1); }}>
            <SelectTrigger id="cv_plano"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              {planos.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.operator ? `${p.operator} · ${p.name}` : p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cv_de">Vencimento de</Label>
          <Input id="cv_de" type="date" value={de} onChange={(e) => { setDe(e.target.value); setPagina(1); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cv_ate">até</Label>
          <Input id="cv_ate" type="date" value={ate} onChange={(e) => { setAte(e.target.value); setPagina(1); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cv_sit">Situação do convênio</Label>
          <Select value={situacao} onValueChange={(v) => { setSituacao(v); setPagina(1); }}>
            <SelectTrigger id="cv_sit"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="aguardando_faturamento">Aguardando faturamento</SelectItem>
              <SelectItem value="faturado">Faturado/solicitado</SelectItem>
              <SelectItem value="recebido_parcial">Recebido parcialmente</SelectItem>
              <SelectItem value="recebido">Recebido</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cv_busca">Paciente</Label>
          <Input id="cv_busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome" />
        </div>
      </div>

      {erro ? (
        <div className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {erro}
        </div>
      ) : null}

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : linhas.length === 0 ? (
        <EmptyState
          title="Nenhuma cobrança de convênio"
          description="Cobranças de convênio nascem no painel do atendimento, na Agenda, quando o responsável pelo pagamento é um plano do paciente."
        />
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-max text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Paciente</th>
                <th className="px-3 py-2">Atendimento</th>
                <th className="px-3 py-2">Módulo</th>
                <th className="px-3 py-2">Operadora/plano</th>
                <th className="px-3 py-2">Esperado</th>
                <th className="px-3 py-2">Recebido</th>
                <th className="px-3 py-2">Saldo</th>
                <th className="px-3 py-2">Solicitado</th>
                <th className="px-3 py-2">Último repasse</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((r) => (
                <tr key={r.chargeId} className="border-b border-border transition-colors last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">{r.patientName}</td>
                  <td className="px-3 py-2">
                    {r.startsAt ? r.startsAt.slice(0, 10).split("-").reverse().join("/") : "—"}
                  </td>
                  <td className="px-3 py-2">{r.moduleName}</td>
                  <td className="px-3 py-2">
                    {r.planOperator ? `${r.planOperator} · ${r.planName}` : r.planName}
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">{formatBRL(r.planExpectedCents)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-primary">{formatBRL(r.planReceivedCents)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-warning-foreground">
                    {formatBRL(Math.max(r.planExpectedCents - r.planReceivedCents, 0))}
                  </td>
                  <td className="px-3 py-2">
                    {dataBR(r.planRequestedOn)}
                    {r.planProtocol ? (
                      <span className="block text-xs text-muted-foreground">{r.planProtocol}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">{dataBR(r.planLastReceivedOn)}</td>
                  <td className="px-3 py-2">
                    {r.status === "cancelada" ? (
                      <Badge variant="outline">Cancelada</Badge>
                    ) : (
                      <Badge variant="outline">{PLAN_BILLING_LABEL[r.planBillingStatus]}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {r.status === "ativa" ? (
                      <div className="flex flex-wrap gap-2">
                        {r.planBillingStatus === "aguardando_faturamento" && podeFaturar(r.moduleId) ? (
                          <Button size="sm" variant="outline" onClick={() => setSolicitar(r)}>
                            Marcar como solicitado
                          </Button>
                        ) : null}
                        {(r.planBillingStatus === "faturado" || r.planBillingStatus === "recebido_parcial") &&
                        r.planReceivedCents < r.planExpectedCents &&
                        podeReceber(r.moduleId) ? (
                          <Button size="sm" onClick={() => setRepasse(r)}>
                            Registrar repasse
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {resumo && resumo.porOperadora.length > 0 ? (
        <section className="mt-4 min-w-0 rounded-xl border border-border bg-card p-5 shadow-panel">
          <h2 className="text-sm font-semibold">Valores por operadora/plano</h2>
          <div className="mt-3 max-w-full overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr className="text-left text-xs uppercase text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Operadora</th>
                  <th className="px-3 py-2 font-medium">Plano</th>
                  <th className="px-3 py-2 text-right font-medium">Esperado</th>
                  <th className="px-3 py-2 text-right font-medium">Recebido</th>
                  <th className="px-3 py-2 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {resumo.porOperadora.map((o) => (
                  <tr key={`${o.operador}-${o.plano}`} className="border-t border-border">
                    <td className="px-3 py-2">{o.operador}</td>
                    <td className="px-3 py-2">{o.plano}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatBRL(o.esperadoCents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-primary">{formatBRL(o.recebidoCents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-warning-foreground">{formatBRL(o.saldoCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {total > TAMANHO ? (
        <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Página {pagina} de {paginas} · {total} cobrança(s)
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
              Anterior
            </Button>
            <Button variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)}>
              Próxima
            </Button>
          </div>
        </div>
      ) : null}

      <SolicitarDialog
        row={solicitar}
        onClose={() => setSolicitar(null)}
        onDone={() => {
          setSolicitar(null);
          void carregar();
        }}
      />
      <RepasseDialog
        row={repasse}
        onClose={() => setRepasse(null)}
        onDone={() => {
          setRepasse(null);
          void carregar();
        }}
      />
    </>
  );
}

function SolicitarDialog({
  row,
  onClose,
  onDone,
}: {
  row: PlanChargeRow | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [data, setData] = useState("");
  const [protocolo, setProtocolo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (row) {
      setData(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
      setProtocolo("");
      setErro(null);
      setSalvando(false);
    }
  }, [row]);

  async function confirmar() {
    if (!row || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await markPlanBilled({
        chargeId: row.chargeId,
        requestedOn: data || null,
        protocol: protocolo || null,
        requestId: crypto.randomUUID(),
      });
      onDone();
    } catch (e) {
      setErro(describeFinanceError(e instanceof Error ? e.message : String(e)));
      setSalvando(false);
    }
  }

  return (
    <Dialog open={!!row} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Marcar como solicitado ao convênio</DialogTitle>
          <DialogDescription>
            Registra que a cobrança de {row ? formatBRL(row.planExpectedCents) : ""} foi informada no sistema do
            convênio. Nenhum valor entra no caixa nesta etapa.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sol_data">Data da solicitação</Label>
            <Input id="sol_data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sol_prot">Protocolo/referência (opcional)</Label>
            <Input
              id="sol_prot"
              value={protocolo}
              onChange={(e) => setProtocolo(e.target.value)}
              placeholder="Número do protocolo no convênio"
            />
          </div>
          {erro ? <p className="text-sm text-destructive">{erro}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={() => void confirmar()} disabled={salvando || !data}>
            {salvando ? "Salvando…" : "Confirmar solicitação"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RepasseDialog({
  row,
  onClose,
  onDone,
}: {
  row: PlanChargeRow | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [valor, setValor] = useState("");
  const [data, setData] = useState("");
  const [metodo, setMetodo] = useState<PaymentMethod>("transferencia");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const saldo = row ? Math.max(row.planExpectedCents - row.planReceivedCents, 0) : 0;

  useEffect(() => {
    if (row) {
      setValor(moneyInput(Math.max(row.planExpectedCents - row.planReceivedCents, 0)));
      setData(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
      setMetodo("transferencia");
      setErro(null);
      setSalvando(false);
    }
  }, [row]);

  const cents = parseMoney(valor);

  async function confirmar() {
    if (!row || salvando) return;
    if (cents === null || cents <= 0) {
      setErro("Informe um valor válido maior que zero.");
      return;
    }
    if (cents > saldo) {
      setErro("Valor acima do saldo esperado do convênio.");
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      await registerPlanPayment({
        chargeId: row.chargeId,
        amountCents: cents,
        paidOn: data,
        method: metodo,
        requestId: crypto.randomUUID(),
      });
      onDone();
    } catch (e) {
      setErro(describeFinanceError(e instanceof Error ? e.message : String(e)));
      setSalvando(false);
    }
  }

  return (
    <Dialog open={!!row} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar repasse do convênio</DialogTitle>
          <DialogDescription>
            Somente o valor efetivamente recebido entra no caixa. Saldo esperado do convênio:{" "}
            {formatBRL(saldo)}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rep_valor">Valor recebido</Label>
            <Input
              id="rep_valor"
              inputMode="decimal"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="0,00"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rep_data">Data do repasse</Label>
            <Input id="rep_data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rep_metodo">Forma de recebimento</Label>
            <Select value={metodo} onValueChange={(v) => setMetodo(v as PaymentMethod)}>
              <SelectTrigger id="rep_metodo"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {erro ? <p className="text-sm text-destructive">{erro}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={() => void confirmar()} disabled={salvando || !data}>
            {salvando ? "Salvando…" : "Registrar repasse"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
