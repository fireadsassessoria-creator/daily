/**
 * Home — parte 2: visão gerencial do mês atual.
 * Só é montada quando há módulo autorizado com `indicadores.ver` no escopo.
 * Todos os números vêm das funções já existentes (RPC indicators_summary e
 * listAppointments), com a RLS/RPC do banco como fonte de verdade.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarRange,
  CircleSlash,
  Gauge,
  PieChart as PieIcon,
  Repeat2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { usePrototypeStore } from "@/lib/data/store";
import { canAccess } from "@/lib/data/roles";
import { formatBRL } from "@/lib/data/finance";
import {
  currentMonthRange,
  describeIndicatorsError,
  getIndicatorsSummary,
  percentLabel,
  type IndicatorsSummary,
} from "@/lib/data/indicators";
import { instantToZoned, listAppointments, STATUS_LABEL, type AppointmentStatus } from "@/lib/data/agenda";

const STATUS_COLOR: Record<string, string> = {
  agendado: "var(--status-pending)",
  confirmado: "var(--status-confirmed)",
  chegou: "var(--status-progress)",
  em_atendimento: "var(--status-progress)",
  concluido: "var(--status-completed)",
  faltou: "var(--status-cancelled)",
  cancelado: "var(--status-inactive)",
};

function monthLabel(from: string): string {
  const [ano, mes] = from.split("-").map(Number);
  const nome = new Date(Date.UTC(ano!, (mes ?? 1) - 1, 1)).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

export function HomeInsights() {
  const { clinic, module, modules, canInModule, role, permissions } = usePrototypeStore();

  const autorizados = useMemo(
    () => modules.filter((m) => m.active && canInModule("indicadores.ver", m.id)),
    [modules, canInModule],
  );
  const escopo = useMemo(
    () => (module ? autorizados.filter((m) => m.id === module.id) : autorizados),
    [autorizados, module],
  );
  const escopoIds = useMemo(() => escopo.map((m) => m.id), [escopo]);
  const chaveEscopo = escopoIds.join(",");

  const periodo = useMemo(() => currentMonthRange(), []);

  const [resumo, setResumo] = useState<IndicatorsSummary | null>(null);
  const [serie, setSerie] = useState<{ dia: string; total: number }[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const habilitado = !!clinic && escopoIds.length > 0;

  const carregar = useCallback(async () => {
    if (!clinic || escopoIds.length === 0) return;
    setCarregando(true);
    setErro(null);
    try {
      const [s, ags] = await Promise.all([
        getIndicatorsSummary({
          clinicId: clinic.id,
          moduleIds: escopoIds,
          from: periodo.from,
          to: periodo.to,
        }),
        listAppointments({
          clinicId: clinic.id,
          moduleIds: escopoIds,
          fromDay: periodo.from,
          toDay: periodo.to,
        }),
      ]);
      setResumo(s);
      const porDia = new Map<string, number>();
      for (const a of ags) {
        if (a.status === "cancelado") continue;
        const dia = instantToZoned(a.startsAt).day;
        porDia.set(dia, (porDia.get(dia) ?? 0) + 1);
      }
      setSerie(
        [...porDia.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([dia, total]) => ({ dia: String(Number(dia.slice(8, 10))), total })),
      );
    } catch (e) {
      setResumo(null);
      setSerie([]);
      setErro(describeIndicatorsError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
    // chaveEscopo mantém a dependência estável para a lista de módulos
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinic, chaveEscopo, periodo.from, periodo.to]);

  useEffect(() => {
    if (habilitado) void carregar();
  }, [habilitado, carregar]);

  if (!habilitado) return null;

  const estados = Object.entries(resumo?.porEstado ?? {})
    .map(([k, v]) => ({ k, nome: STATUS_LABEL[k as AppointmentStatus] ?? k, valor: Number(v) }))
    .filter((e) => e.valor > 0);
  const totalEstados = estados.reduce((s, e) => s + e.valor, 0);

  return (
    <section aria-label="Visão gerencial do mês" className="mt-6 min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Visão gerencial do mês</h2>
          <p className="truncate text-xs text-muted-foreground">
            {monthLabel(periodo.from)} · {module ? module.name : "todos os módulos autorizados"}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/indicadores">Ver todos os indicadores</Link>
        </Button>
      </div>

      {erro ? (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm"
        >
          <span className="min-w-0">{erro}</span>
          <Button size="sm" variant="outline" onClick={() => void carregar()}>
            Tentar novamente
          </Button>
        </div>
      ) : carregando && !resumo ? (
        <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[104px] animate-pulse rounded-xl border border-border bg-muted/50" />
          ))}
        </div>
      ) : resumo ? (
        <>
          <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              icon={CalendarRange}
              label="Atendimentos"
              value={String(resumo.total)}
              hint="Agendamentos com início no mês."
            />
            <Kpi
              icon={CircleSlash}
              label="Taxa de faltas"
              value={percentLabel(resumo.faltas, resumo.baseFaltas)}
              hint={`${resumo.faltas} falta(s) em ${resumo.baseFaltas} atendimento(s) com desfecho.`}
            />
            <Kpi
              icon={Gauge}
              label="Ocupação da agenda"
              value={percentLabel(resumo.minutosOcupados, resumo.minutosDisponiveis)}
              hint="Tempo agendado sobre a disponibilidade cadastrada."
            />
            <Kpi icon={Repeat2} label="Retornos" value={String(resumo.retornos)} hint="Agendamentos criados como retorno." />
          </div>

          <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm">
              <h3 className="text-sm font-semibold">Movimento da agenda</h3>
              <p className="text-xs text-muted-foreground">Agendamentos por dia, sem contar cancelados.</p>
              <div className="mt-3 h-56 min-w-0" aria-label="Gráfico de linha com agendamentos por dia do mês" role="img">
                {serie.length === 0 ? (
                  <Vazio texto="Nenhum agendamento no mês para os módulos que você acompanha." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={serie} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid stroke="var(--border)" strokeOpacity={0.7} vertical={false} />
                      <XAxis dataKey="dia" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={32} />
                      <Tooltip
                        formatter={(v: number) => [String(v), "Agendamentos"]}
                        labelFormatter={(l) => `Dia ${l}`}
                        contentStyle={{ borderRadius: 12, borderColor: "var(--border)", background: "var(--popover)", fontSize: 12 }}
                      />
                      <Line type="monotone" dataKey="total" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm">
              <h3 className="text-sm font-semibold">Situação dos atendimentos</h3>
              <p className="text-xs text-muted-foreground">Distribuição real dos estados no mês.</p>
              {estados.length === 0 ? (
                <div className="mt-3 h-56">
                  <Vazio texto="Ainda não há atendimentos registrados neste mês." />
                </div>
              ) : (
                <div className="mt-3 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="relative h-44 w-full min-w-0 sm:w-44" role="img" aria-label="Gráfico de rosca com a situação dos atendimentos">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={estados} dataKey="valor" nameKey="nome" innerRadius="62%" outerRadius="92%" stroke="none">
                          {estados.map((e) => (
                            <Cell key={e.k} fill={STATUS_COLOR[e.k] ?? "var(--chart-5)"} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ borderRadius: 12, borderColor: "var(--border)", background: "var(--popover)", fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-bold tabular-nums">{totalEstados}</span>
                      <span className="text-[11px] text-muted-foreground">no mês</span>
                    </div>
                  </div>
                  <ul className="min-w-0 flex-1 space-y-1.5">
                    {estados.map((e) => (
                      <li key={e.k} className="flex min-w-0 items-center gap-2 text-xs">
                        <span
                          aria-hidden
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: STATUS_COLOR[e.k] ?? "var(--chart-5)" }}
                        />
                        <span className="min-w-0 flex-1 truncate">{e.nome}</span>
                        <span className="shrink-0 font-semibold tabular-nums">{e.valor}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">Resumo financeiro do mês</h3>
                <p className="text-xs text-muted-foreground">
                  Valores dos módulos autorizados, na mesma fonte do financeiro e dos indicadores.
                </p>
              </div>
              {canAccess("financeiro", role, permissions) ? (
                <Button asChild variant="ghost" size="sm">
                  <Link to="/financeiro">Abrir financeiro</Link>
                </Button>
              ) : null}
            </div>
            <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Money
                icon={TrendingUp}
                label="Recebido no mês"
                cents={resumo.recebidoLiquido}
                tone="text-primary"
                hint="Pagamentos menos estornos."
              />
              <Money
                icon={Wallet}
                label="Resultado de caixa"
                cents={resumo.resultadoCents}
                tone={resumo.resultadoCents < 0 ? "text-destructive" : "text-foreground"}
                hint="Entradas realizadas menos saídas realizadas."
              />
              <Money
                icon={PieIcon}
                label="A receber"
                cents={resumo.aReceberCents}
                tone="text-warning-foreground"
                hint="Cobranças com vencimento no mês ainda em aberto."
              />
              <Money
                icon={CircleSlash}
                label="Vencido"
                cents={resumo.vencidoCents}
                tone={resumo.vencidoCents > 0 ? "text-destructive" : "text-foreground"}
                hint="Parte do saldo com vencimento já passado."
              />
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

function Vazio({ texto }: { texto: string }) {
  return (
    <p className="flex h-full items-center justify-center rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
      {texto}
    </p>
  );
}

function Kpi({
  icon: Icone,
  label,
  value,
  hint,
}: {
  icon: typeof Gauge;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium text-muted-foreground">{label}</span>
        <Icone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </div>
      <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Money({
  icon: Icone,
  label,
  cents,
  tone,
  hint,
}: {
  icon: typeof Gauge;
  label: string;
  cents: number;
  tone: string;
  hint: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium text-muted-foreground">{label}</span>
        <Icone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </div>
      <p className={`mt-2 truncate text-xl font-bold tabular-nums ${tone}`}>{formatBRL(cents)}</p>
      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
