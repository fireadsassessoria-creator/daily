/** Autorizações (guias) do paciente: sessões liberadas, usadas, restantes e alertas. */
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { usePrototypeStore } from "@/lib/data/store";
import { listPatientPlans, type PatientPlan } from "@/lib/data/patient-plans";
import {
  authorizationAlert, listPatientAuthorizations, savePatientAuthorization, type PatientAuthorization,
} from "@/lib/data/authorizations";
import { formatBRL, moneyInput, parseMoney } from "@/lib/data/finance";

const dataBR = (d: string) => d.split("-").reverse().join("/");
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

interface ItemForm {
  id: string | null;
  specialtyId: string;
  total: string;
  prior: string;
  price: string;
  used: number;
}

const novoItem = (specialtyId = ""): ItemForm => ({ id: null, specialtyId, total: "", prior: "0", price: "", used: 0 });

interface Form {
  id: string | null;
  patientPlanId: string;
  number: string;
  validFrom: string;
  validUntil: string;
  emAndamento: boolean;
  items: ItemForm[];
  notes: string;
  status: "ativa" | "cancelada";
}

export function PatientAuthorizationsSection({ patientId, moduleId }: { patientId: string; moduleId: string }) {
  const { canInModule, specialties } = usePrototypeStore();
  const podeEditar = canInModule("pacientes.editar", moduleId) || canInModule("pacientes.criar", moduleId);
  const [lista, setLista] = useState<PatientAuthorization[] | null>(null);
  const [planos, setPlanos] = useState<PatientPlan[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [formErro, setFormErro] = useState<string | null>(null);
  const specs = specialties.filter((s) => s.moduleId === moduleId);
  const hoje = hojeSP();

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const [a, p] = await Promise.all([listPatientAuthorizations(patientId), listPatientPlans(patientId, true)]);
      setLista(a);
      setPlanos(p);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setLista([]);
    }
  }, [patientId]);

  useEffect(() => { void carregar(); }, [carregar]);

  function novo() {
    setFormErro(null);
    setForm({
      id: null, patientPlanId: planos[0]?.id ?? "", number: "", validFrom: hoje, validUntil: "",
      emAndamento: false, items: [novoItem()], notes: "", status: "ativa",
    });
  }

  function editar(a: PatientAuthorization) {
    setFormErro(null);
    setForm({
      id: a.id, patientPlanId: a.patientPlanId, number: a.number, validFrom: a.validFrom, validUntil: a.validUntil,
      emAndamento: a.priorUsedSessions > 0,
      items: a.items.map((i) => ({
        id: i.id, specialtyId: i.specialtyId ?? "", total: String(i.totalSessions), prior: String(i.priorUsedSessions),
        price: moneyInput(i.unitPriceCents), used: i.usedSessions - i.priorUsedSessions,
      })),
      notes: a.notes ?? "", status: a.status,
    });
  }

  const calc = (form?.items ?? []).map((i) => {
    const total = Number(i.total || 0);
    const prior = form?.emAndamento ? Number(i.prior || 0) : 0;
    const preco = parseMoney(i.price);
    return { total, prior, preco, subtotal: total * (preco ?? 0) };
  });
  const somaSessoes = calc.reduce((t, c) => t + c.total, 0);
  const somaPrior = calc.reduce((t, c) => t + c.prior, 0);
  const somaValor = calc.reduce((t, c) => t + c.subtotal, 0);

  function setItem(idx: number, patch: Partial<ItemForm>) {
    if (!form) return;
    setForm({ ...form, items: form.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
  }

  function toggleSpec(id: string, on: boolean) {
    if (!form) return;
    if (on) {
      const vazio = form.items.findIndex((i) => !i.specialtyId && !i.id);
      if (vazio >= 0 && form.items.length === 1) return setItem(vazio, { specialtyId: id });
      setForm({ ...form, items: [...form.items, novoItem(id)] });
    } else {
      const rest = form.items.filter((i) => i.specialtyId !== id);
      setForm({ ...form, items: rest.length ? rest : [novoItem()] });
    }
  }

  async function salvar() {
    if (!form) return;
    setFormErro(null);
    if (!form.patientPlanId) return setFormErro("Selecione o convênio do paciente.");
    if (!form.number.trim()) return setFormErro("Informe o número da autorização.");
    if (!form.validFrom || !form.validUntil) return setFormErro("Informe a vigência.");
    for (const c of calc) {
      if (!Number.isInteger(c.total) || c.total <= 0) return setFormErro("Informe as sessões liberadas de cada especialidade.");
      if (!Number.isInteger(c.prior) || c.prior < 0 || c.prior > c.total)
        return setFormErro("Sessões já realizadas devem estar entre 0 e o total liberado.");
      if (c.preco === null || c.preco < 0) return setFormErro("Informe o valor por sessão de cada especialidade.");
    }
    setSalvando(true);
    try {
      await savePatientAuthorization({
        id: form.id, patientPlanId: form.patientPlanId, number: form.number.trim(),
        validFrom: form.validFrom, validUntil: form.validUntil,
        items: form.items.map((it, i) => ({
          id: it.id, specialtyId: it.specialtyId || null, totalSessions: calc[i]!.total,
          priorUsedSessions: calc[i]!.prior, unitPriceCents: calc[i]!.preco ?? 0,
        })),
        notes: form.notes.trim() || null, status: form.status,
      });
      setForm(null);
      await carregar();
    } catch (e) {
      setFormErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="mt-4 space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Autorizações de sessões</h3>
          <p className="text-xs text-muted-foreground">Guias liberadas pelo convênio, com saldo de sessões.</p>
        </div>
        {podeEditar ? (
          <Button size="sm" onClick={novo} disabled={planos.length === 0}>Nova autorização</Button>
        ) : null}
      </div>
      {podeEditar && planos.length === 0 && lista !== null ? (
        <p className="text-xs text-muted-foreground">Vincule um convênio ativo ao paciente para cadastrar autorizações.</p>
      ) : null}
      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}
      {lista === null ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : lista.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma autorização cadastrada.</p>
      ) : (
        <ul className="space-y-2">
          {lista.map((a) => {
            const alerta = authorizationAlert(a, hoje);
            const pct = Math.min(100, Math.round((a.usedSessions / a.totalSessions) * 100));
            return (
              <li key={a.id} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      Guia nº {a.number} · {a.planName}

                    </p>
                    <p className="text-xs text-muted-foreground">
                      Vigência {dataBR(a.validFrom)} a {dataBR(a.validUntil)} · valor total {formatBRL(a.totalCents)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{a.status === "ativa" ? "Ativa" : "Cancelada"}</Badge>
                    {podeEditar ? <Button size="sm" variant="outline" onClick={() => editar(a)}>Editar</Button> : null}
                  </div>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded bg-muted" aria-hidden>
                  <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-xs tabular-nums">
                  {a.usedSessions} de {a.totalSessions} utilizadas
                  {(() => { const r = a.items.reduce((x, i) => x + i.reservedSessions + i.pendingSessions, 0); return <> · {r} reservadas · <strong>disponíveis {a.remainingSessions - r}</strong></>; })()}
                  {a.priorUsedSessions > 0 ? ` · ${a.priorUsedSessions} antes do sistema` : ""}
                  {` · ${a.invoicedSessions} com nota emitida`}
                </p>
                {a.items.length > 0 ? (
                  <ul className="mt-2 space-y-0.5 text-xs tabular-nums text-muted-foreground">
                    {a.items.map((i) => (
                      <li key={i.id}>
                        <span className="font-medium text-foreground">{i.specialtyName ?? "Sem especialidade"}</span>
                        {` · ${i.usedSessions}/${i.totalSessions} utilizadas · ${i.reservedSessions} reservadas${i.pendingSessions ? ` · ${i.pendingSessions} falta(s) pendente(s)` : ""} · disponíveis ${i.totalSessions - i.usedSessions - i.reservedSessions - i.pendingSessions} · ${formatBRL(i.unitPriceCents)}/sessão · ${formatBRL(i.totalSessions * i.unitPriceCents)}`}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {alerta ? (
                  <p className="mt-1 rounded bg-warning/15 px-2 py-1 text-xs text-warning-foreground">{alerta}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Editar autorização" : "Nova autorização"}</DialogTitle>
            <DialogDescription>Sessões de convênio são abatidas automaticamente ao lançar a cobrança do atendimento.</DialogDescription>
          </DialogHeader>
          {form ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="au_plano">Convênio</Label>
                <Select value={form.patientPlanId} onValueChange={(v) => setForm({ ...form, patientPlanId: v })} disabled={!!form.id}>
                  <SelectTrigger id="au_plano"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {planos.map((p) => <SelectItem key={p.id} value={p.id}>{p.planName}{p.cardNumber ? ` · ${p.cardNumber}` : ""}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="au_num">Número da autorização</Label>
                <Input id="au_num" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="au_de">Vigência — início</Label>
                <Input id="au_de" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="au_ate">Vigência — fim</Label>
                <Input id="au_ate" type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
              </div>
              <fieldset className="space-y-2 sm:col-span-2">
                <legend className="text-sm font-medium">Especialidades autorizadas</legend>
                {specs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nenhuma especialidade cadastrada neste módulo; a guia valerá para qualquer atendimento.</p>
                ) : (
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {specs.map((sp) => {
                      const item = form.items.find((i) => i.specialtyId === sp.id);
                      const travado = !!item && item.used > 0;
                      return (
                        <label key={sp.id} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={!!item}
                            disabled={travado}
                            onCheckedChange={(v) => toggleSpec(sp.id, v === true)}
                          />
                          {sp.name}
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>
              <div className="space-y-2 sm:col-span-2">
                {form.items.map((it, idx) => {
                  const nome = specs.find((x) => x.id === it.specialtyId)?.name ?? "Qualquer especialidade";
                  return (
                    <div key={it.id ?? `n-${it.specialtyId}-${idx}`} className="rounded-md border border-border p-3">
                      <p className="mb-2 text-sm font-medium">{nome}</p>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="space-y-1">
                          <Label htmlFor={`au_t_${idx}`} className="text-xs">Sessões liberadas</Label>
                          <Input id={`au_t_${idx}`} inputMode="numeric" value={it.total} onChange={(e) => setItem(idx, { total: e.target.value.replace(/\D/g, "") })} />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`au_p_${idx}`} className="text-xs">Valor por sessão (R$)</Label>
                          <Input id={`au_p_${idx}`} inputMode="decimal" value={it.price} onChange={(e) => setItem(idx, { price: e.target.value })} />
                        </div>
                        {form.emAndamento ? (
                          <div className="space-y-1">
                            <Label htmlFor={`au_r_${idx}`} className="text-xs">Já realizadas antes</Label>
                            <Input id={`au_r_${idx}`} inputMode="numeric" value={it.prior} onChange={(e) => setItem(idx, { prior: e.target.value.replace(/\D/g, "") })} />
                          </div>
                        ) : null}
                      </div>
                      <p className="mt-2 text-xs tabular-nums text-muted-foreground">
                        Subtotal: <strong className="text-foreground">{formatBRL(calc[idx]?.subtotal ?? 0)}</strong>
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Esta autorização é</Label>
                <RadioGroup
                  value={form.emAndamento ? "andamento" : "nova"}
                  onValueChange={(v) => setForm({ ...form, emAndamento: v === "andamento" })}
                  className="flex gap-4"
                >
                  <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="nova" /> Nova</label>
                  <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="andamento" /> Já em andamento</label>
                </RadioGroup>
              </div>
              <div className="rounded-md bg-muted/60 p-3 text-sm sm:col-span-2">
                Total: <strong>{somaSessoes} sessões</strong> · Saldo inicial: <strong>{Math.max(0, somaSessoes - somaPrior)}</strong> · Valor total da autorização:{" "}
                <strong>{formatBRL(somaValor)}</strong>
              </div>
              {form.id ? (
                <div className="space-y-1.5">
                  <Label htmlFor="au_st">Situação</Label>
                  <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as Form["status"] })}>
                    <SelectTrigger id="au_st"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ativa">Ativa</SelectItem>
                      <SelectItem value="cancelada">Cancelada</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="au_obs">Observações</Label>
                <Textarea id="au_obs" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>
              {formErro ? <p className="text-sm text-destructive sm:col-span-2">{formErro}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancelar</Button>
            <Button onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
