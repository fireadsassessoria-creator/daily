/**
 * Etapa 6A — contas a receber: cobranças de atendimentos e de parcelas de
 * orçamento, sempre as mesmas cobranças canônicas do resto do sistema.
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
import { EmptyState } from "@/components/app/Page";
import { AppointmentPanel } from "@/components/app/AppointmentPanel";
import { describeAgendaError, getAppointment, type Appointment } from "@/lib/data/agenda";
import { formatBRL } from "@/lib/data/finance";
import { describeBudgetError, listReceivables, type ReceivableRow } from "@/lib/data/budgets";
import type { ClinicModule } from "@/lib/data/types";

const TAMANHO = 20;

function situacaoLabel(r: ReceivableRow): string {
  if (r.status === "cancelada") return "Cancelada";
  if (r.amountCents === 0) return "Sem cobrança";
  if (r.receivedCents >= r.amountCents) return "Pago";
  if (r.receivedCents > 0) return "Parcial";
  return "Em aberto";
}

export function Receivables({
  clinicId,
  modules,
}: {
  clinicId: string;
  modules: ClinicModule[];
}) {
  const [moduloFiltro, setModuloFiltro] = useState("todos");
  const [origem, setOrigem] = useState("todas");
  const [situacao, setSituacao] = useState("todas");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [pagina, setPagina] = useState(1);
  const [linhas, setLinhas] = useState<ReceivableRow[]>([]);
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

  const escopo = useMemo(
    () => (moduloFiltro === "todos" ? modules : modules.filter((m) => m.id === moduloFiltro)),
    [modules, moduloFiltro],
  );

  const carregar = useCallback(async () => {
    if (!clinicId || escopo.length === 0) {
      setLinhas([]);
      setTotal(0);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const r = await listReceivables({
        clinicId,
        moduleIds: escopo.map((m) => m.id),
        from: de || null,
        to: ate || null,
        situacao: situacao === "todas" ? null : situacao,
        origem: origem === "todas" ? null : origem,
        search: termo || null,
        page: pagina,
        pageSize: TAMANHO,
      });
      setLinhas(r.rows);
      setTotal(r.total);
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
  }, [clinicId, escopo, de, ate, situacao, origem, termo, pagina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function abrirAtendimento(id: string) {
    try {
      const a = await getAppointment(id);
      if (a) setAberto(a);
      else setErro("Atendimento não encontrado ou fora do seu acesso.");
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    }
  }

  const paginas = Math.max(1, Math.ceil(total / TAMANHO));

  return (
    <>
      <div className="mb-4 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-2 lg:grid-cols-6">
        <div className="space-y-1.5">
          <Label htmlFor="r_mod">Módulo</Label>
          <Select value={moduloFiltro} onValueChange={(v) => { setModuloFiltro(v); setPagina(1); }}>
            <SelectTrigger id="r_mod">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os autorizados</SelectItem>
              {modules.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r_org">Origem</Label>
          <Select value={origem} onValueChange={(v) => { setOrigem(v); setPagina(1); }}>
            <SelectTrigger id="r_org">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="atendimento">Atendimento</SelectItem>
              <SelectItem value="orcamento">Orçamento</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r_de">Vencimento de</Label>
          <Input id="r_de" type="date" value={de} onChange={(e) => { setDe(e.target.value); setPagina(1); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r_ate">até</Label>
          <Input id="r_ate" type="date" value={ate} onChange={(e) => { setAte(e.target.value); setPagina(1); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r_sit">Situação</Label>
          <Select value={situacao} onValueChange={(v) => { setSituacao(v); setPagina(1); }}>
            <SelectTrigger id="r_sit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="aberto">Em aberto</SelectItem>
              <SelectItem value="parcial">Parcial</SelectItem>
              <SelectItem value="pago">Pago</SelectItem>
              <SelectItem value="sem_cobranca">Sem cobrança</SelectItem>
              <SelectItem value="cancelada">Cancelada</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r_busca">Paciente</Label>
          <Input
            id="r_busca"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome"
          />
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
          title="Nada a receber com esses filtros"
          description="As contas a receber nascem do valor de um atendimento, na Agenda, ou das parcelas de um orçamento aprovado na ficha do paciente."
        />
      ) : (
        <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-panel">
          <table className="w-full min-w-max text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Origem</th>
                <th className="px-3 py-2">Paciente</th>
                <th className="px-3 py-2">Módulo</th>
                <th className="px-3 py-2">Referência</th>
                <th className="px-3 py-2">Vencimento</th>
                <th className="px-3 py-2">Total</th>
                <th className="px-3 py-2">Recebido</th>
                <th className="px-3 py-2">Saldo</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((r) => (
                <tr key={r.chargeId} className="border-b border-border transition-colors last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">
                    {r.origin === "orcamento" ? "Orçamento" : "Atendimento"}
                  </td>
                  <td className="px-3 py-2">{r.patientName}</td>
                  <td className="px-3 py-2">{r.moduleName}</td>
                  <td className="px-3 py-2">{r.reference}</td>
                  <td className="px-3 py-2">{r.dueDate.split("-").reverse().join("/")}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">{formatBRL(r.amountCents)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-primary">{formatBRL(r.receivedCents)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-warning-foreground">
                    {formatBRL(Math.max(r.amountCents - r.receivedCents, 0))}
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant="outline">{situacaoLabel(r)}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    {r.appointmentId ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void abrirAtendimento(r.appointmentId as string)}
                      >
                        Abrir atendimento
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Abra pela ficha do paciente
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > TAMANHO ? (
        <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Página {pagina} de {paginas} · {total} conta(s)
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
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

      {aberto ? (
        <AppointmentPanel appointment={aberto} onClose={() => setAberto(null)} onChanged={() => void carregar()} />
      ) : null}
    </>
  );
}
