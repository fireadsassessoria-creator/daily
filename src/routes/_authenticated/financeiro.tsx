import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/app/AppShell";
import { PageHeader, EmptyState, RequireArea } from "@/components/app/Page";
import { AppointmentPanel } from "@/components/app/AppointmentPanel";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClinicFinance } from "@/components/app/ClinicFinance";
import { Receivables } from "@/components/app/Receivables";
import { PlanReceivables } from "@/components/app/PlanReceivables";
import { PlanInvoices } from "@/components/app/PlanInvoices";
import { usePrototypeStore } from "@/lib/data/store";
import {
  describeAgendaError,
  formatDayShort,
  getAppointment,
  timeLabel,
  type Appointment,
} from "@/lib/data/agenda";
import { chargeSituation, formatBRL, listCharges, methodLabel, listChargesByProfessional, type ChargeListRow, type ProfessionalChargeSummary } from "@/lib/data/finance";

function FormasPagamento({ formas }: { formas: ChargeListRow["paymentMethods"] }) {
  if (formas.length === 0) return <span className="text-muted-foreground">—</span>;
  if (formas.length === 1) return <span>{methodLabel(formas[0]!.method)}</span>;
  return (
    <div className="space-y-0.5">
      {formas.map((f) => (
        <div key={f.method} className="flex justify-between gap-3">
          <span>{methodLabel(f.method)}</span>
          <span className="tabular-nums text-muted-foreground">{formatBRL(f.netCents)}</span>
        </div>
      ))}
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/financeiro")({
  head: () => ({
    meta: [
      { title: "Financeiro — Daily" },
      {
        name: "description",
        content:
          "Cobranças dos atendimentos por módulo: valor, recebido líquido, saldo pendente e situação.",
      },
      { property: "og:title", content: "Financeiro — Daily" },
      {
        property: "og:description",
        content: "Lista de cobranças dos atendimentos com filtros por módulo, vencimento e situação.",
      },
    ],
  }),
  component: () => (
    <AppShell>
      <RequireArea area="financeiro">
        <FinanceiroPage />
      </RequireArea>
    </AppShell>
  ),
});

const TAMANHO = 20;

function FinanceiroPage() {
  const { clinic, module, modules, canInModule, professionals } = usePrototypeStore();

  const autorizados = useMemo(
    () => modules.filter((m) => canInModule("financeiro.ver", m.id)),
    [modules, canInModule],
  );

  const [moduloFiltro, setModuloFiltro] = useState<string>("todos");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [situacao, setSituacao] = useState<string>("todas");
  const [profFiltro, setProfFiltro] = useState<string>("todos");
  const [resumo, setResumo] = useState<ProfessionalChargeSummary[]>([]);
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [pagina, setPagina] = useState(1);
  const [linhas, setLinhas] = useState<ChargeListRow[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Appointment | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setTermo(busca);
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [busca]);

  const escopo = useMemo(() => {
    const base = module ? autorizados.filter((m) => m.id === module.id) : autorizados;
    return moduloFiltro === "todos" ? base : base.filter((m) => m.id === moduloFiltro);
  }, [autorizados, module, moduloFiltro]);

  const carregar = useCallback(async () => {
    if (!clinic || escopo.length === 0) {
      setLinhas([]);
      setTotal(0);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const r = await listCharges({
        clinicId: clinic.id,
        moduleIds: escopo.map((m) => m.id),
        from: de,
        to: ate,
        situacao: situacao === "todas" ? null : situacao,
        search: termo,
        professionalId: profFiltro === "todos" ? null : profFiltro,
        page: pagina,
        pageSize: TAMANHO,
      });
      setLinhas(r.rows);
      setTotal(r.total);
      const rs = await listChargesByProfessional({
        clinicId: clinic.id,
        moduleIds: escopo.map((m) => m.id),
        from: de || null,
        to: ate || null,
        professionalId: profFiltro === "todos" ? null : profFiltro,
      });
      setResumo(rs);
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
  }, [clinic, escopo, de, ate, situacao, termo, pagina, profFiltro]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function abrir(row: ChargeListRow) {
    try {
      const a = await getAppointment(row.appointmentId);
      if (a) setAberto(a);
      else setErro("Atendimento não encontrado ou fora do seu acesso.");
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    }
  }

  if (autorizados.length === 0) {
    return (
      <>
        <PageHeader title="Financeiro" description="Cobranças dos atendimentos por módulo." />
        <EmptyState
          title="Sem acesso à lista geral do financeiro"
          description="A sua conta pode registrar valores e recebimentos pela Agenda, mas não tem a permissão de ver a lista geral em nenhum módulo. Peça ao proprietário ou ao administrador para revisar as permissões em Configurações › Equipe e acessos."
        />
      </>
    );
  }

  const paginas = Math.max(1, Math.ceil(total / TAMANHO));

  return (
    <>
      <PageHeader
        title="Financeiro"
        description="Resumo, fluxo de caixa, contas a pagar, categorias e as cobranças dos atendimentos, sempre dentro dos módulos autorizados."
      />

      <Tabs defaultValue="resumo" className="mb-4 min-w-0">
        <div className="overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-panel">
        <TabsList className="flex h-auto min-w-max justify-start bg-transparent p-0">
          <TabsTrigger value="resumo">Resumo</TabsTrigger>
          <TabsTrigger value="fluxo">Fluxo de caixa</TabsTrigger>
          <TabsTrigger value="contas">Contas a pagar</TabsTrigger>
          <TabsTrigger value="historico">Histórico mensal</TabsTrigger>
          <TabsTrigger value="categorias">Categorias</TabsTrigger>
          <TabsTrigger value="receber">Contas a receber</TabsTrigger>
          <TabsTrigger value="convenios">Convênios</TabsTrigger>
          <TabsTrigger value="cobrancas">Cobranças de atendimentos</TabsTrigger>
        </TabsList>
        </div>

        <TabsContent value="resumo" className="mt-4">
          <ClinicFinance clinicId={clinic?.id ?? ""} modules={autorizados} aba="resumo" />
        </TabsContent>
        <TabsContent value="fluxo" className="mt-4">
          <ClinicFinance clinicId={clinic?.id ?? ""} modules={autorizados} aba="fluxo" />
        </TabsContent>
        <TabsContent value="contas" className="mt-4">
          <ClinicFinance clinicId={clinic?.id ?? ""} modules={autorizados} aba="contas" />
        </TabsContent>
        <TabsContent value="historico" className="mt-4">
          <ClinicFinance clinicId={clinic?.id ?? ""} modules={autorizados} aba="historico" />
        </TabsContent>
        <TabsContent value="categorias" className="mt-4">
          <ClinicFinance clinicId={clinic?.id ?? ""} modules={autorizados} aba="categorias" />
        </TabsContent>

        <TabsContent value="receber" className="mt-4">
          <Receivables clinicId={clinic?.id ?? ""} modules={autorizados} />
        </TabsContent>

        <TabsContent value="convenios" className="mt-4">
          <PlanInvoices clinicId={clinic?.id ?? ""} modules={autorizados} />
          <h3 className="mb-3 text-sm font-semibold">Cobranças de convênio por atendimento</h3>
          <PlanReceivables clinicId={clinic?.id ?? ""} modules={autorizados} />
        </TabsContent>

        <TabsContent value="cobrancas" className="mt-4">


      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-2 lg:grid-cols-6">
        <div className="space-y-1.5">
          <Label htmlFor="f_mod">Módulo</Label>
          <Select value={moduloFiltro} onValueChange={(v) => { setModuloFiltro(v); setPagina(1); }}>
            <SelectTrigger id="f_mod">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os autorizados</SelectItem>
              {autorizados.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_de">Vencimento de</Label>
          <Input id="f_de" type="date" value={de} onChange={(e) => { setDe(e.target.value); setPagina(1); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_ate">até</Label>
          <Input id="f_ate" type="date" value={ate} onChange={(e) => { setAte(e.target.value); setPagina(1); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_sit">Situação</Label>
          <Select value={situacao} onValueChange={(v) => { setSituacao(v); setPagina(1); }}>
            <SelectTrigger id="f_sit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="sem_cobranca">Sem cobrança</SelectItem>
              <SelectItem value="aberto">Em aberto</SelectItem>
              <SelectItem value="parcial">Parcial</SelectItem>
              <SelectItem value="pago">Pago</SelectItem>
              <SelectItem value="devolucao_pendente">Devolução pendente</SelectItem>
              <SelectItem value="cancelada_resolvida">Cobrança cancelada</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_prof">Profissional</Label>
          <Select value={profFiltro} onValueChange={(v) => { setProfFiltro(v); setPagina(1); }}>
            <SelectTrigger id="f_prof">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              {professionals.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_busca">Paciente</Label>
          <Input
            id="f_busca"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome"
          />
        </div>
      </div>

      {resumo.length > 0 ? (() => {
        const t = resumo.reduce((a, r) => ({ n: a.n + r.appointments, g: a.g + r.generatedCents, rc: a.rc + r.receivedCents, p: a.p + r.pendingCents }), { n: 0, g: 0, rc: 0, p: 0 });
        return (
          <div className="mb-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { t: "Atendimentos com cobrança", v: String(t.n) },
                { t: "Valor gerado", v: formatBRL(t.g) },
                { t: "Recebido", v: formatBRL(t.rc) },
                { t: "Pendente", v: formatBRL(t.p) },
              ].map((c) => (
                <div key={c.t} className="rounded-xl border border-border bg-card p-4 shadow-panel">
                  <p className="text-xs text-muted-foreground">{c.t}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{c.v}</p>
                </div>
              ))}
            </div>
            <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
              <table className="w-full min-w-max text-sm">
                <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Profissional</th>
                    <th className="px-3 py-2 text-right">Atendimentos</th>
                    <th className="px-3 py-2 text-right">Valor gerado</th>
                    <th className="px-3 py-2 text-right">Recebido</th>
                    <th className="px-3 py-2 text-right">Pendente</th>
                  </tr>
                </thead>
                <tbody>
                  {resumo.map((r) => (
                    <tr key={r.professionalId} className="cursor-pointer border-b border-border last:border-0 hover:bg-muted/30" onClick={() => { setProfFiltro(r.professionalId); setPagina(1); }}>
                      <td className="px-3 py-2">{r.professionalName}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.appointments}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatBRL(r.generatedCents)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-primary">{formatBRL(r.receivedCents)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-warning-foreground">{formatBRL(r.pendingCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">Considera cobranças ativas pelo vencimento no período e módulo filtrados; canceladas não entram. Clique num profissional para filtrar a lista.</p>
          </div>
        );
      })() : null}

      {erro ? (
        <div className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {erro}
        </div>
      ) : null}

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : linhas.length === 0 ? (
        <EmptyState
          title="Nenhuma cobrança encontrada"
          description="As cobranças nascem no painel do atendimento, na Agenda. Ajuste os filtros ou registre o valor de um atendimento."
        />
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-max text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Atendimento</th>
                <th className="px-3 py-2">Paciente</th>
                <th className="px-3 py-2">Profissional</th>
                <th className="px-3 py-2">Módulo</th>
                <th className="px-3 py-2">Vencimento</th>
                <th className="px-3 py-2">Valor</th>
                <th className="px-3 py-2">Recebido</th>
                <th className="px-3 py-2">Pendente</th>
                <th className="px-3 py-2">Forma de pagamento</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((r) => {
                const s = chargeSituation({
                  id: r.chargeId,
                  clinicId: clinic?.id ?? "",
                  moduleId: r.moduleId,
                  patientId: "",
                  appointmentId: r.appointmentId,
                  amountCents: r.amountCents,
                  description: null,
                  dueDate: r.dueDate,
                  status: r.status,
                  cancelReason: null,
                  cancelledAt: null,
                  receivedCents: r.receivedCents,
                  payer: "particular",
                  patientPlanId: null,
                  planId: null,
                  planName: null,
                  planOperator: null,
                  planExpectedCents: 0,
                  planBillingStatus: "nao_aplicavel",
                  payableCents: r.amountCents,

                });
                return (
                  <tr key={r.chargeId} className="border-b border-border transition-colors last:border-0 hover:bg-muted/30">
                    <td className="px-3 py-2">
                      {formatDayShort(r.startsAt)} · {timeLabel(r.startsAt)}
                    </td>
                    <td className="px-3 py-2">{r.patientName}</td>
                    <td className="px-3 py-2">{r.professionalName}</td>
                    <td className="px-3 py-2">{r.moduleName}</td>
                    <td className="px-3 py-2">{r.dueDate.split("-").reverse().join("/")}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{formatBRL(r.amountCents)}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums text-primary">{formatBRL(r.receivedCents)}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums text-warning-foreground">{formatBRL(s.pendingCents)}</td>
                    <td className="px-3 py-2">
                      <FormasPagamento formas={r.paymentMethods} />
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant="outline">{s.label}</Badge>
                    </td>
                    <td className="px-3 py-2">
                      <Button size="sm" variant="outline" onClick={() => void abrir(r)}>
                        Abrir atendimento
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > TAMANHO ? (
        <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Página {pagina} de {paginas} · {total} cobrança(s)
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={pagina <= 1}
              onClick={() => setPagina((p) => p - 1)}
            >
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pagina >= paginas}
              onClick={() => setPagina((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      ) : null}
        </TabsContent>
      </Tabs>



      {aberto ? (
        <AppointmentPanel
          appointment={aberto}
          onClose={() => setAberto(null)}
          onChanged={() => void carregar()}
          onFinanceChanged={() => void carregar()}
        />
      ) : null}
    </>
  );
}
