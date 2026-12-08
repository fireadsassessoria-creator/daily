/**
 * Etapa 6A — orçamentos na ficha do paciente.
 * As parcelas aprovadas viram cobranças canônicas (as mesmas do financeiro),
 * então nada de recebimento é copiado para outra tabela.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import {
  formatBRL,
  methodLabel,
  moneyInput,
  parseMoney,
  PAYMENT_METHODS,
  refundPayment,
  registerPayment,
  type PaymentMethod,
} from "@/lib/data/finance";
import {
  approveBudget,
  BUDGET_STATUS_LABEL,
  describeBudgetError,
  getBudget,
  listBudgetPlans,
  listBudgets,
  PAYER_LABEL,
  saveBudget,
  setBudgetStatus,
  type BudgetDetail,
  type BudgetInstallment,
  type BudgetInstallmentPayment,
  type BudgetItem,
  type BudgetListRow,
  type BudgetPayer,
  type BudgetPlan,
} from "@/lib/data/budgets";


const dataBR = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

export function BudgetsSection({
  patientId,
  moduleId,
}: {
  patientId: string;
  moduleId: string;
}) {
  const { clinic, canInModule } = usePrototypeStore();
  const podeVer = canInModule("orcamentos.ver", moduleId);
  const podeGerenciar = canInModule("orcamentos.gerenciar", moduleId);

  const [linhas, setLinhas] = useState<BudgetListRow[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [editando, setEditando] = useState<BudgetDetail | "novo" | null>(null);
  const [planos, setPlanos] = useState<BudgetPlan[]>([]);

  const carregar = useCallback(async () => {
    try {
      setErro(null);
      setLinhas(await listBudgets(patientId));
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    }
  }, [patientId]);

  useEffect(() => {
    if (!podeVer) return;
    void carregar();
  }, [carregar, podeVer]);

  useEffect(() => {
    if (!clinic || !podeGerenciar) return;
    void listBudgetPlans({ clinicId: clinic.id, moduleIds: [moduleId], onlyActive: true })
      .then(setPlanos)
      .catch(() => setPlanos([]));
  }, [clinic, moduleId, podeGerenciar]);

  if (!podeVer)
    return (
      <p className="text-sm text-muted-foreground">
        A sua conta não tem permissão para ver orçamentos neste módulo.
      </p>
    );

  if (editando)
    return (
      <BudgetForm
        patientId={patientId}
        moduleId={moduleId}
        planos={planos}
        budget={editando === "novo" ? null : editando}
        onClose={() => setEditando(null)}
        onSaved={(id) => {
          setEditando(null);
          void carregar();
          setAberto(id);
        }}
      />
    );

  if (aberto)
    return (
      <BudgetDetailView
        budgetId={aberto}
        onClose={() => {
          setAberto(null);
          void carregar();
        }}
        onEdit={(b) => setEditando(b)}
      />
    );


  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Orçamentos</h3>
        {podeGerenciar ? (
          <Button size="sm" onClick={() => setEditando("novo")}>
            Novo orçamento
          </Button>
        ) : null}
      </div>

      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      {linhas === null ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : linhas.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum orçamento para este paciente ainda.
        </p>
      ) : (
        <ul className="space-y-2">
          {linhas.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => setAberto(b.id)}
                className="w-full rounded-md border border-border px-3 py-2 text-left text-sm hover:bg-accent"
              >
                <span className="font-medium">Orçamento nº {b.number}</span> ·{" "}
                {formatBRL(b.totalCents)}{" "}
                <Badge variant="outline" className="ml-1">
                  {BUDGET_STATUS_LABEL[b.status]}
                </Badge>
                <span className="block text-xs text-muted-foreground">
                  {PAYER_LABEL[b.payer]}
                  {b.planName ? ` · ${b.planName}` : ""} · validade {dataBR(b.validUntil)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------- formulário -- */

function BudgetForm({
  patientId,
  moduleId,
  planos,
  budget,
  onClose,
  onSaved,
}: {
  patientId: string;
  moduleId: string;
  planos: BudgetPlan[];
  budget: BudgetDetail | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [payer, setPayer] = useState<BudgetPayer>(budget?.payer ?? "paciente");
  const [planId, setPlanId] = useState<string>(budget?.planId ?? "");
  const [validUntil, setValidUntil] = useState(budget?.validUntil ?? "");
  const [notes, setNotes] = useState(budget?.notes ?? "");
  const [desconto, setDesconto] = useState(moneyInput(budget?.discountCents ?? 0));
  const [itens, setItens] = useState<{ description: string; quantity: string; unit: string }[]>(
    budget?.items.length
      ? budget.items.map((i) => ({
          description: i.description,
          quantity: String(i.quantity),
          unit: moneyInput(i.unitCents),
        }))
      : [{ description: "", quantity: "1", unit: "0,00" }],
  );
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const moduloId = budget?.moduleId ?? moduleId;

  const bruto = useMemo(
    () =>
      itens.reduce((s, i) => {
        const q = Number(i.quantity);
        const u = parseMoney(i.unit);
        return s + (Number.isInteger(q) && q > 0 && u !== null ? q * u : 0);
      }, 0),
    [itens],
  );
  const descontoCents = parseMoney(desconto) ?? 0;
  const total = Math.max(bruto - descontoCents, 0);

  async function salvar() {
    setErro(null);
    const preparados: BudgetItem[] = [];
    for (const i of itens) {
      const q = Number(i.quantity);
      const u = parseMoney(i.unit);
      if (!i.description.trim()) return setErro("Informe a descrição de cada item.");
      if (!Number.isInteger(q) || q <= 0) return setErro("A quantidade deve ser um número inteiro maior que zero.");
      if (u === null) return setErro("Valor unitário inválido.");
      preparados.push({ description: i.description.trim(), quantity: q, unitCents: u });
    }
    if (descontoCents > bruto) return setErro("O desconto não pode ser maior que o total dos itens.");
    if (payer !== "paciente" && !planId) return setErro("Escolha o plano ou convênio.");

    setSalvando(true);
    try {
      const id = await saveBudget({
        patientId,
        payer,
        items: preparados,
        planId: payer === "paciente" ? null : planId,
        validUntil: validUntil || null,
        notes: notes.trim() || null,
        discountCents: descontoCents,
        id: budget?.id ?? null,
        requestId: budget ? null : requestId,
      });
      onSaved(id);
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    } finally {
      setSalvando(false);
    }
  }

  const planosModulo = planos.filter((p) => p.moduleId === moduloId);

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium">
        {budget ? `Editar orçamento nº ${budget.number}` : "Novo orçamento"}
      </h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="o_pag">Quem paga</Label>
          <Select value={payer} onValueChange={(v) => setPayer(v as BudgetPayer)}>
            <SelectTrigger id="o_pag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="paciente">Paciente</SelectItem>
              <SelectItem value="convenio">Convênio</SelectItem>
              <SelectItem value="ambos">Paciente e convênio</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="o_plano">Plano ou convênio</Label>
          <Select
            value={planId}
            onValueChange={setPlanId}
            disabled={payer === "paciente" || planosModulo.length === 0}
          >
            <SelectTrigger id="o_plano">
              <SelectValue placeholder={planosModulo.length ? "Escolher" : "Nenhum plano cadastrado"} />
            </SelectTrigger>
            <SelectContent>
              {planosModulo.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="o_val">Validade (opcional)</Label>
          <Input id="o_val" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="o_desc">Desconto geral (R$)</Label>
          <Input id="o_desc" inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Itens</Label>
        {itens.map((i, idx) => (
          <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_5rem_7rem_2.5rem]">
            <Input
              aria-label={`Descrição do item ${idx + 1}`}
              value={i.description}
              onChange={(e) =>
                setItens((a) => a.map((x, k) => (k === idx ? { ...x, description: e.target.value } : x)))
              }
              placeholder="Descrição"
            />
            <Input
              aria-label={`Quantidade do item ${idx + 1}`}
              inputMode="numeric"
              value={i.quantity}
              onChange={(e) =>
                setItens((a) => a.map((x, k) => (k === idx ? { ...x, quantity: e.target.value } : x)))
              }
            />
            <Input
              aria-label={`Valor unitário do item ${idx + 1}`}
              inputMode="decimal"
              value={i.unit}
              onChange={(e) => setItens((a) => a.map((x, k) => (k === idx ? { ...x, unit: e.target.value } : x)))}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={`Remover item ${idx + 1}`}
              disabled={itens.length <= 1}
              onClick={() => setItens((a) => a.filter((_, k) => k !== idx))}
            >
              ×
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setItens((a) => [...a, { description: "", quantity: "1", unit: "0,00" }])}
        >
          Adicionar item
        </Button>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="o_obs">Observação</Label>
        <Textarea id="o_obs" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
      </div>

      <p className="text-sm">
        Total dos itens {formatBRL(bruto)} · desconto {formatBRL(descontoCents)} ·{" "}
        <span className="font-medium">total {formatBRL(total)}</span>
      </p>

      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      <div className="flex gap-2">
        <Button size="sm" disabled={salvando} onClick={() => void salvar()}>
          {salvando ? "Salvando…" : "Salvar"}
        </Button>
        <Button size="sm" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- detalhe -- */

function BudgetDetailView({
  budgetId,
  onClose,
  onEdit,
}: {
  budgetId: string;
  onClose: () => void;
  onEdit: (b: BudgetDetail) => void;
}) {
  const { canInModule } = usePrototypeStore();
  const [b, setB] = useState<BudgetDetail | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [acao, setAcao] = useState<"recusar" | "cancelar" | "aprovar" | null>(null);
  const [parcelas, setParcelas] = useState("1");
  const [primeira, setPrimeira] = useState(() => new Date().toISOString().slice(0, 10));
  const [ocupado, setOcupado] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  const carregar = useCallback(async () => {
    try {
      setErro(null);
      setB(await getBudget(budgetId));
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    }
  }, [budgetId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!b)
    return (
      <div className="space-y-2">
        {erro ? <p className="text-sm text-destructive">{erro}</p> : <p className="text-sm text-muted-foreground">Carregando…</p>}
        <Button size="sm" variant="outline" onClick={onClose}>
          Voltar
        </Button>
      </div>
    );

  const podeGerenciar = canInModule("orcamentos.gerenciar", b.moduleId);
  const podeAprovar = canInModule("orcamentos.aprovar", b.moduleId);
  const podeCancelar = canInModule("orcamentos.cancelar", b.moduleId);
  const editavel = b.status === "rascunho" || b.status === "enviado";

  async function executar(fn: () => Promise<unknown>) {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      setMotivo("");
      setAcao(null);
      setRequestId(crypto.randomUUID());
      await carregar();
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">
          Orçamento nº {b.number}{" "}
          <Badge variant="outline" className="ml-1">
            {BUDGET_STATUS_LABEL[b.status]}
          </Badge>
        </h3>
        <Button size="sm" variant="outline" onClick={onClose}>
          Voltar
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        {PAYER_LABEL[b.payer]}
        {b.planName ? ` · ${b.planName}` : ""} · validade {dataBR(b.validUntil)}
      </p>

      <ul className="space-y-1 text-sm">
        {b.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3 border-b border-border pb-1">
            <span>
              {i.description} · {i.quantity} × {formatBRL(i.unitCents)}
            </span>
            <span>{formatBRL(i.subtotalCents)}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        Itens {formatBRL(b.grossCents)} · desconto {formatBRL(b.discountCents)} ·{" "}
        <span className="font-medium">total {formatBRL(b.totalCents)}</span>
      </p>
      {b.notes ? <p className="text-sm text-muted-foreground">Observação: {b.notes}</p> : null}
      {b.rejectReason ? <p className="text-sm text-muted-foreground">Motivo da recusa: {b.rejectReason}</p> : null}
      {b.cancelReason ? <p className="text-sm text-muted-foreground">Motivo do cancelamento: {b.cancelReason}</p> : null}

      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      <div className="flex flex-wrap gap-2">
        {editavel && podeGerenciar ? (
          <Button size="sm" variant="outline" onClick={() => onEdit(b)}>
            Editar
          </Button>
        ) : null}
        {b.status === "rascunho" && podeGerenciar ? (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => void executar(() => setBudgetStatus(b.id, "enviado"))}>
            Marcar como enviado
          </Button>
        ) : null}
        {b.status === "enviado" && podeGerenciar ? (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => void executar(() => setBudgetStatus(b.id, "rascunho"))}>
            Voltar para rascunho
          </Button>
        ) : null}
        {editavel && podeAprovar ? (
          <Button size="sm" disabled={ocupado} onClick={() => setAcao("aprovar")}>
            Aprovar
          </Button>
        ) : null}
        {editavel && podeGerenciar ? (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => setAcao("recusar")}>
            Recusar
          </Button>
        ) : null}
        {b.status !== "cancelado" && podeCancelar ? (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => setAcao("cancelar")}>
            Cancelar orçamento
          </Button>
        ) : null}
      </div>

      {acao === "aprovar" ? (
        <div className="space-y-2 rounded-md border border-border p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="a_prim">Primeira parcela</Label>
              <Input id="a_prim" type="date" value={primeira} onChange={(e) => setPrimeira(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="a_par">Parcelas (1 a 24)</Label>
              <Input id="a_par" inputMode="numeric" value={parcelas} onChange={(e) => setParcelas(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            A aprovação cria uma cobrança por parcela, que aparece no financeiro e nos indicadores uma única vez.
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={ocupado}
              onClick={() => {
                const n = Number(parcelas);
                if (!Number.isInteger(n) || n < 1 || n > 24)
                  return setErro("Informe um número inteiro de parcelas, de 1 a 24.");
                if (!primeira) return setErro("Informe a data da primeira parcela.");
                if (b.totalCents > 0 && n > b.totalCents)
                  return setErro(
                    `Parcelas demais para ${formatBRL(b.totalCents)}: com ${n} parcelas alguma ficaria sem valor.`,
                  );
                void executar(() =>
                  approveBudget({
                    id: b.id,
                    firstDue: primeira,
                    installments: n,
                    requestId,
                  }),
                );
              }}
            >
              Confirmar aprovação
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAcao(null)}>
              Voltar
            </Button>
          </div>
        </div>
      ) : null}


      {acao === "recusar" || acao === "cancelar" ? (
        <div className="space-y-2 rounded-md border border-border p-3">
          <Label htmlFor="a_mot">Motivo</Label>
          <Textarea id="a_mot" rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={ocupado || !motivo.trim()}
              onClick={() =>
                void executar(() =>
                  setBudgetStatus(b.id, acao === "recusar" ? "recusado" : "cancelado", motivo.trim()),
                )
              }
            >
              Confirmar
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAcao(null)}>
              Voltar
            </Button>
          </div>
        </div>
      ) : null}

      {b.installments.length > 0 ? (
        <div className="space-y-2">
          <h4 className="text-sm font-medium">Parcelas</h4>
          {b.installments.map((p) => (
            <InstallmentRow key={p.id} moduleId={b.moduleId} installment={p} onDone={() => void carregar()} />
          ))}
        </div>
      ) : null}

      {b.events.length > 0 ? (
        <div className="space-y-1">
          <h4 className="text-sm font-medium">Histórico</h4>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {b.events.map((e, i) => (
              <li key={i}>
                {new Date(e.createdAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} ·{" "}
                {e.action.replace(/_/g, " ")}
                {e.detail ? ` · ${e.detail}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function InstallmentRow({
  moduleId,
  installment,
  onDone,
}: {
  moduleId: string;
  installment: BudgetInstallment;
  onDone: () => void;
}) {

  const { canInModule } = usePrototypeStore();
  const podeReceber = canInModule("financeiro.receber", moduleId);
  const saldo = installment.amountCents - installment.receivedCents;
  const [abrir, setAbrir] = useState(false);
  const [valor, setValor] = useState(moneyInput(Math.max(saldo, 0)));
  const [metodo, setMetodo] = useState<PaymentMethod>("pix");
  const [dia, setDia] = useState(() => new Date().toISOString().slice(0, 10));
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  async function receber() {
    const cents = parseMoney(valor);
    if (cents === null || cents <= 0) return setErro("Valor inválido.");
    if (!installment.chargeId) return setErro("Parcela sem cobrança.");
    setOcupado(true);
    setErro(null);
    try {
      await registerPayment({
        chargeId: installment.chargeId,
        amountCents: cents,
        paidOn: dia,
        method: metodo,
        requestId,
      });
      setRequestId(crypto.randomUUID());
      setAbrir(false);
      onDone();
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="rounded-md border border-border px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Parcela {installment.number} · vence {dataBR(installment.dueDate)} ·{" "}
          {formatBRL(installment.amountCents)}
          <span className="block text-xs text-muted-foreground">
            Recebido {formatBRL(installment.receivedCents)} · saldo {formatBRL(Math.max(saldo, 0))}
            {installment.chargeStatus === "cancelada" ? " · cobrança cancelada" : ""}
          </span>
        </span>
        {podeReceber && saldo > 0 && installment.chargeStatus === "ativa" ? (
          <Button size="sm" variant="outline" onClick={() => setAbrir((v) => !v)}>
            Registrar recebimento
          </Button>
        ) : null}
      </div>

      {abrir ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor={`v_${installment.id}`}>Valor (R$)</Label>
            <Input id={`v_${installment.id}`} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`d_${installment.id}`}>Data</Label>
            <Input id={`d_${installment.id}`} type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`m_${installment.id}`}>Forma</Label>
            <Select value={metodo} onValueChange={(v) => setMetodo(v as PaymentMethod)}>
              <SelectTrigger id={`m_${installment.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-3">
            {erro ? <p className="mb-2 text-sm text-destructive">{erro}</p> : null}
            <Button size="sm" disabled={ocupado} onClick={() => void receber()}>
              {ocupado ? "Registrando…" : "Confirmar recebimento"}
            </Button>
          </div>
        </div>
      ) : null}

      {installment.payments.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {installment.payments.map((p) => (
            <PaymentRow key={p.id} moduleId={moduleId} payment={p} onDone={onDone} />
          ))}
        </ul>
      ) : null}
    </div>
  );

}

/** Recebimento de uma parcela, com estorno pela RPC canônica (sem cópia de valores). */
function PaymentRow({
  moduleId,
  payment,
  onDone,
}: {
  moduleId: string;
  payment: BudgetInstallmentPayment;
  onDone: () => void;
}) {
  const { canInModule } = usePrototypeStore();
  const podeEstornar = canInModule("financeiro.estornar", moduleId);
  const disponivel = payment.amountCents - payment.refundedCents;
  const [abrir, setAbrir] = useState(false);
  const [valor, setValor] = useState(moneyInput(Math.max(disponivel, 0)));
  const [motivo, setMotivo] = useState("");
  const [dia, setDia] = useState(() => new Date().toISOString().slice(0, 10));
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  async function estornar() {
    const cents = parseMoney(valor);
    if (cents === null || cents <= 0) return setErro("Valor inválido.");
    if (cents > disponivel) return setErro("O estorno não pode ser maior que o valor disponível.");
    if (!motivo.trim()) return setErro("Informe o motivo do estorno.");
    setOcupado(true);
    setErro(null);
    try {
      await refundPayment({
        paymentId: payment.id,
        amountCents: cents,
        reason: motivo.trim(),
        refundedOn: dia,
        requestId,
      });
      setRequestId(crypto.randomUUID());
      setMotivo("");
      setAbrir(false);
      onDone();
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <li className="rounded-md bg-muted/40 px-2 py-1 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Recebido {formatBRL(payment.amountCents)} em {dataBR(payment.paidOn)} ·{" "}
          {methodLabel(payment.method)}
          {payment.refundedCents > 0 ? ` · estornado ${formatBRL(payment.refundedCents)}` : ""}
        </span>
        {podeEstornar && disponivel > 0 ? (
          <Button size="sm" variant="ghost" onClick={() => setAbrir((v) => !v)}>
            Estornar
          </Button>
        ) : null}
      </div>

      {payment.refunds.length > 0 ? (
        <ul className="mt-1 space-y-0.5 text-muted-foreground">
          {payment.refunds.map((r) => (
            <li key={r.id}>
              Estorno de {formatBRL(r.amountCents)} em {dataBR(r.refundedOn)} · {r.reason}
            </li>
          ))}
        </ul>
      ) : null}

      {abrir ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor={`ev_${payment.id}`}>Valor (R$)</Label>
            <Input id={`ev_${payment.id}`} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ed_${payment.id}`}>Data</Label>
            <Input id={`ed_${payment.id}`} type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`em_${payment.id}`}>Motivo</Label>
            <Input id={`em_${payment.id}`} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
          <div className="sm:col-span-3">
            {erro ? <p className="mb-2 text-sm text-destructive">{erro}</p> : null}
            <Button size="sm" disabled={ocupado} onClick={() => void estornar()}>
              {ocupado ? "Estornando…" : "Confirmar estorno"}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
