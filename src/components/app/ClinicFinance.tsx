/**
 * Etapa 5A — financeiro da clínica dentro da página Financeiro.
 * Resumo, fluxo de caixa, contas a pagar, categorias e lançamentos manuais.
 * Nenhuma regra vive aqui: cada ação chama o servidor e mostra a resposta.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, CircleAlert, CopyPlus, Lock, LockOpen, Scale, WalletCards, type LucideIcon } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/app/Page";
import { usePrototypeStore } from "@/lib/data/store";
import type { ClinicModule } from "@/lib/data/types";
import { formatBRL, moneyInput, parseMoney } from "@/lib/data/finance";
import {
  COST_LABEL,
  ENTRY_STATUS_LABEL,
  KIND_LABEL,
  ORIGIN_LABEL,
  PAYABLE_STATUS_LABEL,
  cancelFinanceEntry,
  cancelPayable,
  replicatePayable,
  replicatePayables,
  dateBR,
  describeClinicFinanceError,
  getFinanceSummary,
  listFinanceCategories,
  listFinanceFlow,
  listPayables,
  payPayable,
  saveFinanceCategory,
  savePayableSplit,
  splitAmount,
  saveFinanceEntry,
  savePayable,
  type CostType,
  type FinanceCategory,
  type FinanceKind,
  type FinanceSummary,
  type FlowRow,
  type Payable,
  closeFinancePeriod,
  getFinancePeriod,
  listPeriodHistory,
  reopenFinancePeriod,
  setPeriodOpening,
  type FinancePeriod,
  type PeriodHistoryRow,
} from "@/lib/data/finance-clinic";

const PAGINA = 20;

function hoje(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function mesAtual(): string {
  return hoje().slice(0, 7);
}

function periodoDoMes(mes: string): { from: string; to: string } {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y ?? 2000, m ?? 1, 0)).getUTCDate();
  return { from: `${mes}-01`, to: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

function mesLabel(mes: string): string {
  const [y, m] = mes.split("-");
  return `${MESES[Number(m) - 1] ?? ""} de ${y}`;
}

function deslocaMes(mes: string, delta: number): string {
  const [y, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function msg(e: unknown): string {
  return describeClinicFinanceError(e instanceof Error ? e.message : String(e));
}

function Erro({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return (
    <div role="alert" className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
      {texto}
    </div>
  );
}

export interface ClinicFinanceProps {
  clinicId: string;
  /** módulos em que a conta tem financeiro.ver */
  modules: ClinicModule[];
  aba: "resumo" | "fluxo" | "contas" | "categorias" | "historico";
}

export function ClinicFinance({ clinicId, modules, aba }: ClinicFinanceProps) {
  const [moduloFiltro, setModuloFiltro] = useState<string>("todos");
  const [mes, setMes] = useState<string>(mesAtual);
  const { from, to } = useMemo(() => periodoDoMes(mes), [mes]);

  const escopo = useMemo(
    () => (moduloFiltro === "todos" ? modules : modules.filter((m) => m.id === moduloFiltro)),
    [modules, moduloFiltro],
  );
  const moduleIds = useMemo(() => escopo.map((m) => m.id), [escopo]);

  const seletorModulo = (
    <div className="space-y-1.5">
      <Label htmlFor="fin_mod">Módulo</Label>
      <Select value={moduloFiltro} onValueChange={setModuloFiltro}>
        <SelectTrigger id="fin_mod">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos os módulos autorizados</SelectItem>
          {modules.map((m) => (
            <SelectItem key={m.id} value={m.id}>
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  if (aba === "categorias")
    return <Categorias clinicId={clinicId} modules={modules} seletor={seletorModulo} moduleIds={moduleIds} />;

  if (aba === "historico")
    return <Historico clinicId={clinicId} modules={escopo} seletor={seletorModulo} moduleIds={moduleIds} />;

  const barraMes = (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 shadow-panel">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Mês anterior" onClick={() => setMes(deslocaMes(mes, -1))}>
          <ChevronLeft aria-hidden className="size-4" />
        </Button>
        <span className="min-w-[10rem] text-center text-sm font-semibold">{mesLabel(mes)}</span>
        <Button variant="outline" size="icon" aria-label="Próximo mês" onClick={() => setMes(deslocaMes(mes, 1))}>
          <ChevronRight aria-hidden className="size-4" />
        </Button>
      </div>
      <Button variant="ghost" size="sm" onClick={() => setMes(mesAtual())} disabled={mes === mesAtual()}>
        Mês atual
      </Button>
    </div>
  );

  const periodo = { from, to };

  if (aba === "contas")
    return (
      <>
        {barraMes}
        <Contas clinicId={clinicId} modules={escopo} seletor={seletorModulo} moduleIds={moduleIds} periodo={periodo} mes={mes} />
      </>
    );
  if (aba === "fluxo")
    return (
      <>
        {barraMes}
        <Fluxo clinicId={clinicId} modules={escopo} seletor={seletorModulo} moduleIds={moduleIds} periodo={periodo} />
      </>
    );
  return (
    <>
      {barraMes}
      <Resumo
        clinicId={clinicId}
        seletor={seletorModulo}
        moduleIds={moduleIds}
        periodo={periodo}
        modules={escopo}
        mes={mes}
      />
    </>
  );
}

interface Periodo {
  from: string;
  to: string;
}

/* ------------------------------------------------------------------ resumo -- */

function Resumo({
  clinicId,
  moduleIds,
  seletor,
  periodo,
  modules,
  mes,
}: {
  clinicId: string;
  moduleIds: string[];
  seletor: React.ReactNode;
  periodo: Periodo;
  modules: ClinicModule[];
  mes: string;
}) {
  const de = periodo.from;
  const ate = periodo.to;
  const [recarga, setRecarga] = useState(0);
  const [dados, setDados] = useState<FinanceSummary | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro(null);
    getFinanceSummary({ clinicId, moduleIds, from: de, to: ate })
      .then((r) => vivo && setDados(r))
      .catch((e) => vivo && setErro(msg(e)))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [clinicId, moduleIds, de, ate, recarga]);

  const cards: { titulo: string; valor: string; nota?: string; icon: LucideIcon; tone: string }[] = dados
    ? [
        { titulo: "Entradas realizadas", valor: formatBRL(dados.entradasRealizadas), icon: ArrowUpFromLine, tone: "bg-status-completed-bg text-status-completed" },
        { titulo: "Saídas realizadas", valor: formatBRL(dados.saidasRealizadas), icon: ArrowDownToLine, tone: "bg-destructive/10 text-destructive" },
        { titulo: "Saldo realizado", valor: formatBRL(dados.saldoRealizado), icon: Scale, tone: dados.saldoRealizado >= 0 ? "bg-status-completed-bg text-status-completed" : "bg-status-cancelled-bg text-status-cancelled" },
        {
          titulo: "Valores previstos",
          valor: formatBRL(dados.entradasPrevistas - dados.saidasPrevistas),
          nota: `Entradas ${formatBRL(dados.entradasPrevistas)} · Saídas ${formatBRL(dados.saidasPrevistas)}`,
          icon: WalletCards,
          tone: "bg-warning/25 text-warning-foreground",
        },
        {
          titulo: "Saídas fixas × variáveis",
          valor: formatBRL(dados.saidasFixas + dados.saidasVariaveis),
          nota: `Fixas ${formatBRL(dados.saidasFixas)} · Variáveis ${formatBRL(dados.saidasVariaveis)}`,
          icon: ArrowDownToLine,
          tone: "bg-status-progress-bg text-status-progress",
        },
        {
          titulo: "Contas vencidas",
          valor: formatBRL(dados.contasVencidasCents),
          nota: `${dados.contasVencidasCount} conta(s) pendente(s) com vencimento passado`,
          icon: CircleAlert,
          tone: "bg-destructive/10 text-destructive",
        },
      ]
    : [];

  return (
    <>
      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-3">
        {seletor}
      </div>
      <PeriodoPainel
        clinicId={clinicId}
        modules={modules}
        mes={mes}
        onMudou={() => setRecarga((n) => n + 1)}
      />
      <Erro texto={erro} />
      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {cards.map((c) => {
            const Icon = c.icon;
            return (
            <div key={c.titulo} className="rounded-xl border border-border bg-card p-4 shadow-panel">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">{c.titulo}</p>
                <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${c.tone}`}><Icon aria-hidden className="size-4" /></span>
              </div>
              <p className="mt-3 text-xl font-semibold tabular-nums">{c.valor}</p>
              {c.nota ? <p className="mt-1 text-xs text-muted-foreground">{c.nota}</p> : null}
            </div>
          )})}
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Os recebimentos e estornos dos atendimentos entram aqui pela data real do recebimento, sem cópia de valores.
      </p>
    </>
  );
}

/* ------------------------------------------------------------------- fluxo -- */

function Fluxo({
  clinicId,
  modules,
  moduleIds,
  seletor,
  periodo,
}: {
  clinicId: string;
  modules: ClinicModule[];
  moduleIds: string[];
  seletor: React.ReactNode;
  periodo: Periodo;
}) {
  const { canInModule } = usePrototypeStore();
  const podeLancar = modules.some((m) => canInModule("financeiro.lancamentos_gerenciar", m.id));

  const de = periodo.from;
  const ate = periodo.to;
  const [tipo, setTipo] = useState("todos");
  const [custo, setCusto] = useState("todos");
  const [situacao, setSituacao] = useState("todas");
  const [origem, setOrigem] = useState("todas");
  const [pagina, setPagina] = useState(1);
  const [linhas, setLinhas] = useState<FlowRow[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [cancelar, setCancelar] = useState<FlowRow | null>(null);
  const [editar, setEditar] = useState<FlowRow | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const r = await listFinanceFlow({
        clinicId,
        moduleIds,
        from: de,
        to: ate,
        tipo,
        situacao,
        origem,
        custo,
        page: pagina,
        pageSize: PAGINA,
      });
      setLinhas(r.rows);
      setTotal(r.total);
    } catch (e) {
      setErro(msg(e));
    } finally {
      setCarregando(false);
    }
  }, [clinicId, moduleIds, de, ate, tipo, situacao, origem, custo, pagina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const paginas = Math.max(1, Math.ceil(total / PAGINA));

  return (
    <>
      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-2 lg:grid-cols-6">
        {seletor}
        <div className="space-y-1.5">
          <Label htmlFor="f_custo">Tipo de custo</Label>
          <Select value={custo} onValueChange={(v) => { setCusto(v); setPagina(1); }}>
            <SelectTrigger id="f_custo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="fixo">Fixo</SelectItem>
              <SelectItem value="variavel">Variável</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_tipo">Tipo</Label>
          <Select value={tipo} onValueChange={(v) => { setTipo(v); setPagina(1); }}>
            <SelectTrigger id="f_tipo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="entrada">Entradas</SelectItem>
              <SelectItem value="saida">Saídas</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_sit">Situação</Label>
          <Select value={situacao} onValueChange={(v) => { setSituacao(v); setPagina(1); }}>
            <SelectTrigger id="f_sit"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="realizado">Realizado</SelectItem>
              <SelectItem value="previsto">Previsto</SelectItem>
              <SelectItem value="cancelado">Cancelado</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="f_ori">Origem</Label>
          <Select value={origem} onValueChange={(v) => { setOrigem(v); setPagina(1); }}>
            <SelectTrigger id="f_ori"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="atendimento">Atendimento</SelectItem>
              <SelectItem value="manual">Manual</SelectItem>
              <SelectItem value="conta">Conta a pagar</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {podeLancar ? (
        <div className="mb-3">
          <Button size="sm" onClick={() => setForm(true)}>
            Novo lançamento manual
          </Button>
        </div>
      ) : null}

      <Erro texto={erro} />

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : linhas.length === 0 ? (
        <EmptyState
          title="Nenhuma movimentação no período"
          description="Ajuste o período e os filtros, ou registre um lançamento manual. Recebimentos de atendimentos aparecem aqui automaticamente."
        />
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-max text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Data</th>
                <th className="px-3 py-2">Descrição</th>
                <th className="px-3 py-2">Categoria</th>
                <th className="px-3 py-2">Módulo</th>
                <th className="px-3 py-2">Origem</th>
                <th className="px-3 py-2">Custo</th>
                <th className="px-3 py-2">Tipo</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2 text-right">Valor</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((r) => (
                <tr key={`${r.origin}-${r.id}`} className="border-b border-border transition-colors last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">{dateBR(r.occurredOn)}</td>
                  <td className="px-3 py-2">{r.description}</td>
                  <td className="px-3 py-2">{r.categoryName}</td>
                  <td className="px-3 py-2">{r.moduleName}</td>
                  <td className="px-3 py-2">
                    <Badge variant="outline">{ORIGIN_LABEL[r.origin]}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    {r.costType ? <Badge variant="secondary">{COST_LABEL[r.costType]}</Badge> : "—"}
                  </td>
                  <td className="px-3 py-2">{KIND_LABEL[r.kind]}</td>
                  <td className="px-3 py-2">{ENTRY_STATUS_LABEL[r.status]}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.kind === "saida" ? "−" : ""}
                    {formatBRL(r.amountCents)}
                  </td>
                  <td className="px-3 py-2">
                    {r.origin === "manual" &&
                    r.status !== "cancelado" &&
                    canInModule("financeiro.lancamentos_gerenciar", r.moduleId) ? (
                      <div className="flex justify-end gap-2">
                        {r.status === "previsto" ? (
                          <Button size="sm" variant="outline" onClick={() => setEditar(r)}>
                            Editar
                          </Button>
                        ) : null}
                        <Button size="sm" variant="outline" onClick={() => setCancelar(r)}>
                          Cancelar
                        </Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > PAGINA ? (
        <Paginacao pagina={pagina} paginas={paginas} total={total} rotulo="movimentação(ões)" onMuda={setPagina} />
      ) : null}

      {form || editar ? (
        <LancamentoDialog
          clinicId={clinicId}
          modules={modules}
          entrada={editar}
          onClose={() => {
            setForm(false);
            setEditar(null);
          }}
          onSaved={() => {
            setForm(false);
            setEditar(null);
            void carregar();
          }}
        />
      ) : null}

      {cancelar ? (
        <ConfirmDialog
          titulo="Cancelar lançamento"
          descricao={`O lançamento "${cancelar.description}" de ${formatBRL(cancelar.amountCents)} deixa de contar nos totais, mas permanece no histórico. Informe o motivo.`}
          rotuloMotivo="Motivo"
          confirmar="Cancelar lançamento"
          onClose={() => setCancelar(null)}
          onConfirm={async (motivo) => {
            await cancelFinanceEntry(cancelar.id, motivo);
            setCancelar(null);
            void carregar();
          }}
        />
      ) : null}
    </>
  );
}

/* ----------------------------------------------------------------- contas -- */

function Contas({
  clinicId,
  modules,
  moduleIds,
  seletor,
  periodo,
  mes,
}: {
  clinicId: string;
  modules: ClinicModule[];
  moduleIds: string[];
  seletor: React.ReactNode;
  periodo: Periodo;
  mes: string;
}) {
  const { canInModule } = usePrototypeStore();
  const podeGerenciar = modules.some((m) => canInModule("financeiro.contas_pagar_gerenciar", m.id));

  const [situacao, setSituacao] = useState("todas");
  const [custo, setCusto] = useState("todos");
  const [recorrencia, setRecorrencia] = useState("todas");
  const [replicar, setReplicar] = useState<Payable | null>(null);
  const [preparar, setPreparar] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [pagina, setPagina] = useState(1);
  const [linhas, setLinhas] = useState<Payable[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [editar, setEditar] = useState<Payable | null>(null);
  const [baixa, setBaixa] = useState<Payable | null>(null);
  const [cancelar, setCancelar] = useState<Payable | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setTermo(busca);
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [busca]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const r = await listPayables({
        clinicId,
        moduleIds,
        from: periodo.from,
        to: periodo.to,
        situacao,
        search: termo,
        custo,
        recorrencia,
        page: pagina,
        pageSize: PAGINA,
      });
      setLinhas(r.rows);
      setTotal(r.total);
    } catch (e) {
      setErro(msg(e));
    } finally {
      setCarregando(false);
    }
  }, [clinicId, moduleIds, periodo.from, periodo.to, situacao, termo, custo, recorrencia, pagina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const paginas = Math.max(1, Math.ceil(total / PAGINA));

  return (
    <>
      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-2 lg:grid-cols-5">
        {seletor}
        <div className="space-y-1.5">
          <Label htmlFor="c_custo">Tipo de custo</Label>
          <Select value={custo} onValueChange={(v) => { setCusto(v); setPagina(1); }}>
            <SelectTrigger id="c_custo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="fixo">Fixo</SelectItem>
              <SelectItem value="variavel">Variável</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c_rec">Recorrência</Label>
          <Select value={recorrencia} onValueChange={(v) => { setRecorrencia(v); setPagina(1); }}>
            <SelectTrigger id="c_rec"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="recorrentes">Recorrentes</SelectItem>
              <SelectItem value="nao_recorrentes">Não recorrentes</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c_sit">Situação</Label>
          <Select value={situacao} onValueChange={(v) => { setSituacao(v); setPagina(1); }}>
            <SelectTrigger id="c_sit"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="pendente">Pendentes</SelectItem>
              <SelectItem value="vencida">Vencidas</SelectItem>
              <SelectItem value="paga">Pagas</SelectItem>
              <SelectItem value="cancelada">Canceladas</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c_busca">Descrição ou fornecedor</Label>
          <Input id="c_busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" />
        </div>
      </div>

      {podeGerenciar ? (
        <div className="mb-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setForm(true)}>
            Nova conta a pagar
          </Button>
          <Button size="sm" variant="outline" onClick={() => setPreparar(true)}>
            <CopyPlus aria-hidden className="size-4" />
            Preparar próximo mês
          </Button>
        </div>
      ) : null}

      <Erro texto={erro} />
      {aviso ? (
        <div role="status" className="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          {aviso}
        </div>
      ) : null}

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : linhas.length === 0 ? (
        <EmptyState
          title="Nenhuma conta a pagar"
          description="Cadastre as despesas da clínica para acompanhar vencimentos e dar baixa quando forem pagas."
        />
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-max text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Vencimento</th>
                <th className="px-3 py-2">Descrição</th>
                <th className="px-3 py-2">Fornecedor</th>
                <th className="px-3 py-2">Categoria</th>
                <th className="px-3 py-2">Módulo</th>
                <th className="px-3 py-2">Classificação</th>
                <th className="px-3 py-2 text-right">Valor</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((p) => {
                const vencida = p.status === "pendente" && p.dueDate < hoje();
                const pode = canInModule("financeiro.contas_pagar_gerenciar", p.moduleId);
                return (
                  <tr key={p.id} className="border-b border-border transition-colors last:border-0 hover:bg-muted/30">
                    <td className="px-3 py-2">{dateBR(p.dueDate)}</td>
                    <td className="px-3 py-2">
                      {p.description}
                      {p.splitGroupId && p.splitParts > 1 ? (
                        <span className="block text-xs text-muted-foreground">
                          Rateio entre {p.splitParts} módulos · total {formatBRL(p.splitTotalCents)}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">{p.supplier ?? "—"}</td>
                    <td className="px-3 py-2">{p.categoryName}</td>
                    <td className="px-3 py-2">{p.moduleName}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        <Badge variant="secondary">{COST_LABEL[p.costType]}</Badge>
                        {p.isRecurring ? <Badge variant="outline">Recorrente</Badge> : null}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatBRL(p.amountCents)}</td>
                    <td className="px-3 py-2">
                      <Badge variant="outline">
                        {vencida ? "Vencida" : PAYABLE_STATUS_LABEL[p.status]}
                      </Badge>
                      {p.paidOn ? (
                        <span className="ml-2 text-xs text-muted-foreground">em {dateBR(p.paidOn)}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      {pode ? (
                        <div className="flex flex-wrap justify-end gap-2">
                          {p.status === "pendente" ? (
                            <>
                              <Button size="sm" variant="outline" onClick={() => setEditar(p)}>
                                Editar
                              </Button>
                              <Button size="sm" onClick={() => setBaixa(p)}>
                                Dar baixa
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => setCancelar(p)}>
                                Cancelar
                              </Button>
                            </>
                          ) : null}
                          {p.status !== "cancelada" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={p.hasReplica}
                              onClick={() => setReplicar(p)}
                            >
                              {p.hasReplica ? "Já replicada" : "Replicar"}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > PAGINA ? (
        <Paginacao pagina={pagina} paginas={paginas} total={total} rotulo="conta(s)" onMuda={setPagina} />
      ) : null}

      {form || editar ? (
        <ContaDialog
          clinicId={clinicId}
          modules={modules}
          conta={editar}
          onClose={() => {
            setForm(false);
            setEditar(null);
          }}
          onSaved={() => {
            setForm(false);
            setEditar(null);
            void carregar();
          }}
        />
      ) : null}

      {baixa ? (
        <BaixaDialog
          conta={baixa}
          onClose={() => setBaixa(null)}
          onDone={() => {
            setBaixa(null);
            void carregar();
          }}
        />
      ) : null}

      {cancelar ? (
        <ConfirmDialog
          titulo="Cancelar conta a pagar"
          descricao={`A conta "${cancelar.description}" de ${formatBRL(cancelar.amountCents)} deixa de ser cobrada, mas permanece no histórico. Informe o motivo.`}
          rotuloMotivo="Motivo"
          confirmar="Cancelar conta"
          onClose={() => setCancelar(null)}
          onConfirm={async (motivo) => {
            await cancelPayable(cancelar.id, motivo);
            setCancelar(null);
            void carregar();
          }}
        />
      ) : null}

      {replicar ? (
        <ReplicarDialog
          conta={replicar}
          onClose={() => setReplicar(null)}
          onDone={(texto) => {
            setReplicar(null);
            setAviso(texto);
            void carregar();
          }}
        />
      ) : null}

      {preparar ? (
        <PrepararMesDialog
          clinicId={clinicId}
          moduleIds={moduleIds}
          mes={mes}
          periodo={periodo}
          onClose={() => setPreparar(false)}
          onDone={(texto) => {
            setPreparar(false);
            setAviso(texto);
            void carregar();
          }}
        />
      ) : null}
    </>
  );
}

function ReplicarDialog({
  conta,
  onClose,
  onDone,
}: {
  conta: Payable;
  onClose: () => void;
  onDone: (aviso: string) => void;
}) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());

  async function confirmar() {
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await replicatePayable(conta.id, requestId);
      onDone(`Conta "${conta.description}" replicada para o próximo mês.`);
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Replicar para o próximo mês</DialogTitle>
          <DialogDescription>
            Cria uma nova conta pendente em {dateBR(proximoVencimento(conta.dueDate))}, com os mesmos dados de
            "{conta.description}" ({formatBRL(conta.amountCents)}). A conta atual não é alterada e nada entra no caixa.
          </DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={() => void confirmar()} disabled={salvando}>
            {salvando ? "Replicando…" : "Replicar conta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** mesmo dia no mês seguinte, ajustado para o último dia quando não existir. */
function proximoVencimento(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y ?? 2000, (m ?? 1) + 1, 0)).getUTCDate();
  const dia = Math.min(d ?? 1, ultimo);
  const alvo = new Date(Date.UTC(y ?? 2000, (m ?? 1), dia));
  return alvo.toISOString().slice(0, 10);
}

function PrepararMesDialog({
  clinicId,
  moduleIds,
  mes,
  periodo,
  onClose,
  onDone,
}: {
  clinicId: string;
  moduleIds: string[];
  mes: string;
  periodo: Periodo;
  onClose: () => void;
  onDone: (aviso: string) => void;
}) {
  const [linhas, setLinhas] = useState<Payable[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    listPayables({
      clinicId,
      moduleIds,
      from: periodo.from,
      to: periodo.to,
      recorrencia: "recorrentes",
      pageSize: 200,
    })
      .then((r) => {
        if (!vivo) return;
        const elegiveis = r.rows.filter((p) => p.status !== "cancelada" && !p.hasReplica);
        setLinhas(elegiveis);
        setSel(new Set(elegiveis.map((p) => p.id)));
      })
      .catch((e) => vivo && setErro(msg(e)))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [clinicId, moduleIds, periodo.from, periodo.to]);

  const escolhidas = linhas.filter((p) => sel.has(p.id));
  const totalCents = escolhidas.reduce((a, p) => a + p.amountCents, 0);

  function alternar(id: string) {
    setSel((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  }

  async function confirmar() {
    if (salvando || escolhidas.length === 0) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await replicatePayables(escolhidas.map((p) => p.id));
      onDone(
        `${r.criadas} conta(s) criada(s) em ${mesLabel(deslocaMes(mes, 1))}` +
          (r.existentes > 0 ? ` · ${r.existentes} já existia(m)` : "") + ".",
      );
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Preparar {mesLabel(deslocaMes(mes, 1))}</DialogTitle>
          <DialogDescription>
            Copia as contas recorrentes de {mesLabel(mes)} ainda não replicadas. As novas contas nascem pendentes, no
            mesmo dia do mês seguinte, e não movimentam o caixa.
          </DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        {carregando ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : linhas.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma conta recorrente elegível neste mês. Marque as contas como recorrentes para prepará-las.
          </p>
        ) : (
          <ul className="space-y-2">
            {linhas.map((p) => (
              <li key={p.id} className="flex items-start gap-3 rounded-lg border border-border p-3">
                <Checkbox
                  id={`prep_${p.id}`}
                  checked={sel.has(p.id)}
                  onCheckedChange={() => alternar(p.id)}
                  aria-label={`Selecionar ${p.description}`}
                />
                <label htmlFor={`prep_${p.id}`} className="min-w-0 flex-1 cursor-pointer text-sm">
                  <span className="font-medium">{p.description}</span>
                  <span className="block text-xs text-muted-foreground">
                    {p.moduleName} · {COST_LABEL[p.costType]} · vence em {dateBR(proximoVencimento(p.dueDate))} ·{" "}
                    {formatBRL(p.amountCents)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {linhas.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {escolhidas.length} conta(s) selecionada(s) · total previsto {formatBRL(totalCents)}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={() => void confirmar()} disabled={salvando || escolhidas.length === 0}>
            {salvando ? "Criando…" : "Criar contas"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------- categorias -- */

function Categorias({
  clinicId,
  modules,
  moduleIds,
  seletor,
}: {
  clinicId: string;
  modules: ClinicModule[];
  moduleIds: string[];
  seletor: React.ReactNode;
}) {
  const { canInModule } = usePrototypeStore();
  const [lista, setLista] = useState<FinanceCategory[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [editando, setEditando] = useState<FinanceCategory | null>(null);

  const editaveis = modules.filter((m) => canInModule("financeiro.categorias_gerenciar", m.id));
  const [modulosNovos, setModulosNovos] = useState<string[]>(editaveis[0] ? [editaveis[0].id] : []);
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<FinanceKind>("saida");

  const podeGerenciar = (c: FinanceCategory) =>
    c.moduleIds.every((id) => canInModule("financeiro.categorias_gerenciar", id));

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setLista(await listFinanceCategories({ clinicId, moduleIds }));
    } catch (e) {
      setErro(msg(e));
    } finally {
      setCarregando(false);
    }
  }, [clinicId, moduleIds]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function criar() {
    if (modulosNovos.length === 0 || nome.trim() === "" || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await saveFinanceCategory({
        clinicId,
        moduleIds: modulosNovos,
        name: nome.trim(),
        kind: tipo,
      });
      setNome("");
      await carregar();
    } catch (e) {
      setErro(msg(e));
    } finally {
      setSalvando(false);
    }
  }

  async function alternar(c: FinanceCategory) {
    setErro(null);
    try {
      await saveFinanceCategory({
        clinicId,
        moduleIds: c.moduleIds,
        name: c.name,
        kind: c.kind,
        id: c.id,
        active: !c.active,
      });
      await carregar();
    } catch (e) {
      setErro(msg(e));
    }
  }

  return (
    <>
      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-3">
        {seletor}
      </div>

      {editaveis.length > 0 ? (
        <div className="mb-4 grid items-end gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="cat_nome">Nome da categoria</Label>
            <Input
              id="cat_nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cat_tipo">Tipo</Label>
            <Select value={tipo} onValueChange={(v) => setTipo(v as FinanceKind)}>
              <SelectTrigger id="cat_tipo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="entrada">Entrada</SelectItem>
                <SelectItem value="saida">Saída</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Módulos</Label>
            <EscolhaModulos
              modulos={editaveis}
              selecionados={modulosNovos}
              onMuda={setModulosNovos}
            />
          </div>
          <Button
            onClick={() => void criar()}
            disabled={salvando || nome.trim() === "" || modulosNovos.length === 0}
          >
            {salvando ? "Salvando…" : "Adicionar categoria"}
          </Button>
        </div>
      ) : null}

      <Erro texto={erro} />

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : lista.length === 0 ? (
        <EmptyState
          title="Nenhuma categoria cadastrada"
          description="As categorias organizam entradas e saídas e podem ser vinculadas a um ou mais módulos. Categoria usada não é excluída: basta inativá-la."
        />
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-max text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Categoria</th>
                <th className="px-3 py-2">Tipo</th>
                <th className="px-3 py-2">Módulos</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-border transition-colors last:border-0 hover:bg-muted/30"
                >
                  <td className="px-3 py-2">{c.name}</td>
                  <td className="px-3 py-2">{KIND_LABEL[c.kind]}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {c.moduleNames.map((n) => (
                        <Badge key={n} variant="outline">
                          {n}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant="outline">{c.active ? "Ativa" : "Inativa"}</Badge>
                    {c.inUse ? (
                      <span className="ml-2 text-xs text-muted-foreground">em uso</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {podeGerenciar(c) ? (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => setEditando(c)}>
                          Editar
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void alternar(c)}>
                          {c.active ? "Inativar" : "Reativar"}
                        </Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editando ? (
        <CategoriaDialog
          clinicId={clinicId}
          categoria={editando}
          modulos={editaveis}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            void carregar();
          }}
        />
      ) : null}
    </>
  );
}

function EscolhaModulos({
  modulos,
  selecionados,
  onMuda,
}: {
  modulos: ClinicModule[];
  selecionados: string[];
  onMuda: (ids: string[]) => void;
}) {
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2">
      {modulos.map((m) => {
        const marcado = selecionados.includes(m.id);
        return (
          <label key={m.id} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={marcado}
              onCheckedChange={(v) =>
                onMuda(
                  v === true ? [...selecionados, m.id] : selecionados.filter((id) => id !== m.id),
                )
              }
            />
            {m.name}
          </label>
        );
      })}
    </div>
  );
}

function CategoriaDialog({
  clinicId,
  categoria,
  modulos,
  onFechar,
  onSalvo,
}: {
  clinicId: string;
  categoria: FinanceCategory;
  modulos: ClinicModule[];
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [nome, setNome] = useState(categoria.name);
  const [selecionados, setSelecionados] = useState<string[]>(categoria.moduleIds);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar() {
    if (nome.trim() === "" || selecionados.length === 0 || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await saveFinanceCategory({
        clinicId,
        moduleIds: selecionados,
        name: nome.trim(),
        kind: categoria.kind,
        id: categoria.id,
        active: categoria.active,
      });
      onSalvo();
    } catch (e) {
      setErro(msg(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar categoria</DialogTitle>
          <DialogDescription>
            Categoria de {KIND_LABEL[categoria.kind].toLowerCase()}. Desvincular um módulo não
            altera lançamentos e contas já registrados; só deixa de oferecer a categoria em novos
            registros daquele módulo.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cat_edit_nome">Nome da categoria</Label>
            <Input
              id="cat_edit_nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Módulos vinculados</Label>
            <EscolhaModulos
              modulos={modulos}
              selecionados={selecionados}
              onMuda={setSelecionados}
            />
            {selecionados.length === 0 ? (
              <p className="text-xs text-destructive">Escolha ao menos um módulo.</p>
            ) : null}
          </div>
          <Erro texto={erro} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>
            Cancelar
          </Button>
          <Button
            onClick={() => void salvar()}
            disabled={salvando || nome.trim() === "" || selecionados.length === 0}
          >
            {salvando ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------------------------------------------- diálogos -- */

function Paginacao({
  pagina,
  paginas,
  total,
  rotulo,
  onMuda,
}: {
  pagina: number;
  paginas: number;
  total: number;
  rotulo: string;
  onMuda: (p: number) => void;
}) {
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
      <span>
        Página {pagina} de {paginas} · {total} {rotulo}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => onMuda(pagina - 1)}>
          Anterior
        </Button>
        <Button variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => onMuda(pagina + 1)}>
          Próxima
        </Button>
      </div>
    </div>
  );
}

function ConfirmDialog({
  titulo,
  descricao,
  rotuloMotivo,
  confirmar,
  onClose,
  onConfirm,
}: {
  titulo: string;
  descricao: string;
  rotuloMotivo: string;
  confirmar: string;
  onClose: () => void;
  onConfirm: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function executar() {
    if (motivo.trim() === "" || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await onConfirm(motivo.trim());
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descricao}</DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        <div className="space-y-1.5">
          <Label htmlFor="conf_motivo">{rotuloMotivo}</Label>
          <Textarea id="conf_motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={() => void executar()} disabled={salvando || motivo.trim() === ""}>
            {salvando ? "Registrando…" : confirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BaixaDialog({
  conta,
  onClose,
  onDone,
}: {
  conta: Payable;
  onClose: () => void;
  onDone: () => void;
}) {
  const [data, setData] = useState(hoje);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());

  async function confirmar() {
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await payPayable({ id: conta.id, paidOn: data, requestId });
      onDone();
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dar baixa na conta</DialogTitle>
          <DialogDescription>
            {conta.description} · {formatBRL(conta.amountCents)}. A baixa gera uma saída realizada uma única vez e não
            pode ser desfeita.
          </DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        <div className="space-y-1.5">
          <Label htmlFor="baixa_data">Data do pagamento</Label>
          <Input id="baixa_data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={() => void confirmar()} disabled={salvando}>
            {salvando ? "Registrando…" : "Confirmar baixa"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Categorias ativas vinculadas a todos os módulos informados. */
function useCategoriasComuns(clinicId: string, moduleIds: string[], kind: FinanceKind | null) {
  const [lista, setLista] = useState<FinanceCategory[]>([]);
  const chave = [...moduleIds].sort().join(",");
  useEffect(() => {
    let vivo = true;
    const ids = chave ? chave.split(",") : [];
    if (ids.length === 0) {
      setLista([]);
      return;
    }
    listFinanceCategories({ clinicId, moduleIds: ids, kind, onlyActive: true })
      .then((r) => vivo && setLista(r.filter((c) => ids.every((id) => c.moduleIds.includes(id)))))
      .catch(() => vivo && setLista([]));
    return () => {
      vivo = false;
    };
  }, [clinicId, chave, kind]);
  return lista;
}

function useCategorias(clinicId: string, moduleId: string, kind: FinanceKind | null) {
  const [lista, setLista] = useState<FinanceCategory[]>([]);
  useEffect(() => {
    let vivo = true;
    if (!moduleId) {
      setLista([]);
      return;
    }
    listFinanceCategories({ clinicId, moduleIds: [moduleId], kind, onlyActive: true })
      .then((r) => vivo && setLista(r))
      .catch(() => vivo && setLista([]));
    return () => {
      vivo = false;
    };
  }, [clinicId, moduleId, kind]);
  return lista;
}

function LancamentoDialog({
  clinicId,
  modules,
  entrada,
  onClose,
  onSaved,
}: {
  clinicId: string;
  modules: ClinicModule[];
  entrada: FlowRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { canInModule } = usePrototypeStore();
  const permitidos = modules.filter((m) => canInModule("financeiro.lancamentos_gerenciar", m.id));

  const [moduleId, setModuleId] = useState(entrada?.moduleId ?? permitidos[0]?.id ?? "");
  const [kind, setKind] = useState<FinanceKind>(entrada?.kind ?? "saida");
  const [categoria, setCategoria] = useState("");
  const [descricao, setDescricao] = useState(entrada?.description ?? "");
  const [valor, setValor] = useState(entrada ? moneyInput(entrada.amountCents) : "");
  const [competencia, setCompetencia] = useState(entrada?.occurredOn ?? hoje());
  const [efetiva, setEfetiva] = useState(entrada?.occurredOn ?? hoje());
  const [status, setStatus] = useState<"previsto" | "realizado">(
    entrada?.status === "previsto" ? "previsto" : "realizado",
  );
  const [obs, setObs] = useState("");
  const [custo, setCusto] = useState<CostType>(entrada?.costType ?? "variavel");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());

  const categorias = useCategorias(clinicId, moduleId, kind);
  useEffect(() => {
    setCategoria((atual) => (categorias.some((c) => c.id === atual) ? atual : (categorias[0]?.id ?? "")));
  }, [categorias]);

  const centavos = parseMoney(valor);

  async function salvar() {
    if (salvando) return;
    if (centavos === null || centavos <= 0) {
      setErro("Informe um valor maior que zero.");
      return;
    }
    if (!moduleId || !categoria || descricao.trim() === "") {
      setErro("Preencha módulo, categoria e descrição.");
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      await saveFinanceEntry({
        clinicId,
        moduleId,
        kind,
        categoryId: categoria,
        description: descricao.trim(),
        amountCents: centavos,
        competenceDate: competencia,
        effectiveDate: efetiva,
        status,
        requestId,
        costType: kind === "saida" ? custo : null,
        notes: obs.trim() || null,
        id: entrada?.id ?? null,
      });
      onSaved();
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{entrada ? "Editar lançamento previsto" : "Novo lançamento manual"}</DialogTitle>
          <DialogDescription>
            O lançamento pertence sempre a um módulo e a uma categoria do mesmo tipo. Valores em reais.
          </DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="l_mod">Módulo</Label>
            <Select value={moduleId} onValueChange={setModuleId} disabled={!!entrada}>
              <SelectTrigger id="l_mod"><SelectValue placeholder="Escolha" /></SelectTrigger>
              <SelectContent>
                {permitidos.map((m) => (
                  <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="l_tipo">Tipo</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as FinanceKind)}>
              <SelectTrigger id="l_tipo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="entrada">Entrada</SelectItem>
                <SelectItem value="saida">Saída</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {kind === "saida" ? (
            <div className="space-y-1.5">
              <Label htmlFor="l_custo">Tipo de custo</Label>
              <Select value={custo} onValueChange={(v) => setCusto(v as CostType)}>
                <SelectTrigger id="l_custo"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="fixo">Fixo</SelectItem>
                  <SelectItem value="variavel">Variável</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Fixo: repete todo mês com valor parecido. Variável: muda conforme o uso.
              </p>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="l_cat">Categoria</Label>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger id="l_cat">
                <SelectValue placeholder={categorias.length ? "Escolha" : "Nenhuma categoria ativa"} />
              </SelectTrigger>
              <SelectContent>
                {categorias.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="l_valor">Valor (R$)</Label>
            <Input id="l_valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="l_desc">Descrição</Label>
            <Input id="l_desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={160} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="l_comp">Competência</Label>
            <Input id="l_comp" type="date" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="l_efet">Data efetiva</Label>
            <Input id="l_efet" type="date" value={efetiva} onChange={(e) => setEfetiva(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="l_status">Situação</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as "previsto" | "realizado")}>
              <SelectTrigger id="l_status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="realizado">Realizado</SelectItem>
                <SelectItem value="previsto">Previsto</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="l_obs">Observação (opcional)</Label>
            <Textarea id="l_obs" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={2000} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={() => void salvar()} disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar lançamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ContaDialog({
  clinicId,
  modules,
  conta,
  onClose,
  onSaved,
}: {
  clinicId: string;
  modules: ClinicModule[];
  conta: Payable | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { canInModule } = usePrototypeStore();
  const permitidos = modules.filter((m) => canInModule("financeiro.contas_pagar_gerenciar", m.id));

  const [modulos, setModulos] = useState<string[]>(
    conta ? [conta.moduleId] : permitidos[0] ? [permitidos[0].id] : [],
  );
  const [categoria, setCategoria] = useState("");
  const [descricao, setDescricao] = useState(conta?.description ?? "");
  const [fornecedor, setFornecedor] = useState(conta?.supplier ?? "");
  const [valor, setValor] = useState(conta ? moneyInput(conta.amountCents) : "");
  const [vencimento, setVencimento] = useState(conta?.dueDate ?? hoje());
  const [obs, setObs] = useState(conta?.notes ?? "");
  const [custo, setCusto] = useState<CostType>(conta?.costType ?? "variavel");
  const [recorrente, setRecorrente] = useState<boolean>(conta?.isRecurring ?? false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());

  const categorias = useCategoriasComuns(clinicId, modulos, "saida");
  useEffect(() => {
    setCategoria((atual) => (categorias.some((c) => c.id === atual) ? atual : (categorias[0]?.id ?? "")));
  }, [categorias]);

  const centavos = parseMoney(valor);
  const rateio = !conta && modulos.length > 1;
  const partes =
    rateio && centavos !== null && centavos > 0
      ? splitAmount(
          centavos,
          permitidos.filter((m) => modulos.includes(m.id)),
        )
      : [];

  async function salvar() {
    if (salvando) return;
    if (centavos === null || centavos <= 0) {
      setErro("Informe um valor maior que zero.");
      return;
    }
    if (modulos.length === 0 || !categoria || descricao.trim() === "") {
      setErro("Preencha módulo, categoria e descrição.");
      return;
    }
    if (rateio && centavos < modulos.length) {
      setErro("O valor é pequeno demais para dividir entre os módulos escolhidos.");
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      if (rateio) {
        await savePayableSplit({
          clinicId,
          moduleIds: modulos,
          categoryId: categoria,
          description: descricao.trim(),
          amountCents: centavos,
          dueDate: vencimento,
          requestId,
          costType: custo,
          isRecurring: recorrente,
          supplier: fornecedor.trim() || null,
          notes: obs.trim() || null,
        });
        onSaved();
        return;
      }
      await savePayable({
        clinicId,
        moduleId: conta?.moduleId ?? modulos[0]!,
        categoryId: categoria,
        description: descricao.trim(),
        amountCents: centavos,
        dueDate: vencimento,
        requestId,
        costType: custo,
        isRecurring: recorrente,
        supplier: fornecedor.trim() || null,
        notes: obs.trim() || null,
        id: conta?.id ?? null,
      });
      onSaved();
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{conta ? "Editar conta a pagar" : "Nova conta a pagar"}</DialogTitle>
          <DialogDescription>
            A conta usa uma categoria de saída vinculada ao módulo. A saída no fluxo aparece quando a conta é paga.
            {conta
              ? null
              : " Ao escolher mais de um módulo, o valor é dividido em partes iguais e cada módulo recebe a sua conta."}
          </DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{conta ? "Módulo" : "Módulos"}</Label>
            {conta ? (
              <>
                <p className="flex min-h-10 items-center text-sm">{conta.moduleName}</p>
                {conta.splitGroupId && conta.splitParts > 1 ? (
                  <p className="text-xs text-muted-foreground">
                    Parte de um rateio entre {conta.splitParts} módulos. A edição altera só a parte deste módulo.
                  </p>
                ) : null}
              </>
            ) : (
              <EscolhaModulos modulos={permitidos} selecionados={modulos} onMuda={setModulos} />
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p_cat">Categoria de saída</Label>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger id="p_cat">
                <SelectValue placeholder={
                    categorias.length
                      ? "Escolha"
                      : rateio
                        ? "Nenhuma categoria vinculada a todos os módulos"
                        : "Nenhuma categoria ativa"
                  } />
              </SelectTrigger>
              <SelectContent>
                {categorias.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="p_desc">Descrição</Label>
            <Input id="p_desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={160} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p_forn">Fornecedor (opcional)</Label>
            <Input id="p_forn" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p_valor">{rateio ? "Valor total (R$)" : "Valor (R$)"}</Label>
            <Input id="p_valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
            {partes.length > 0 ? (
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {partes.map((p) => (
                  <li key={p.module.id} className="flex justify-between gap-3">
                    <span>{p.module.name}</span>
                    <span className="tabular-nums">{formatBRL(p.amountCents)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p_custo">Tipo de custo</Label>
            <Select value={custo} onValueChange={(v) => setCusto(v as CostType)}>
              <SelectTrigger id="p_custo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="fixo">Fixo</SelectItem>
                <SelectItem value="variavel">Variável</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Fixo: repete todo mês com valor parecido (aluguel, internet). Variável: muda conforme o uso.
            </p>
          </div>
          <div className="flex items-start gap-3 rounded-lg border border-border p-3 sm:col-span-2">
            <Checkbox
              id="p_rec"
              checked={recorrente}
              onCheckedChange={(v) => setRecorrente(v === true)}
            />
            <label htmlFor="p_rec" className="cursor-pointer text-sm">
              Conta recorrente
              <span className="block text-xs text-muted-foreground">
                Aparece em "Preparar próximo mês" para ser copiada. Não gera cobrança automática.
              </span>
            </label>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p_venc">Vencimento</Label>
            <Input id="p_venc" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="p_obs">Observação (opcional)</Label>
            <Textarea id="p_obs" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={2000} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={() => void salvar()} disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar conta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------ fechamento mensal (5B) -- */

interface LinhaPeriodo {
  module: ClinicModule;
  periodo: FinancePeriod;
}

function PeriodoPainel({
  clinicId,
  modules,
  mes,
  onMudou,
}: {
  clinicId: string;
  modules: ClinicModule[];
  mes: string;
  onMudou: () => void;
}) {
  const { isOwner, role, canInModule } = usePrototypeStore();
  const podeReabrirClinica = isOwner || role === "admin";

  const [linhas, setLinhas] = useState<LinhaPeriodo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [fechar, setFechar] = useState<LinhaPeriodo | null>(null);
  const [reabrir, setReabrir] = useState<LinhaPeriodo | null>(null);
  const [saldo, setSaldo] = useState<LinhaPeriodo | null>(null);

  const ids = useMemo(() => modules.map((m) => m.id).join(","), [modules]);

  const carregar = useCallback(async () => {
    if (!clinicId || modules.length === 0) {
      setLinhas([]);
      setCarregando(false);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const res = await Promise.all(
        modules.map(async (m) => ({ module: m, periodo: await getFinancePeriod(clinicId, m.id, mes) })),
      );
      setLinhas(res);
    } catch (e) {
      setErro(msg(e));
    } finally {
      setCarregando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId, ids, mes]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const unico = linhas.length === 1 ? linhas[0] : null;
  const totais = useMemo(
    () =>
      linhas.reduce(
        (acc, l) => ({
          inicial: acc.inicial + l.periodo.openingCents,
          entradas: acc.entradas + l.periodo.entradasCents,
          saidas: acc.saidas + l.periodo.saidasCents,
          resultado: acc.resultado + l.periodo.resultadoCents,
          final: acc.final + l.periodo.saldoFinalCents,
        }),
        { inicial: 0, entradas: 0, saidas: 0, resultado: 0, final: 0 },
      ),
    [linhas],
  );

  if (carregando)
    return (
      <div className="mb-4 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground shadow-panel">
        Carregando o fechamento do mês…
      </div>
    );

  if (erro)
    return (
      <div className="mb-4">
        <Erro texto={erro} />
      </div>
    );

  if (linhas.length === 0) return null;

  const fechado = unico?.periodo.status === "fechado";

  return (
    <div className="mb-4 rounded-xl border border-border bg-card p-4 shadow-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">Fechamento de {mesLabel(mes)}</p>
            {unico ? (
              <Badge variant={fechado ? "secondary" : "outline"} className="gap-1">
                {fechado ? <Lock aria-hidden className="size-3" /> : <LockOpen aria-hidden className="size-3" />}
                {fechado ? "Fechado" : "Aberto"}
              </Badge>
            ) : (
              <Badge variant="outline">{linhas.length} módulos</Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {unico
              ? `Módulo ${unico.module.name}. Saldo final = saldo inicial + entradas − saídas realizadas no mês.`
              : "Selecione um módulo no filtro acima para fechar ou reabrir. O total abaixo soma apenas os módulos que você pode ver."}
          </p>
        </div>
        {unico ? (
          <div className="flex flex-wrap gap-2">
            {!fechado && !unico.periodo.openingLocked && canInModule("financeiro.lancamentos_gerenciar", unico.module.id) ? (
              <Button size="sm" variant="outline" onClick={() => setSaldo(unico)}>
                Saldo inicial
              </Button>
            ) : null}
            {!fechado && canInModule("financeiro.lancamentos_gerenciar", unico.module.id) ? (
              <Button size="sm" disabled={!unico.periodo.podeFechar} onClick={() => setFechar(unico)}>
                Fechar mês
              </Button>
            ) : null}
            {fechado && podeReabrirClinica ? (
              <Button size="sm" variant="outline" disabled={!unico.periodo.podeReabrir} onClick={() => setReabrir(unico)}>
                Reabrir mês
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {unico && !fechado && !unico.periodo.podeFechar ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {unico.periodo.futuro
            ? "Mês futuro não pode ser fechado."
            : `Os meses são fechados em sequência. O próximo a fechar é ${mesLabel(unico.periodo.proximoFechavel.slice(0, 7))}.`}
        </p>
      ) : null}

      {unico && fechado ? (
        <div className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Mês fechado{unico.periodo.closedAt ? ` em ${dateBR(unico.periodo.closedAt.slice(0, 10))}` : ""}. Lançamentos,
          contas, recebimentos e estornos com data neste mês ficam bloqueados neste módulo até a reabertura.
          {unico.periodo.podeReabrir ? "" : " Reabra antes o mês fechado mais recente."}
        </div>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { t: "Saldo inicial", v: totais.inicial },
          { t: "Entradas", v: totais.entradas },
          { t: "Saídas", v: totais.saidas },
          { t: "Resultado", v: totais.resultado },
          { t: "Saldo final", v: totais.final },
        ].map((c) => (
          <div key={c.t} className="min-w-0 rounded-lg border border-border bg-background px-3 py-2">
            <p className="text-xs text-muted-foreground">{c.t}</p>
            <p className="mt-1 text-base font-semibold tabular-nums">{formatBRL(c.v)}</p>
          </div>
        ))}
      </div>

      {!unico ? (
        <div className="mt-3 max-w-full overflow-x-auto">
          <table className="w-full min-w-max text-sm">
            <thead className="text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-2 py-1">Módulo</th>
                <th className="px-2 py-1">Situação</th>
                <th className="px-2 py-1 text-right">Resultado</th>
                <th className="px-2 py-1 text-right">Saldo final</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.module.id} className="border-t border-border">
                  <td className="px-2 py-1">{l.module.name}</td>
                  <td className="px-2 py-1">
                    <Badge variant={l.periodo.status === "fechado" ? "secondary" : "outline"}>
                      {l.periodo.status === "fechado" ? "Fechado" : "Aberto"}
                    </Badge>
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{formatBRL(l.periodo.resultadoCents)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{formatBRL(l.periodo.saldoFinalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {fechar ? (
        <FecharMesDialog
          clinicId={clinicId}
          mes={mes}
          linha={fechar}
          onClose={() => setFechar(null)}
          onFeito={() => {
            setFechar(null);
            void carregar();
            onMudou();
          }}
        />
      ) : null}

      {saldo ? (
        <SaldoInicialDialog
          clinicId={clinicId}
          mes={mes}
          linha={saldo}
          onClose={() => setSaldo(null)}
          onFeito={() => {
            setSaldo(null);
            void carregar();
            onMudou();
          }}
        />
      ) : null}

      {reabrir ? (
        <ConfirmDialog
          titulo="Reabrir mês"
          descricao={`O mês ${mesLabel(mes)} do módulo ${reabrir.module.name} volta a aceitar movimentações. Os números do fechamento anterior continuam guardados no histórico. Informe o motivo.`}
          rotuloMotivo="Motivo da reabertura"
          confirmar="Reabrir mês"
          onClose={() => setReabrir(null)}
          onConfirm={async (motivo) => {
            await reopenFinancePeriod(clinicId, reabrir.module.id, mes, motivo);
            setReabrir(null);
            void carregar();
            onMudou();
          }}
        />
      ) : null}
    </div>
  );
}

function FecharMesDialog({
  clinicId,
  mes,
  linha,
  onClose,
  onFeito,
}: {
  clinicId: string;
  mes: string;
  linha: LinhaPeriodo;
  onClose: () => void;
  onFeito: () => void;
}) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const p = linha.periodo;

  async function executar() {
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await closeFinancePeriod(clinicId, linha.module.id, mes);
      onFeito();
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Fechar {mesLabel(mes)}</DialogTitle>
          <DialogDescription>
            Módulo {linha.module.name}. Os valores são recalculados no servidor no momento do fechamento.
          </DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        <dl className="space-y-1 text-sm">
          {[
            ["Saldo inicial", formatBRL(p.openingCents)],
            ["Entradas realizadas", formatBRL(p.entradasCents)],
            ["Saídas realizadas", formatBRL(p.saidasCents)],
            ["Resultado", formatBRL(p.resultadoCents)],
            ["Saldo final", formatBRL(p.saldoFinalCents)],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-medium tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">
          Saldo final = saldo inicial + entradas − saídas realizadas no mês.
        </p>
        {p.pendentesCount > 0 ? (
          <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
            {p.pendentesCount} conta(s) pendente(s) no mês, somando {formatBRL(p.pendentesCents)}
            {p.vencidasCount > 0 ? ` — ${p.vencidasCount} já vencida(s)` : ""}. Contas pendentes não impedem o
            fechamento e podem ser pagas em um mês aberto.
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={() => void executar()} disabled={salvando}>
            {salvando ? "Fechando…" : "Fechar mês"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SaldoInicialDialog({
  clinicId,
  mes,
  linha,
  onClose,
  onFeito,
}: {
  clinicId: string;
  mes: string;
  linha: LinhaPeriodo;
  onClose: () => void;
  onFeito: () => void;
}) {
  const [valor, setValor] = useState(linha.periodo.openingCents ? moneyInput(linha.periodo.openingCents) : "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar() {
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      const cents = parseMoney(valor);
      if (cents === null) throw new Error("Informe um saldo inicial válido.");
      await setPeriodOpening(clinicId, linha.module.id, mes, cents);
      onFeito();
    } catch (e) {
      setErro(msg(e));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Saldo inicial de {mesLabel(mes)}</DialogTitle>
          <DialogDescription>
            Módulo {linha.module.name}. Informe o dinheiro em caixa no primeiro dia do mês. Depois do primeiro
            fechamento, o saldo inicial passa a vir do saldo final do mês anterior.
          </DialogDescription>
        </DialogHeader>
        <Erro texto={erro} />
        <div className="space-y-1.5">
          <Label htmlFor="saldo_ini">Saldo inicial (R$)</Label>
          <Input
            id="saldo_ini"
            inputMode="decimal"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="0,00"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={() => void salvar()} disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------- histórico mensal -- */

function Historico({
  clinicId,
  modules,
  moduleIds,
  seletor,
}: {
  clinicId: string;
  modules: ClinicModule[];
  moduleIds: string[];
  seletor: React.ReactNode;
}) {
  const [linhas, setLinhas] = useState<PeriodHistoryRow[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro(null);
    listPeriodHistory({ clinicId, moduleIds, months: 12 })
      .then((r) => vivo && setLinhas(r))
      .catch((e) => vivo && setErro(msg(e)))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [clinicId, moduleIds]);

  const meses = useMemo(() => {
    const mapa = new Map<string, { mes: string; entradas: number; saidas: number; resultado: number; final: number; fechados: number; total: number }>();
    for (const l of linhas) {
      const chave = l.competence.slice(0, 7);
      const atual = mapa.get(chave) ?? {
        mes: chave,
        entradas: 0,
        saidas: 0,
        resultado: 0,
        final: 0,
        fechados: 0,
        total: 0,
      };
      atual.entradas += l.entradasCents;
      atual.saidas += l.saidasCents;
      atual.resultado += l.resultadoCents;
      atual.final += l.saldoFinalCents;
      atual.total += 1;
      if (l.status === "fechado") atual.fechados += 1;
      mapa.set(chave, atual);
    }
    return [...mapa.values()].sort((a, b) => a.mes.localeCompare(b.mes));
  }, [linhas]);

  const grafico = useMemo(
    () =>
      meses.map((m) => ({
        mes: `${m.mes.slice(5)}/${m.mes.slice(2, 4)}`,
        Entradas: m.entradas / 100,
        Saídas: m.saidas / 100,
        Resultado: m.resultado / 100,
      })),
    [meses],
  );

  return (
    <>
      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-3">
        {seletor}
      </div>
      <Erro texto={erro} />
      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : meses.length === 0 ? (
        <EmptyState
          title="Sem histórico para mostrar"
          description="Nenhum módulo autorizado no filtro atual. Ajuste o filtro de módulo para ver os últimos 12 meses."
        />
      ) : (
        <>
          <div className="mb-4 rounded-xl border border-border bg-card p-4 shadow-panel">
            <p className="mb-1 text-sm font-semibold">Últimos 12 meses</p>
            <p className="mb-3 text-xs text-muted-foreground">
              Meses fechados usam os valores congelados no fechamento; o mês em aberto usa os valores atuais.
              {modules.length > 1 ? " O total soma apenas os módulos que você pode ver." : ""}
            </p>
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={grafico} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="mes" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis tickLine={false} axisLine={false} fontSize={12} width={70} />
                  <RTooltip
                    formatter={(v: number | string, nome) => [formatBRL(Math.round(Number(v) * 100)), String(nome)]}
                    contentStyle={{
                      background: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: "0.75rem",
                      fontSize: "0.8rem",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
                  <Bar dataKey="Entradas" fill="var(--chart-4)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Saídas" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
                  <Line type="monotone" dataKey="Resultado" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
            <table className="w-full min-w-max text-sm">
              <caption className="sr-only">Resultado mensal dos últimos 12 meses</caption>
              <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Mês</th>
                  <th className="px-3 py-2 text-right">Entradas</th>
                  <th className="px-3 py-2 text-right">Saídas</th>
                  <th className="px-3 py-2 text-right">Resultado</th>
                  <th className="px-3 py-2 text-right">Saldo final</th>
                  <th className="px-3 py-2">Situação</th>
                </tr>
              </thead>
              <tbody>
                {[...meses].reverse().map((m) => (
                  <tr key={m.mes} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">{mesLabel(m.mes)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatBRL(m.entradas)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatBRL(m.saidas)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatBRL(m.resultado)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatBRL(m.final)}</td>
                    <td className="px-3 py-2">
                      <Badge variant={m.fechados === m.total ? "secondary" : "outline"}>
                        {m.fechados === 0
                          ? "Aberto"
                          : m.fechados === m.total
                            ? "Fechado"
                            : `${m.fechados} de ${m.total} fechados`}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
