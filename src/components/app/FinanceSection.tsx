/**
 * Etapa 3B — seção "Pagamento" dentro do painel do atendimento.
 * Registro manual de valores recebidos: não processa pagamento, não guarda
 * dados de cartão e não transfere dinheiro.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import { dayISO, getPatient, instantToZoned, type Appointment } from "@/lib/data/agenda";
import {
  cancelCharge,
  chargeSituation,
  describeFinanceError,
  formatBRL,
  getAppointmentFinance,
  methodLabel,
  moneyInput,
  parseMoney,
  PAYMENT_METHODS,
  refundPayment,
  registerPayments,
  saveCharge,
  type AppointmentFinance,
  type ChargePayer,
  type PaymentMethod,
} from "@/lib/data/finance";
import { listPatientPlans, type PatientPlan } from "@/lib/data/patient-plans";
import { AuditTrail } from "@/components/app/AuditTrail";


function dataBR(iso: string): string {
  return iso.slice(0, 10).split("-").reverse().join("/");
}

export function FinanceSection({
  appointment,
  onChanged,
}: {
  appointment: Appointment;
  onChanged?: (() => void) | undefined;
}) {
  const { canInModule } = usePrototypeStore();
  const modulo = appointment.moduleId;

  const podeVer = canInModule("financeiro.atendimento_ver", modulo);
  const podeGerenciar = canInModule("financeiro.cobranca_gerenciar", modulo);
  const podeReceber = canInModule("financeiro.receber", modulo);
  const podeEstornar = canInModule("financeiro.estornar", modulo);
  const podeCancelarCobranca = canInModule("financeiro.cobranca_cancelar", modulo);

  const [dados, setDados] = useState<AppointmentFinance | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Cobrança
  const [editandoValor, setEditandoValor] = useState(false);
  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("");
  const [vencimento, setVencimento] = useState(instantToZoned(appointment.startsAt).day);
  const [payer, setPayer] = useState<ChargePayer>("particular");
  const [planoPacienteId, setPlanoPacienteId] = useState("");
  const [planoEsperado, setPlanoEsperado] = useState("0,00");
  const [planosPaciente, setPlanosPaciente] = useState<PatientPlan[] | null>(null);

  // Recebimento (uma operação pode ter várias formas)
  const [recebendo, setRecebendo] = useState(false);
  const [recData, setRecData] = useState(dayISO(new Date()));
  const [linhas, setLinhas] = useState<{ metodo: PaymentMethod; valor: string }[]>([
    { metodo: "pix", valor: "" },
  ]);
  const [recObs, setRecObs] = useState("");
  const recRequest = useRef<string>(crypto.randomUUID());


  // Estorno
  const [estornando, setEstornando] = useState<string | null>(null);
  const [estValor, setEstValor] = useState("");
  const [estMotivo, setEstMotivo] = useState("");
  const estRequest = useRef<string>(crypto.randomUUID());

  // Cancelamento da cobrança
  const [cancelandoCobranca, setCancelandoCobranca] = useState(false);
  const [motivoCobranca, setMotivoCobranca] = useState("");

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await getAppointmentFinance(appointment.id);
      setDados(r);
      setErro(null);
    } catch (e) {
      setErro(describeFinanceError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
  }, [appointment.id]);

  useEffect(() => {
    if (podeVer) void carregar();
    else setCarregando(false);
  }, [podeVer, carregar]);

  const charge = dados?.charge ?? null;
  const situacao = useMemo(() => chargeSituation(charge), [charge]);
  const pagamentos = dados?.payments ?? [];

  // Planos ativos do paciente, carregados só quando a cobrança está sendo editada.
  useEffect(() => {
    if (!editandoValor || planosPaciente !== null) return;
    void listPatientPlans(appointment.patientId, true)
      .then(setPlanosPaciente)
      .catch(() => setPlanosPaciente([]));
  }, [editandoValor, planosPaciente, appointment.patientId]);

  const totalCobranca = parseMoney(valor);
  const esperadoPlano = payer === "convenio" ? parseMoney(planoEsperado) : 0;
  const coparticipacao =
    totalCobranca !== null && esperadoPlano !== null ? totalCobranca - esperadoPlano : null;

  const linhasCentavos = linhas.map((l) => parseMoney(l.valor));
  const subtotalOperacao = linhasCentavos.reduce<number>((s, c) => s + (c ?? 0), 0);
  const linhasValidas =
    linhas.length > 0 && linhasCentavos.every((c) => c !== null && c > 0) && subtotalOperacao > 0;
  const saldoDepois = situacao.pendingCents - subtotalOperacao;


  async function executar(fn: () => Promise<void>, sucesso: string) {
    if (busy) return;
    setBusy(true);
    setErro(null);
    try {
      await fn();
      toast.success(sucesso);
      await carregar();
      onChanged?.();
    } catch (e) {
      setErro(describeFinanceError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  if (!podeVer) return null;

  return (
    <section className="space-y-4 border-t border-border pt-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Pagamento</h3>
        <Badge variant="outline">{situacao.label}</Badge>
      </div>

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : (
        <>
          <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm shadow-panel">
            {charge ? (
              <>
                <p>
                  Valor do atendimento: <strong>{formatBRL(charge.amountCents)}</strong>
                </p>
                <p className="text-muted-foreground">
                  Responsável pelo pagamento:{" "}
                  {charge.payer === "convenio"
                    ? `Convênio/plano — ${charge.planOperator ? `${charge.planOperator} · ` : ""}${charge.planName ?? "—"}`
                    : "Particular"}
                </p>
                {charge.payer === "convenio" ? (
                  <>
                    <p className="text-muted-foreground">
                      Valor esperado do plano: {formatBRL(charge.planExpectedCents)} · Coparticipação
                      do paciente: {formatBRL(charge.payableCents)}
                    </p>
                    <p className="text-muted-foreground">
                      Situação do convênio: Aguardando faturamento (não entra no caixa).
                    </p>
                  </>
                ) : null}
                <p className="mt-2 text-primary">Recebido líquido: <strong>{formatBRL(charge.receivedCents)}</strong></p>

                <p className="text-warning-foreground">Saldo pendente: <strong>{formatBRL(situacao.pendingCents)}</strong></p>
                <p className="mt-1 text-muted-foreground">{situacao.detail}</p>
                {charge.description ? (
                  <p className="text-muted-foreground">Descrição: {charge.description}</p>
                ) : null}
                <p className="text-muted-foreground">Vencimento: {dataBR(charge.dueDate)}</p>
                {charge.cancelReason ? (
                  <p className="text-muted-foreground">Motivo do cancelamento: {charge.cancelReason}</p>
                ) : null}
                <div className="mt-2">
                  <AuditTrail entity="charge" entityId={charge.id} refreshKey={dados} />
                </div>
              </>
            ) : (
              <p className="text-muted-foreground">
                Valor ainda não definido. Nenhuma cobrança foi criada para este atendimento.
              </p>
            )}
          </div>

          {appointment.status === "cancelado" && charge && charge.status === "ativa" ? (
            <p className="rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
              O agendamento foi cancelado, mas a cobrança continua ativa: resolva o financeiro
              recebendo, cancelando a cobrança ou estornando o que já entrou.
            </p>
          ) : null}

          {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

          {/* ---------------------------------------------------- definir valor -- */}
          {podeGerenciar && (!charge || charge.status === "ativa") ? (
            editandoValor ? (
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-panel">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="fin_valor">Valor (R$)</Label>
                    <Input
                      id="fin_valor"
                      inputMode="decimal"
                      value={valor}
                      onChange={(e) => setValor(e.target.value)}
                      placeholder="0,00"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fin_venc">Vencimento</Label>
                    <Input
                      id="fin_venc"
                      type="date"
                      value={vencimento}
                      onChange={(e) => setVencimento(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fin_desc">Descrição curta (opcional)</Label>
                  <Input id="fin_desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="fin_payer">Responsável pelo pagamento</Label>
                  <Select value={payer} onValueChange={(v) => setPayer(v as ChargePayer)}>
                    <SelectTrigger id="fin_payer">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="particular">Particular</SelectItem>
                      <SelectItem value="convenio">Convênio/plano de saúde</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {payer === "convenio" ? (
                  planosPaciente === null ? (
                    <p className="text-xs text-muted-foreground">Carregando planos do paciente…</p>
                  ) : planosPaciente.length === 0 ? (
                    <p className="text-xs text-destructive">
                      Este paciente não tem plano ativo vinculado. Vincule na ficha do paciente, aba
                      Convênios.
                    </p>
                  ) : (
                    <div className="space-y-3 rounded-lg border border-border p-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="fin_plano">Plano do paciente</Label>
                        <Select value={planoPacienteId} onValueChange={setPlanoPacienteId}>
                          <SelectTrigger id="fin_plano">
                            <SelectValue placeholder="Escolha o plano" />
                          </SelectTrigger>
                          <SelectContent>
                            {planosPaciente.map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.operator ? `${p.operator} · ${p.planName}` : p.planName}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="fin_esperado">Valor esperado do plano (R$)</Label>
                        <Input
                          id="fin_esperado"
                          inputMode="decimal"
                          value={planoEsperado}
                          onChange={(e) => setPlanoEsperado(e.target.value)}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Coparticipação do paciente:{" "}
                        <strong>
                          {coparticipacao !== null && coparticipacao >= 0
                            ? formatBRL(coparticipacao)
                            : "—"}
                        </strong>
                        . O valor esperado do plano fica “Aguardando faturamento” e não entra no
                        caixa.
                      </p>
                    </div>
                  )
                ) : null}

                <p className="text-xs text-muted-foreground">
                  Valor zero significa “Sem cobrança” — inclusive retorno gratuito.
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      const cents = parseMoney(valor);
                      if (cents === null) return setErro("Informe um valor válido, por exemplo 200,00.");
                      if (payer === "convenio") {
                        if (!planoPacienteId) return setErro("Escolha o plano do paciente.");
                        if (esperadoPlano === null)
                          return setErro("Informe o valor esperado do plano.");
                        if (esperadoPlano > cents)
                          return setErro(
                            "O valor esperado do plano não pode ultrapassar o valor do atendimento.",
                          );
                      }
                      void executar(
                        () =>
                          saveCharge({
                            appointmentId: appointment.id,
                            amountCents: cents,
                            description: descricao,
                            dueDate: vencimento,
                            payer,
                            patientPlanId: payer === "convenio" ? planoPacienteId : null,
                            planExpectedCents: esperadoPlano ?? 0,
                          }).then(() => {
                            setEditandoValor(false);
                          }),
                        "Cobrança salva",
                      );
                    }}
                  >
                    {busy ? "Salvando…" : "Salvar cobrança"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditandoValor(false)}>
                    Voltar
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setValor(charge ? moneyInput(charge.amountCents) : "");
                  setDescricao(charge?.description ?? "");
                  setVencimento(charge?.dueDate ?? instantToZoned(appointment.startsAt).day);
                  setPayer(charge?.payer ?? "particular");
                  setPlanoPacienteId(charge?.patientPlanId ?? "");
                  setPlanoEsperado(moneyInput(charge?.planExpectedCents ?? 0));
                  setEditandoValor(true);
                  if (!charge) {
                    // Pré-seleciona o responsável cadastrado no paciente; pode ser alterado nesta cobrança.
                    void Promise.all([
                      getPatient(appointment.patientId),
                      listPatientPlans(appointment.patientId, true),
                    ])
                      .then(([pac, planos]) => {
                        setPlanosPaciente(planos);
                        const ativos = planos.filter((x) => x.planActive);
                        const vinculo =
                          ativos.find((x) => x.planId === pac?.preferredPlanId) ??
                          (pac?.payerType === "particular" ? undefined : ativos[0]);
                        if (vinculo && pac?.payerType !== "particular") {
                          setPayer("convenio");
                          setPlanoPacienteId(vinculo.id);
                        }
                      })
                      .catch(() => undefined);
                  }
                }}
              >
                {charge ? "Editar cobrança" : "Definir valor"}
              </Button>
            )

          ) : null}

          {/* ------------------------------------------------------- recebimento -- */}
          {charge && charge.status === "ativa" && podeReceber && situacao.pendingCents > 0 ? (
            recebendo ? (
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-panel">
                <div className="space-y-1.5">
                  <Label htmlFor="rec_data">Data</Label>
                  <Input
                    id="rec_data"
                    type="date"
                    value={recData}
                    onChange={(e) => setRecData(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Formas de pagamento</Label>
                  {linhas.map((l, i) => (
                    <div key={i} className="flex flex-wrap items-end gap-2">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <Select
                          value={l.metodo}
                          onValueChange={(v) =>
                            setLinhas((prev) =>
                              prev.map((x, j) =>
                                j === i ? { ...x, metodo: v as PaymentMethod } : x,
                              ),
                            )
                          }
                        >
                          <SelectTrigger aria-label={`Forma de pagamento ${i + 1}`}>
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
                      <Input
                        aria-label={`Valor da forma ${i + 1}`}
                        className="w-32"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={l.valor}
                        onChange={(e) =>
                          setLinhas((prev) =>
                            prev.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)),
                          )
                        }
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={linhas.length === 1}
                        onClick={() => setLinhas((prev) => prev.filter((_, j) => j !== i))}
                      >
                        Remover
                      </Button>
                    </div>
                  ))}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setLinhas((prev) => [...prev, { metodo: "pix", valor: "" }])}
                  >
                    Adicionar forma
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Total desta operação: <strong>{formatBRL(subtotalOperacao)}</strong> · Saldo após
                    registrar: <strong>{formatBRL(Math.max(saldoDepois, 0))}</strong>
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rec_obs">Observação (opcional)</Label>
                  <Textarea id="rec_obs" rows={2} value={recObs} onChange={(e) => setRecObs(e.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Registro manual do valor recebido. O sistema não processa pagamento nem guarda
                  dados de cartão.
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={busy || !linhasValidas}
                    onClick={() => {
                      if (!linhasValidas)
                        return setErro("Informe um valor maior que zero em cada forma.");
                      if (subtotalOperacao > situacao.pendingCents)
                        return setErro("O total das formas ultrapassa o saldo pendente.");
                      void executar(
                        () =>
                          registerPayments({
                            chargeId: charge.id,
                            paidOn: recData,
                            lines: linhas.map((l, i) => ({
                              method: l.metodo,
                              amountCents: linhasCentavos[i] as number,
                            })),
                            notes: recObs,
                            requestId: recRequest.current,
                          }).then(() => {
                            recRequest.current = crypto.randomUUID();
                            setRecebendo(false);
                            setRecObs("");
                            setLinhas([{ metodo: "pix", valor: "" }]);
                          }),
                        "Recebimento registrado",
                      );
                    }}
                  >
                    {busy ? "Registrando…" : "Confirmar recebimento"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRecebendo(false)}>
                    Voltar
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                size="sm"
                onClick={() => {
                  setLinhas([{ metodo: "pix", valor: moneyInput(situacao.pendingCents) }]);
                  setRecData(dayISO(new Date()));
                  recRequest.current = crypto.randomUUID();
                  setRecebendo(true);
                }}
              >
                Registrar recebimento
              </Button>
            )

          ) : null}

          {/* -------------------------------------------------- cancelar cobrança -- */}
          {charge && charge.status === "ativa" && podeCancelarCobranca ? (
            cancelandoCobranca ? (
              <div className="space-y-3 rounded-xl border border-destructive/25 bg-destructive/5 p-4">
                <Label htmlFor="fin_cancel">Motivo do cancelamento da cobrança</Label>
                <Textarea
                  id="fin_cancel"
                  rows={2}
                  value={motivoCobranca}
                  onChange={(e) => setMotivoCobranca(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Elimina o saldo a cobrar e preserva o histórico e os recebimentos. Se ainda houver
                  dinheiro recebido, a situação fica como “Devolução pendente” até o estorno.
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => {
                      if (!motivoCobranca.trim()) return setErro("Informe o motivo do cancelamento.");
                      void executar(
                        () =>
                          cancelCharge(charge.id, motivoCobranca).then(() => {
                            setCancelandoCobranca(false);
                          }),
                        "Cobrança cancelada",
                      );
                    }}
                  >
                    Confirmar cancelamento da cobrança
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setCancelandoCobranca(false)}>
                    Voltar
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setCancelandoCobranca(true)}>
                Cancelar cobrança
              </Button>
            )
          ) : null}

          {/* ---------------------------------------------------------- histórico -- */}
          {pagamentos.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">Histórico de recebimentos</p>
              <ul className="space-y-2">
                {pagamentos.map((p) => {
                  const disponivel = p.amountCents - p.refundedCents;
                  return (
                    <li key={p.id} className="rounded-xl border border-border bg-card p-3 text-xs shadow-panel">
                      <p className="text-sm">
                        {formatBRL(p.amountCents)} · {methodLabel(p.method)} · {dataBR(p.paidOn)}
                      </p>
                      <p className="text-muted-foreground">
                        Registrado por {p.actorEmail ?? "—"} em {dataBR(p.createdAt)}
                      </p>
                      {p.notes ? <p className="text-muted-foreground">{p.notes}</p> : null}
                      {p.refunds.map((r) => (
                        <p key={r.id} className="text-muted-foreground">
                          Estorno de {formatBRL(r.amountCents)} em {dataBR(r.refundedOn)} — {r.reason}
                          {r.actorEmail ? ` (${r.actorEmail})` : ""}
                        </p>
                      ))}

                      {podeEstornar && disponivel > 0 ? (
                        estornando === p.id ? (
                          <div className="mt-2 space-y-2 rounded-md border border-border p-2">
                            <Label htmlFor={`est_${p.id}`}>Valor a estornar (R$)</Label>
                            <Input
                              id={`est_${p.id}`}
                              inputMode="decimal"
                              value={estValor}
                              onChange={(e) => setEstValor(e.target.value)}
                            />
                            <Label htmlFor={`estm_${p.id}`}>Motivo</Label>
                            <Textarea
                              id={`estm_${p.id}`}
                              rows={2}
                              value={estMotivo}
                              onChange={(e) => setEstMotivo(e.target.value)}
                            />
                            <p className="text-muted-foreground">
                              Registro de devolução já realizada fora do sistema. Nenhum valor é
                              transferido automaticamente. O lançamento original é preservado.
                            </p>
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={busy}
                                onClick={() => {
                                  const cents = parseMoney(estValor);
                                  if (cents === null || cents <= 0)
                                    return setErro("Informe um valor válido maior que zero.");
                                  if (!estMotivo.trim()) return setErro("Informe o motivo do estorno.");
                                  void executar(
                                    () =>
                                      refundPayment({
                                        paymentId: p.id,
                                        amountCents: cents,
                                        reason: estMotivo,
                                        refundedOn: dayISO(new Date()),
                                        requestId: estRequest.current,
                                      }).then(() => {
                                        estRequest.current = crypto.randomUUID();
                                        setEstornando(null);
                                        setEstMotivo("");
                                      }),
                                    "Estorno registrado",
                                  );
                                }}
                              >
                                Confirmar estorno
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setEstornando(null)}>
                                Voltar
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-2"
                            onClick={() => {
                              setEstornando(p.id);
                              setEstValor(moneyInput(disponivel));
                              setEstMotivo("");
                              estRequest.current = crypto.randomUUID();
                            }}
                          >
                            Estornar
                          </Button>
                        )
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
