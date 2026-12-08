import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/app/AppShell";
import { PageHeader, EmptyState, RequireArea } from "@/components/app/Page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Activity,
  CalendarCheck,
  Clock3,
  TrendingUp,
  TriangleAlert,
  ArrowDownRight,
  ArrowUpRight,
  Minus,
  type LucideIcon,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import { formatBRL, getPlanFinanceSummary, methodLabel, type PlanFinanceSummary } from "@/lib/data/finance";
import { STATUS_LABEL, type AppointmentStatus } from "@/lib/data/agenda";
import { dateBR, listPeriodHistory, type PeriodHistoryRow } from "@/lib/data/finance-clinic";
import {
  currentMonthRange,
  comparisonLabel,
  describeIndicatorsError,
  getIndicatorsSummary,
  listIndicatorDetails,
  listPaymentMethods,
  listProduction,
  minutesLabel,
  percentLabel,
  previousRange,
  type DetailKind,
  type DetailRow,
  type IndicatorsSummary,
  type PaymentMethodRow,
  type ProductionRow,
} from "@/lib/data/indicators";

export const Route = createFileRoute("/_authenticated/indicadores")({
  head: () => ({
    meta: [
      { title: "Indicadores — Daily" },
      {
        name: "description",
        content:
          "Atendimentos, faltas, ocupação da agenda, recebimentos, saldo a receber e resultado de caixa por módulo autorizado.",
      },
      { property: "og:title", content: "Indicadores — Daily" },
      {
        property: "og:description",
        content: "Painel gerencial calculado com os dados reais da agenda e do financeiro da clínica.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AppShell>
      <RequireArea area="indicadores">
        <IndicadoresPage />
      </RequireArea>
    </AppShell>
  ),
});

const DETALHE_TITULO: Record<DetailKind, string> = {
  atendimentos: "Atendimentos do período",
  faltas: "Faltas do período",
  ocupacao: "Agendamentos que ocupam a agenda",
  retornos: "Retornos agendados",
  recebimentos: "Recebimentos de atendimentos",
  saidas: "Saídas realizadas",
  resultado: "Movimentos realizados do período",
  a_receber: "Cobranças com saldo em aberto",
  vencido: "Cobranças vencidas",
};

function statusLabel(value: string): string {
  return STATUS_LABEL[value as AppointmentStatus] ?? value;
}

function Card({
  titulo,
  valor,
  definicao,
  onDetalhe,
  ativo,
  icon: Icon,
  tone = "neutral",
  comparacao,
}: {
  titulo: string;
  valor: string;
  definicao: string;
  onDetalhe?: () => void;
  ativo?: boolean;
  icon: LucideIcon;
  tone?: "neutral" | "success" | "warning" | "danger";
  comparacao?: ReturnType<typeof comparisonLabel>;
}) {
  const toneClass = {
    neutral: "bg-muted text-foreground",
    success: "bg-status-completed-bg text-status-completed",
    warning: "bg-status-pending-bg text-status-pending",
    danger: "bg-status-cancelled-bg text-status-cancelled",
  }[tone];
  return (
    <div
      className={`rounded-xl border bg-card p-5 shadow-panel transition-colors ${ativo ? "border-primary ring-1 ring-primary/15" : "border-border"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase text-muted-foreground">{titulo}</p>
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${toneClass}`}>
          <Icon aria-hidden className="size-4" />
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums">{valor}</p>
      {comparacao ? (
        <p className={`mt-1 flex items-center gap-1 text-xs ${comparacao.direction === "up" ? "text-primary" : comparacao.direction === "down" ? "text-destructive" : "text-muted-foreground"}`}>
          {comparacao.direction === "up" ? <ArrowUpRight className="size-3.5" aria-hidden /> : comparacao.direction === "down" ? <ArrowDownRight className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
          {comparacao.text}
        </p>
      ) : null}
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{definicao}</p>
      {onDetalhe ? (
        <Button variant="link" size="sm" className="mt-1 h-auto px-0" onClick={onDetalhe}>
          Ver detalhes
        </Button>
      ) : null}
    </div>
  );
}

function RecebidoPorForma({ formas }: { formas: PaymentMethodRow[] }) {
  const visiveis = formas.filter((f) => f.netCents !== 0);
  const total = visiveis.reduce((acc, f) => acc + f.netCents, 0);
  return (
    <section className="mt-4 min-w-0 rounded-xl border border-border bg-card p-5 shadow-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Recebido por forma de pagamento</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Recebimentos de cobranças no período, já descontados os estornos. Lançamentos manuais do
            caixa não entram.
          </p>
        </div>
        {visiveis.length > 0 ? (
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="font-semibold tabular-nums text-primary">{formatBRL(total)}</p>
          </div>
        ) : null}
      </div>
      {visiveis.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Nenhum recebimento no período para os filtros escolhidos.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {visiveis.map((f) => {
            const pct = total > 0 ? Math.max(0, (f.netCents / total) * 100) : 0;
            return (
              <li key={f.method} className="text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span>{methodLabel(f.method)}</span>
                  <span className="tabular-nums">
                    <strong className="font-semibold">{formatBRL(f.netCents)}</strong>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {pct.toFixed(1).replace(".", ",")}%
                    </span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                {f.refundedCents > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Recebido {formatBRL(f.receivedCents)} · estornado {formatBRL(f.refundedCents)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function IndicadoresPage() {
  const { clinic, module, modules, professionals, canInModule } = usePrototypeStore();

  const autorizados = useMemo(
    () => modules.filter((m) => canInModule("indicadores.ver", m.id)),
    [modules, canInModule],
  );

  const inicial = useMemo(() => currentMonthRange(), []);
  const [de, setDe] = useState(inicial.from);
  const [ate, setAte] = useState(inicial.to);
  const [moduloFiltro, setModuloFiltro] = useState<string>("todos");
  const [profissional, setProfissional] = useState<string>("todos");

  const [resumo, setResumo] = useState<IndicatorsSummary | null>(null);
  const [producao, setProducao] = useState<ProductionRow[]>([]);
  const [planosResumo, setPlanosResumo] = useState<PlanFinanceSummary | null>(null);
  const [resumoFinanceiro, setResumoFinanceiro] = useState<IndicatorsSummary | null>(null);
  const [resumoAnterior, setResumoAnterior] = useState<IndicatorsSummary | null>(null);
  const [financeiroAnterior, setFinanceiroAnterior] = useState<IndicatorsSummary | null>(null);
  const [historico, setHistorico] = useState<PeriodHistoryRow[]>([]);
  const [formasPagamento, setFormasPagamento] = useState<PaymentMethodRow[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [detalhe, setDetalhe] = useState<DetailKind | null>(null);
  const [detalheLinhas, setDetalheLinhas] = useState<DetailRow[]>([]);
  const [detalheTotal, setDetalheTotal] = useState(0);
  const [detalhePagina, setDetalhePagina] = useState(1);
  const [detalheCarregando, setDetalheCarregando] = useState(false);

  const escopo = useMemo(() => {
    const base = module ? autorizados.filter((m) => m.id === module.id) : autorizados;
    return moduloFiltro === "todos" ? base : base.filter((m) => m.id === moduloFiltro);
  }, [autorizados, module, moduloFiltro]);

  const escopoIds = useMemo(() => escopo.map((m) => m.id), [escopo]);
  const escopoFinanceiroIds = useMemo(
    () => escopo.filter((m) => canInModule("financeiro.ver", m.id)).map((m) => m.id),
    [escopo, canInModule],
  );
  const temFinanceiro = escopoFinanceiroIds.length > 0;
  const chaveEscopo = escopoIds.join(",");

  const profissionaisEscopo = useMemo(
    () => professionals.filter((p) => p.moduleIds.some((id) => escopoIds.includes(id))),
    [professionals, escopoIds],
  );

  // Se o profissional selecionado não pertence mais ao escopo (troca de clínica,
  // de módulo do cabeçalho ou do filtro), volta para "Todos".
  useEffect(() => {
    if (profissional !== "todos" && !profissionaisEscopo.some((p) => p.id === profissional)) {
      setProfissional("todos");
    }
  }, [profissionaisEscopo, profissional]);

  const periodoInvalido = !de || !ate || ate < de;


  const filtro = useMemo(
    () => ({
      clinicId: clinic?.id ?? "",
      moduleIds: escopoIds,
      from: de,
      to: ate,
      professionalId: profissional === "todos" ? null : profissional,
    }),
    [clinic, escopoIds, de, ate, profissional],
  );

  const carregar = useCallback(async () => {
    if (!clinic || escopoIds.length === 0 || periodoInvalido) {
      setResumo(null);
      setProducao([]);
      setHistorico([]);
      setFormasPagamento([]);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const anterior = previousRange(de, ate);
      const filtroAnterior = { ...filtro, ...anterior };
      const filtroFinanceiro = { ...filtro, moduleIds: escopoFinanceiroIds };
      const [r, p, rAnterior, rFinanceiro, fAnterior, h, c, formas] = await Promise.all([
        getIndicatorsSummary(filtro),
        temFinanceiro ? listProduction(filtro) : Promise.resolve([]),
        getIndicatorsSummary(filtroAnterior),
        temFinanceiro ? getIndicatorsSummary(filtroFinanceiro) : Promise.resolve(null),
        temFinanceiro ? getIndicatorsSummary({ ...filtroFinanceiro, ...anterior }) : Promise.resolve(null),
        temFinanceiro && profissional === "todos"
          ? listPeriodHistory({ clinicId: filtro.clinicId, moduleIds: escopoFinanceiroIds, months: 12 })
          : Promise.resolve([]),
        temFinanceiro
          ? getPlanFinanceSummary({ clinicId: filtro.clinicId, moduleIds: escopoFinanceiroIds, from: filtro.from, to: filtro.to })
          : Promise.resolve(null),
        temFinanceiro ? listPaymentMethods(filtroFinanceiro) : Promise.resolve([]),
      ]);
      setResumo(r);
      setProducao(p);
      setResumoAnterior(rAnterior);
      setResumoFinanceiro(rFinanceiro);
      setFinanceiroAnterior(fAnterior);
      setHistorico(h);
      setPlanosResumo(c);
      setFormasPagamento(formas);
    } catch (e) {
      setErro(describeIndicatorsError(e instanceof Error ? e.message : String(e)));
      setResumo(null);
      setProducao([]);
      setPlanosResumo(null);
      setResumoFinanceiro(null);
      setResumoAnterior(null);
      setFinanceiroAnterior(null);
      setHistorico([]);
      setFormasPagamento([]);
    } finally {
      setCarregando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinic?.id, chaveEscopo, de, ate, profissional, periodoInvalido, temFinanceiro, escopoFinanceiroIds]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const carregarDetalhe = useCallback(async () => {
    if (!detalhe || !clinic || escopoIds.length === 0 || periodoInvalido) return;
    setDetalheCarregando(true);
    try {
      const r = await listIndicatorDetails({ ...filtro, kind: detalhe, page: detalhePagina });
      setDetalheLinhas(r.rows);
      setDetalheTotal(r.total);
    } catch (e) {
      setErro(describeIndicatorsError(e instanceof Error ? e.message : String(e)));
      setDetalheLinhas([]);
      setDetalheTotal(0);
    } finally {
      setDetalheCarregando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detalhe, detalhePagina, clinic?.id, chaveEscopo, de, ate, profissional, periodoInvalido]);

  useEffect(() => {
    void carregarDetalhe();
  }, [carregarDetalhe]);

  useEffect(() => {
    if (!temFinanceiro && detalhe && ["recebimentos", "saidas", "resultado", "a_receber", "vencido"].includes(detalhe)) {
      setDetalhe(null);
      setDetalheLinhas([]);
    }
  }, [temFinanceiro, detalhe]);

  const abrirDetalhe = (kind: DetailKind) => {
    setDetalhe(kind);
    setDetalhePagina(1);
  };

  const ocupacao =
    resumo && resumo.minutosDisponiveis > 0
      ? percentLabel(resumo.minutosOcupados, resumo.minutosDisponiveis)
      : "—";

  const paginas = Math.max(1, Math.ceil(detalheTotal / 20));
  const detalheFinanceiro = detalhe === "recebimentos" || detalhe === "saidas" || detalhe === "resultado";
  const detalheSaldo = detalhe === "a_receber" || detalhe === "vencido";

  const historicoAgrupado = useMemo(() => {
    const mapa = new Map<string, { competencia: string; entradas: number; saidas: number; resultado: number; fechados: number; total: number }>();
    for (const linha of historico) {
      const competencia = linha.competence.slice(0, 7);
      const item = mapa.get(competencia) ?? { competencia, entradas: 0, saidas: 0, resultado: 0, fechados: 0, total: 0 };
      item.entradas += linha.entradasCents;
      item.saidas += linha.saidasCents;
      item.resultado += linha.resultadoCents;
      item.total += 1;
      if (linha.status === "fechado") item.fechados += 1;
      mapa.set(competencia, item);
    }
    return [...mapa.values()].sort((a, b) => a.competencia.localeCompare(b.competencia)).map((item) => ({
      ...item,
      mes: `${item.competencia.slice(5)}/${item.competencia.slice(2, 4)}`,
      situacao: item.fechados === item.total ? "Definitivo" : "Parcial",
      Entradas: item.entradas / 100,
      Saídas: item.saidas / 100,
      Resultado: item.resultado / 100,
    }));
  }, [historico]);

  const estadosGrafico = useMemo(
    () => resumo ? Object.entries(resumo.porEstado).filter(([, valor]) => valor > 0).sort((a, b) => b[1] - a[1]).map(([estado, valor]) => ({ estado, nome: statusLabel(estado), valor })) : [],
    [resumo],
  );
  const coresEstado: Record<string, string> = {
    agendado: "var(--status-pending)", confirmado: "var(--status-confirmed)", chegou: "var(--chart-2)",
    em_atendimento: "var(--status-progress)", concluido: "var(--status-completed)", faltou: "var(--status-cancelled)",
    cancelado: "var(--status-inactive)",
  };
  const producaoGrafico = useMemo(() => producao.map((item) => ({
    nome: item.professionalName,
    Concluídos: item.concluidos,
    Cobrado: item.cobradoCents / 100,
    Recebido: item.recebidoCents / 100,
  })), [producao]);

  if (autorizados.length === 0) {
    return (
      <>
        <PageHeader title="Indicadores" description="Leitura gerencial dos módulos autorizados." />
        <EmptyState
          title="Sem indicadores liberados"
          description="A sua conta ainda não tem a permissão de ver indicadores em nenhum módulo desta clínica. Peça ao proprietário ou a quem gerencia a equipe para liberar em Configurações › Equipe e acessos."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Indicadores"
        description="Atendimentos, faltas, ocupação e dinheiro do período, calculados apenas com os dados reais dos módulos autorizados."
      />

      <div className="mb-5 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label htmlFor="ind-de">Data inicial</Label>
          <Input id="ind-de" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="ind-ate">Data final</Label>
          <Input id="ind-ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="ind-mod">Módulo</Label>
          <Select value={moduloFiltro} onValueChange={setModuloFiltro} disabled={!!module}>
            <SelectTrigger id="ind-mod">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os módulos autorizados</SelectItem>
              {autorizados.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="ind-pro">Profissional</Label>
          <Select value={profissional} onValueChange={setProfissional}>
            <SelectTrigger id="ind-pro">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              {profissionaisEscopo.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {periodoInvalido ? (
          <p className="text-sm text-destructive sm:col-span-2 lg:col-span-4">
            A data final não pode ser anterior à data inicial.
          </p>
        ) : null}
      </div>

      {erro ? (
        <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {erro}
        </div>
      ) : null}

      {carregando && !resumo ? (
        <div className="p-6 text-sm text-muted-foreground">Carregando indicadores…</div>
      ) : null}

      {resumo ? (
        <>
           <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card
              titulo="Atendimentos"
              icon={CalendarCheck}
              valor={String(resumo.total)}
              definicao="Agendamentos com início no período, em qualquer situação."
              onDetalhe={() => abrirDetalhe("atendimentos")}
              ativo={detalhe === "atendimentos"}
               comparacao={comparisonLabel(resumo.total, resumoAnterior?.total ?? null)}
            />
            <Card
               titulo="Ocupação"
              icon={Clock3}
              valor={ocupacao}
              definicao={
                resumo.minutosDisponiveis > 0
                  ? `Minutos agendados não cancelados (${minutesLabel(resumo.minutosOcupados)}) ÷ minutos disponíveis cadastrados menos bloqueios (${minutesLabel(resumo.minutosDisponiveis)}).`
                  : "Sem disponibilidade cadastrada para os profissionais deste escopo no período."
              }
              onDetalhe={() => abrirDetalhe("ocupacao")}
              ativo={detalhe === "ocupacao"}
            />
            <Card
               titulo="Faltas"
              icon={TriangleAlert}
              tone="danger"
               valor={`${resumo.faltas} · ${percentLabel(resumo.faltas, resumo.baseFaltas)}`}
               definicao="Faltas sobre atendimentos que faltaram ou tiveram presença registrada."
               onDetalhe={() => abrirDetalhe("faltas")}
               ativo={detalhe === "faltas"}
            />
             {temFinanceiro && resumoFinanceiro ? <Card
                titulo="Resultado do mês"
                icon={TrendingUp}
                tone={resumoFinanceiro.resultadoCents >= 0 ? "success" : "danger"}
                valor={formatBRL(resumoFinanceiro.resultadoCents)}
                definicao="Entradas realizadas menos saídas realizadas no período."
                onDetalhe={() => abrirDetalhe("resultado")}
                ativo={detalhe === "resultado"}
                comparacao={comparisonLabel(resumoFinanceiro.resultadoCents, financeiroAnterior?.resultadoCents ?? null)}
              /> : null}
          </div>

           <div className={`mt-4 grid min-w-0 grid-cols-1 gap-3 ${temFinanceiro ? "lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]" : ""}`}>
             {temFinanceiro ? <section className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-panel">
               <div className="flex flex-wrap items-start justify-between gap-3">
                 <div><h2 className="text-sm font-semibold">Evolução financeira</h2><p className="mt-1 text-xs text-muted-foreground">Valores realizados nos últimos 12 meses.</p></div>
                 {resumoFinanceiro ? <div className="text-right"><p className="text-xs text-muted-foreground">Entradas no período</p><p className="font-semibold tabular-nums text-primary">{formatBRL(resumoFinanceiro.entradasRealizadas)}</p><p className="text-xs text-muted-foreground">{comparisonLabel(resumoFinanceiro.entradasRealizadas, financeiroAnterior?.entradasRealizadas ?? null).text}</p></div> : null}
               </div>
               {profissional !== "todos" ? <p className="mt-8 text-sm text-muted-foreground">O histórico mensal não possui divisão por profissional. Selecione “Todos” para visualizá-lo.</p> : historicoAgrupado.length < 2 ? <p className="mt-8 text-sm text-muted-foreground">Ainda não há histórico mensal suficiente para mostrar uma evolução.</p> : <div className="mt-4 h-72 min-w-0">
                 <ResponsiveContainer width="100%" height="100%"><AreaChart data={historicoAgrupado} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                   <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                   <XAxis dataKey="mes" tickLine={false} axisLine={false} fontSize={11} />
                   <YAxis tickLine={false} axisLine={false} width={62} fontSize={11} tickFormatter={(v) => `R$${Math.round(Number(v) / 1000)}k`} />
                   <ChartTooltip formatter={(v: number | string, nome) => [formatBRL(Math.round(Number(v) * 100)), String(nome)]} labelFormatter={(_, payload) => payload[0]?.payload ? `${payload[0].payload.mes} · ${payload[0].payload.situacao}` : ""} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "0.75rem", fontSize: "0.8rem" }} />
                   <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
                   <Area type="monotone" dataKey="Entradas" stroke="var(--chart-4)" fill="var(--chart-4)" fillOpacity={0.12} strokeWidth={2} />
                   <Area type="monotone" dataKey="Saídas" stroke="var(--chart-3)" fill="var(--chart-3)" fillOpacity={0.1} strokeWidth={2} />
                   <Area type="monotone" dataKey="Resultado" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.08} strokeWidth={2} />
                 </AreaChart></ResponsiveContainer>
               </div>}
             </section> : null}
            <section className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-panel">
               <div className="flex items-center gap-2"><Activity aria-hidden className="size-4 text-muted-foreground" /><h2 className="text-sm font-semibold">Situação dos atendimentos</h2></div>
              {resumo.total === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Nenhum agendamento no período.</p>
              ) : (
                 <><div className="relative mx-auto h-52 max-w-xs"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={estadosGrafico} dataKey="valor" nameKey="nome" innerRadius={58} outerRadius={82} paddingAngle={2}>{estadosGrafico.map((item) => <Cell key={item.estado} fill={coresEstado[item.estado] ?? "var(--status-inactive)"} />)}</Pie><ChartTooltip formatter={(v: number | string, nome) => [`${v} · ${percentLabel(Number(v), resumo.total)}`, String(nome)]} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "0.75rem", fontSize: "0.8rem" }} /></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="text-2xl tabular-nums">{resumo.total}</strong><span className="text-xs text-muted-foreground">total</span></div></div><ul className="grid gap-1.5 text-xs sm:grid-cols-2 lg:grid-cols-1">{estadosGrafico.map((item) => <li key={item.estado} className="flex items-center justify-between gap-3"><span className="flex min-w-0 items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ background: coresEstado[item.estado] ?? "var(--status-inactive)" }} /><span className="truncate">{item.nome}</span></span><span className="tabular-nums text-muted-foreground">{item.valor} · {percentLabel(item.valor, resumo.total)}</span></li>)}</ul></>
              )}
            </section>
          </div>

           <section className="mt-4 min-w-0 rounded-xl border border-border bg-card p-5 shadow-panel"><h2 className="text-sm font-semibold">Produção por profissional</h2>{!temFinanceiro ? <p className="mt-2 text-sm text-muted-foreground">A produção financeira está disponível apenas para quem pode ver o financeiro.</p> : producaoGrafico.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhum atendimento no período para os filtros escolhidos.</p> : <div className="mt-4 max-w-full overflow-x-auto"><div className="min-w-[620px]" style={{ height: Math.max(240, producaoGrafico.length * 72) }}><ResponsiveContainer width="100%" height="100%"><BarChart data={producaoGrafico} layout="vertical" margin={{ left: 16, right: 24 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} /><XAxis type="number" tickLine={false} axisLine={false} fontSize={11} /><YAxis type="category" dataKey="nome" width={140} tickLine={false} axisLine={false} fontSize={11} /><ChartTooltip formatter={(v: number | string, nome) => [nome === "Concluídos" ? String(v) : formatBRL(Math.round(Number(v) * 100)), String(nome)]} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "0.75rem", fontSize: "0.8rem" }} /><Legend wrapperStyle={{ fontSize: "0.75rem" }} /><Bar dataKey="Concluídos" fill="var(--chart-1)" radius={[0,4,4,0]} /><Bar dataKey="Cobrado" fill="var(--chart-2)" radius={[0,4,4,0]} /><Bar dataKey="Recebido" fill="var(--chart-4)" radius={[0,4,4,0]} /></BarChart></ResponsiveContainer></div></div>}</section>

           {temFinanceiro ? <RecebidoPorForma formas={formasPagamento} /> : null}
           <section className="mt-4 rounded-xl border border-border bg-card p-4 shadow-panel"><h2 className="text-sm font-semibold">Acompanhamento operacional</h2><div className={`mt-3 grid gap-3 sm:grid-cols-2 ${temFinanceiro ? "lg:grid-cols-4" : "lg:grid-cols-2"}`}><Button variant="outline" className="h-auto justify-start rounded-lg p-3 text-left" onClick={() => abrirDetalhe("retornos")}><span><span className="text-xs text-muted-foreground">Retornos</span><strong className="mt-1 block text-lg tabular-nums">{resumo.retornos}</strong></span></Button><div className="rounded-lg border border-border p-3"><span className="text-xs text-muted-foreground">Remarcações</span><strong className="mt-1 block text-lg tabular-nums">{resumo.remarcacoes}</strong></div>{temFinanceiro && resumoFinanceiro ? <><Button variant="outline" className="h-auto justify-start rounded-lg p-3 text-left" onClick={() => abrirDetalhe("a_receber")}><span><span className="text-xs text-muted-foreground">A receber</span><strong className="mt-1 block text-lg tabular-nums text-status-pending">{formatBRL(resumoFinanceiro.aReceberCents)}</strong></span></Button><Button variant="outline" className="h-auto justify-start rounded-lg p-3 text-left" onClick={() => abrirDetalhe("vencido")}><span><span className="text-xs text-muted-foreground">Vencido</span><strong className="mt-1 block text-lg tabular-nums text-destructive">{formatBRL(resumoFinanceiro.vencidoCents)}</strong></span></Button></> : null}</div></section>

           {temFinanceiro && planosResumo ? (
            <section className="mt-4 min-w-0 rounded-xl border border-border bg-card p-5 shadow-panel">
              <h2 className="text-sm font-semibold">Convênios e planos no período</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border p-3">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Aguardando solicitação</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{formatBRL(planosResumo.convenioAguardando)}</p>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Solicitado a receber</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{formatBRL(planosResumo.convenioSolicitado)}</p>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Recebido de convênios</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-primary">{formatBRL(planosResumo.convenioRecebido)}</p>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Composição dos recebimentos</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    <span className="text-primary">{formatBRL(planosResumo.particularRecebido)}</span>
                    <span className="text-sm font-normal text-muted-foreground"> particular · </span>
                    <span className="text-primary">{formatBRL(planosResumo.convenioRecebido)}</span>
                    <span className="text-sm font-normal text-muted-foreground"> convênio</span>
                  </p>
                </div>
              </div>
              {planosResumo.porOperadora.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Nenhuma cobrança de convênio no período. Particular recebido: {formatBRL(planosResumo.particularRecebido)}
                  {" "}· particular em aberto: {formatBRL(planosResumo.particularAberto)}.
                </p>
              ) : (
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
                      {planosResumo.porOperadora.map((o) => (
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
              )}
            </section>
          ) : null}

          {detalhe ? (
            <section className="mt-4 rounded-xl border border-border bg-card p-5 shadow-panel">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">{DETALHE_TITULO[detalhe]}</h2>
                <Button variant="ghost" size="sm" onClick={() => setDetalhe(null)}>
                  Fechar
                </Button>
              </div>
              {detalheCarregando ? (
                <p className="mt-3 text-sm text-muted-foreground">Carregando detalhamento…</p>
              ) : detalheLinhas.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Nenhum registro para estes filtros.</p>
              ) : (
                <div className="mt-3 max-w-full overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40">
                      <tr className="text-left text-xs uppercase text-muted-foreground">
                        <th className="pb-2 font-medium">{detalheFinanceiro ? "Data" : detalheSaldo ? "Vencimento" : "Data e hora"}</th>
                        <th className="pb-2 font-medium">{detalheFinanceiro ? "Descrição" : "Paciente"}</th>
                        <th className="pb-2 font-medium">{detalheFinanceiro ? "Origem" : detalheSaldo ? "Atendimento" : "Profissional"}</th>
                        <th className="pb-2 font-medium">Módulo</th>
                        <th className="pb-2 text-right font-medium">
                          {detalheFinanceiro ? "Valor" : detalheSaldo ? "Total / saldo" : "Situação"}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {detalheLinhas.map((r, i) => (
                        <tr key={`${r.occurred}-${i}`} className="border-t border-border transition-colors hover:bg-muted/30">
                          <td className="py-2 whitespace-nowrap">
                            {r.occurred.includes("T")
                              ? `${dateBR(r.occurred.slice(0, 10))} ${r.occurred.slice(11)}`
                              : dateBR(r.occurred)}
                          </td>
                          <td className="py-2">{r.titulo}</td>
                          <td className="py-2">
                            {r.subtitulo && r.subtitulo.includes("T")
                              ? `${dateBR(r.subtitulo.slice(0, 10))} ${r.subtitulo.slice(11)}`
                              : (r.subtitulo ?? "—")}
                          </td>
                          <td className="py-2">{r.modulo}</td>
                          <td className="py-2 text-right tabular-nums">
                            {detalheFinanceiro ? (
                              <span>
                                <Badge variant={r.situacao === "saida" ? "destructive" : "secondary"} className="mr-2">
                                  {r.situacao === "saida" ? "Saída" : "Entrada"}
                                </Badge>
                                {formatBRL(r.amountCents ?? 0)}
                              </span>
                            ) : detalheSaldo ? (
                              `${formatBRL(r.totalCents ?? 0)} / ${formatBRL(r.amountCents ?? 0)}`
                            ) : (
                              <Badge variant="outline">{statusLabel(r.situacao ?? "")}</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {detalheTotal > 20 ? (
                <div className="mt-3 flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    Página {detalhePagina} de {paginas} · {detalheTotal} registros
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={detalhePagina <= 1}
                      onClick={() => setDetalhePagina((p) => Math.max(1, p - 1))}
                    >
                      Anterior
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={detalhePagina >= paginas}
                      onClick={() => setDetalhePagina((p) => Math.min(paginas, p + 1))}
                    >
                      Próxima
                    </Button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      ) : !carregando && !erro ? (
        <EmptyState
          title="Sem dados para o período"
          description="Ajuste o período, o módulo ou o profissional. Os números aparecem assim que houver agendamentos ou movimentos financeiros reais no intervalo escolhido."
        />
      ) : null}
    </>
  );
}
