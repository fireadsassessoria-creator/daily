/** Fechamento mensal por paciente (nota de convênio) e baixa do recebimento. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { usePrototypeStore } from "@/lib/data/store";
import {
  cancelPlanInvoice, createPlanInvoice, listPlanClosing, listPlanInvoices, registerPlanInvoicePayment,
  type ClosingSession, type PlanInvoice,
} from "@/lib/data/authorizations";
import { formatBRL, moneyInput, parseMoney, PAYMENT_METHODS } from "@/lib/data/finance";
import type { ClinicModule } from "@/lib/data/types";

const dataBR = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const STATUS: Record<PlanInvoice["status"], string> = {
  emitida: "A receber", recebida_parcial: "Recebida parcialmente", recebida: "Recebida", cancelada: "Cancelada",
};

interface Grupo { key: string; patientName: string; planName: string; moduleId: string; moduleName: string; sessoes: ClosingSession[] }

export function PlanInvoices({ clinicId, modules }: { clinicId: string; modules: ClinicModule[] }) {
  const { canInModule } = usePrototypeStore();
  const [competencia, setCompetencia] = useState(hojeSP().slice(0, 7));
  const [sessoes, setSessoes] = useState<ClosingSession[]>([]);
  const [notas, setNotas] = useState<PlanInvoice[]>([]);
  const [situacao, setSituacao] = useState<"aberta" | "recebida" | "todas">("aberta");
  const [erro, setErro] = useState<string | null>(null);
  const [emitir, setEmitir] = useState<{ grupo: Grupo; sel: Set<string>; numero: string; emissao: string; previsao: string; req: string } | null>(null);
  const [baixa, setBaixa] = useState<{ nota: PlanInvoice; valor: string; data: string; metodo: string; req: string } | null>(null);
  const [cancelar, setCancelar] = useState<{ nota: PlanInvoice; motivo: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [dlgErro, setDlgErro] = useState<string | null>(null);
  const ids = useMemo(() => modules.map((m) => m.id), [modules]);

  const carregar = useCallback(async () => {
    if (!clinicId || ids.length === 0) return;
    setErro(null);
    try {
      const fech = ids.filter((id) => canInModule("financeiro.cobranca_gerenciar", id));
      const [s, n] = await Promise.all([
        fech.length ? listPlanClosing({ clinicId, moduleIds: fech, competence: `${competencia}-01` }) : Promise.resolve([]),
        listPlanInvoices({ clinicId, moduleIds: ids, situacao: situacao === "todas" ? null : situacao }),
      ]);
      setSessoes(s);
      setNotas(n);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }, [clinicId, ids, competencia, situacao, canInModule]);

  useEffect(() => { void carregar(); }, [carregar]);

  const grupos = useMemo(() => {
    const m = new Map<string, Grupo>();
    for (const s of sessoes) {
      const key = `${s.patientId}|${s.planId}|${s.moduleId}`;
      const g = m.get(key) ?? { key, patientName: s.patientName, planName: s.planName, moduleId: s.moduleId, moduleName: s.moduleName, sessoes: [] };
      g.sessoes.push(s);
      m.set(key, g);
    }
    return [...m.values()];
  }, [sessoes]);

  const totais = useMemo(() => {
    const abertas = notas.filter((n) => n.status === "emitida" || n.status === "recebida_parcial");
    return {
      pendente: sessoes.reduce((a, s) => a + s.amountCents, 0),
      cobrado: notas.reduce((a, n) => a + n.amountCents, 0),
      recebido: notas.reduce((a, n) => a + n.receivedCents, 0),
      aReceber: abertas.reduce((a, n) => a + n.amountCents - n.receivedCents, 0),
    };
  }, [sessoes, notas]);

  async function confirmarEmissao() {
    if (!emitir) return;
    setDlgErro(null);
    if (emitir.sel.size === 0) return setDlgErro("Selecione ao menos uma sessão.");
    if (!emitir.numero.trim()) return setDlgErro("Informe o número da nota.");
    setEnviando(true);
    try {
      await createPlanInvoice({
        chargeIds: [...emitir.sel], number: emitir.numero.trim(), competence: `${competencia}-01`,
        issuedOn: emitir.emissao, expectedOn: emitir.previsao || null, requestId: emitir.req,
      });
      setEmitir(null);
      await carregar();
    } catch (e) {
      setDlgErro(e instanceof Error ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarBaixa() {
    if (!baixa) return;
    setDlgErro(null);
    const v = parseMoney(baixa.valor);
    if (!v || v <= 0) return setDlgErro("Informe o valor recebido.");
    setEnviando(true);
    try {
      await registerPlanInvoicePayment({
        invoiceId: baixa.nota.id, amountCents: v, paidOn: baixa.data, method: baixa.metodo, requestId: baixa.req,
      });
      setBaixa(null);
      await carregar();
    } catch (e) {
      setDlgErro(e instanceof Error ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarCancelamento() {
    if (!cancelar) return;
    setDlgErro(null);
    if (!cancelar.motivo.trim()) return setDlgErro("Informe o motivo do cancelamento.");
    setEnviando(true);
    try {
      await cancelPlanInvoice(cancelar.nota.id, cancelar.motivo.trim());
      setCancelar(null);
      await carregar();
    } catch (e) {
      setDlgErro(e instanceof Error ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  }

  const card = (t: string, v: number, d: string) => (
    <div className="rounded-xl border border-border bg-card p-4 shadow-panel">
      <p className="text-xs font-semibold uppercase text-muted-foreground">{t}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums">{formatBRL(v)}</p>
      <p className="mt-1 text-xs text-muted-foreground">{d}</p>
    </div>
  );

  return (
    <div className="mb-8 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {card("Sessões sem nota", totais.pendente, "Realizadas na competência, aguardando fechamento.")}
        {card("Cobrado em notas", totais.cobrado, "Notas listadas abaixo.")}
        {card("Recebido", totais.recebido, "Entrou no caixa na data do recebimento.")}
        {card("A receber", totais.aReceber, "Saldo das notas em aberto.")}
      </div>
      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      <section className="rounded-xl border border-border bg-card p-4 shadow-panel">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Fechamento por paciente</h3>
            <p className="text-xs text-muted-foreground">Sessões de convênio realizadas no mês e ainda sem nota.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fc_comp">Competência</Label>
            <Input id="fc_comp" type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
          </div>
        </div>
        {grupos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma sessão pendente de nota nesta competência.</p>
        ) : (
          <ul className="divide-y divide-border">
            {grupos.map((g) => (
              <li key={g.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="text-sm font-medium">{g.patientName}</p>
                  <p className="text-xs text-muted-foreground">
                    {g.planName} · {g.moduleName} · {g.sessoes.length} sessão(ões) ·{" "}
                    {formatBRL(g.sessoes.reduce((a, s) => a + s.amountCents, 0))}
                  </p>
                </div>
                <Button size="sm" onClick={() => { setDlgErro(null); setEmitir({ grupo: g, sel: new Set(g.sessoes.map((s) => s.chargeId)), numero: "", emissao: hojeSP(), previsao: "", req: crypto.randomUUID() }); }}>
                  Gerar nota
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-4 shadow-panel">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h3 className="text-sm font-semibold">Notas de convênio</h3>
          <Select value={situacao} onValueChange={(v) => setSituacao(v as typeof situacao)}>
            <SelectTrigger className="w-44" aria-label="Situação das notas"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="aberta">A receber</SelectItem>
              <SelectItem value="recebida">Recebidas</SelectItem>
              <SelectItem value="todas">Todas</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {notas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma nota nesta situação.</p>
        ) : (
          <ul className="divide-y divide-border">
            {notas.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="text-sm font-medium">Nota {n.number} · {n.patientName}</p>
                  <p className="text-xs text-muted-foreground">
                    {n.planName} · competência {n.competence.slice(5, 7)}/{n.competence.slice(0, 4)} · {n.sessions} sessão(ões) · emitida {dataBR(n.issuedOn)} · previsão {dataBR(n.expectedOn)}
                  </p>
                  <p className="text-xs tabular-nums">
                    Cobrado {formatBRL(n.amountCents)} · recebido {formatBRL(n.receivedCents)} · a receber {formatBRL(n.amountCents - n.receivedCents)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{STATUS[n.status]}</Badge>
                  {(n.status === "emitida" || n.status === "recebida_parcial") && canInModule("financeiro.receber", n.moduleId) ? (
                    <Button size="sm" variant="outline" onClick={() => { setDlgErro(null); setBaixa({ nota: n, valor: moneyInput(n.amountCents - n.receivedCents), data: hojeSP(), metodo: "transferencia", req: crypto.randomUUID() }); }}>
                      Dar baixa
                    </Button>
                  ) : null}
                  {n.status === "emitida" && n.receivedCents === 0 && canInModule("financeiro.cobranca_gerenciar", n.moduleId) ? (
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setDlgErro(null); setCancelar({ nota: n, motivo: "" }); }}>
                      Cancelar nota
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={emitir !== null} onOpenChange={(o) => !o && setEmitir(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Gerar nota — {emitir?.grupo.patientName}</DialogTitle>
            <DialogDescription>As sessões selecionadas ficam marcadas e não entram em outra nota.</DialogDescription>
          </DialogHeader>
          {emitir ? (
            <div className="space-y-3">
              <ul className="max-h-48 space-y-1 overflow-y-auto rounded border border-border p-2">
                {emitir.grupo.sessoes.map((s) => (
                  <li key={s.chargeId}>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={emitir.sel.has(s.chargeId)}
                        onCheckedChange={(c) => {
                          const sel = new Set(emitir.sel);
                          if (c) sel.add(s.chargeId); else sel.delete(s.chargeId);
                          setEmitir({ ...emitir, sel });
                        }}
                      />
                      {dataBR(s.sessionDate)} · {formatBRL(s.amountCents)}
                      {s.authorizationNumber ? ` · guia ${s.authorizationNumber}` : " · sem guia"}
                    </label>
                  </li>
                ))}
              </ul>
              <p className="text-sm">
                Total: <strong>{formatBRL(emitir.grupo.sessoes.filter((s) => emitir.sel.has(s.chargeId)).reduce((a, s) => a + s.amountCents, 0))}</strong>
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="nf_num">Número da nota</Label>
                  <Input id="nf_num" value={emitir.numero} onChange={(e) => setEmitir({ ...emitir, numero: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nf_em">Emissão</Label>
                  <Input id="nf_em" type="date" value={emitir.emissao} onChange={(e) => setEmitir({ ...emitir, emissao: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nf_prev">Previsão de pagamento</Label>
                  <Input id="nf_prev" type="date" value={emitir.previsao} onChange={(e) => setEmitir({ ...emitir, previsao: e.target.value })} />
                </div>
              </div>
              {dlgErro ? <p className="text-sm text-destructive">{dlgErro}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEmitir(null)}>Cancelar</Button>
            <Button onClick={confirmarEmissao} disabled={enviando}>{enviando ? "Gerando…" : "Gerar nota"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={baixa !== null} onOpenChange={(o) => !o && setBaixa(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dar baixa — Nota {baixa?.nota.number}</DialogTitle>
            <DialogDescription>O valor entra no caixa na data do recebimento. Recebimento menor (glosa) deixa saldo em aberto.</DialogDescription>
          </DialogHeader>
          {baixa ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="bx_v">Valor recebido (R$)</Label>
                <Input id="bx_v" inputMode="decimal" value={baixa.valor} onChange={(e) => setBaixa({ ...baixa, valor: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bx_d">Data do recebimento</Label>
                <Input id="bx_d" type="date" value={baixa.data} onChange={(e) => setBaixa({ ...baixa, data: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bx_m">Forma</Label>
                <Select value={baixa.metodo} onValueChange={(v) => setBaixa({ ...baixa, metodo: v })}>
                  <SelectTrigger id="bx_m"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {dlgErro ? <p className="text-sm text-destructive sm:col-span-3">{dlgErro}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setBaixa(null)}>Cancelar</Button>
            <Button onClick={confirmarBaixa} disabled={enviando}>{enviando ? "Registrando…" : "Confirmar baixa"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={cancelar !== null} onOpenChange={(o) => !o && setCancelar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar nota {cancelar?.nota.number}</DialogTitle>
            <DialogDescription>
              As {cancelar?.nota.sessions} sessão(ões) desta nota voltam para "Sessões sem nota" e poderão entrar em outra nota. A nota fica no histórico como cancelada.
            </DialogDescription>
          </DialogHeader>
          {cancelar ? (
            <div className="space-y-1.5">
              <Label htmlFor="nf_cancel">Motivo do cancelamento</Label>
              <Input id="nf_cancel" value={cancelar.motivo} onChange={(e) => setCancelar({ ...cancelar, motivo: e.target.value })} />
            </div>
          ) : null}
          {dlgErro ? <p className="text-sm text-destructive">{dlgErro}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelar(null)}>Voltar</Button>
            <Button variant="destructive" onClick={confirmarCancelamento} disabled={enviando}>{enviando ? "Cancelando…" : "Cancelar nota"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
