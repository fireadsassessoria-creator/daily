import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { listPatientPlans } from "@/lib/data/patient-plans";
import { AuditTrail } from "@/components/app/AuditTrail";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import {
  describeAgendaError,
  findSimilarPatients,
  getPatient,
  savePatient,
  type Patient,
} from "@/lib/data/agenda";
import { formatPhone, isValidPhone, phoneDigits } from "@/lib/phone";


/**
 * Cadastro de paciente por módulo. As mesmas regras valem no painel de
 * agendamento: o paciente é gravado primeiro e permanece cadastrado mesmo
 * se o agendamento seguinte falhar.
 */
export function PatientDialog({
  patient,
  fixedModuleId,
  onClose,
  onSaved,
}: {
  patient?: Patient | null;
  fixedModuleId?: string | null;
  onClose: () => void;
  onSaved?: (p: Patient) => void;
}) {
  const { clinic, modules, canInModule } = usePrototypeStore();
  const perm = patient ? "pacientes.editar" : "pacientes.criar";
  const opcoes = useMemo(
    () => modules.filter((m) => (m.active || m.id === patient?.moduleId) && canInModule(perm, m.id)),
    [modules, canInModule, perm, patient],
  );

  const [moduleId, setModuleId] = useState(
    patient?.moduleId ?? fixedModuleId ?? opcoes[0]?.id ?? "",
  );
  const [name, setName] = useState(patient?.name ?? "");
  const [phone, setPhone] = useState(phoneDigits(patient?.phone ?? ""));
  const [birthDate, setBirthDate] = useState(patient?.birthDate ?? "");
  const [email, setEmail] = useState(patient?.email ?? "");
  const [notes, setNotes] = useState(patient?.notes ?? "");
  const [active, setActive] = useState(patient?.active ?? true);
  // Cadastro novo exige escolha explícita; cadastro antigo sem escolha é tratado como particular.
  const [payer, setPayer] = useState<"particular" | "convenio" | "">(
    patient ? (patient.payerType ?? (patient.preferredPlanId ? "convenio" : "particular")) : "",
  );
  const [planId, setPlanId] = useState<string>(patient?.preferredPlanId ?? "");
  const [planos, setPlanos] = useState<{ id: string; name: string; operator: string | null }[] | null>(null);
  useEffect(() => {
    if (!moduleId) return;
    let vivo = true;
    setPlanos(null);
    void supabase
      .rpc("list_patient_plan_options" as never, { _module_id: moduleId } as never)
      .then(({ data }) => {
        if (!vivo) return;
        const lista = ((data ?? []) as unknown as { id: string; name: string; operator: string | null }[]);
        setPlanos(lista);
        setPlanId((atual) => (lista.some((p) => p.id === atual) ? atual : ""));
      });
    return () => {
      vivo = false;
    };
  }, [moduleId]);
  useEffect(() => {
    if (!patient || patient.payerType) return;
    void listPatientPlans(patient.id, true)
      .then((l) => {
        const primeiro = l.find((x) => x.planActive);
        if (primeiro) {
          setPayer("convenio");
          setPlanId(primeiro.planId);
        }
      })
      .catch(() => undefined);
  }, [patient]);
  const [similares, setSimilares] = useState<Patient[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string>(crypto.randomUUID());

  function submit(e: React.FormEvent, ignorarSemelhantes = false) {
    e.preventDefault();
    if (busy) return;
    if (!clinic) return;
    if (!name.trim()) return setError("Informe o nome do paciente.");
    if (!isValidPhone(phone))
      return setError("Informe o telefone com DDD, somente números (11 dígitos).");
    if (!moduleId) return setError("Escolha o módulo do cadastro.");
    if (!payer) return setError("Escolha se o paciente é Particular ou Convênio.");
    if (payer === "convenio" && !planId)
      return setError("Selecione o convênio do paciente (somente convênios ativos deste módulo).");

    setBusy(true);
    setError(null);
    void (async () => {
      try {
        if (!ignorarSemelhantes && !patient) {
          const parecidos = await findSimilarPatients(moduleId, name, phone);
          if (parecidos.length > 0) {
            setSimilares(parecidos);
            setBusy(false);
            return;
          }
        }
        const id = await savePatient({
          patientId: patient?.id ?? null,
          clinicId: clinic.id,
          moduleId,
          data: { name, phone, birthDate, email, notes, active: patient ? active : true },
          payer,
          planId: payer === "convenio" ? planId : null,
          requestId: requestId.current,
        });
        toast.success(patient ? "Paciente atualizado" : "Paciente cadastrado");
        const criado = (await getPatient(id)) ?? {
          ...(patient as Patient),
          id,
          clinicId: clinic.id,
          moduleId,
          name: name.trim(),
          phone,
          birthDate: birthDate || null,
          email: email.trim() || null,
          notes: notes.trim() || null,
          active: true,
          createdAt: new Date().toISOString(),
          payerType: payer,
          preferredPlanId: payer === "convenio" ? planId : null,
        };
        onSaved?.(criado);
        onClose();
      } catch (err) {
        setError(describeAgendaError(err instanceof Error ? err.message : String(err)));
      } finally {
        setBusy(false);
      }
    })();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto p-0 sm:max-w-xl">
        <DialogHeader className="border-b border-border px-6 py-5">
          <DialogTitle>{patient ? "Editar paciente" : "Novo paciente"}</DialogTitle>
          <DialogDescription>
            O cadastro pertence a um módulo. Cadastros de módulos diferentes nunca são unidos.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => submit(e)} className="space-y-5 px-6 py-5">
          <div className="rounded-lg border border-border bg-muted/30 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="pac_modulo">Módulo</Label>
              {patient || fixedModuleId ? (
                <p className="text-sm text-muted-foreground">
                  {modules.find((m) => m.id === moduleId)?.name ?? "—"}
                  {patient ? " (o cadastro não muda de módulo)" : null}
                </p>
              ) : (
                <Select value={moduleId} onValueChange={setModuleId}>
                  <SelectTrigger id="pac_modulo">
                    <SelectValue placeholder="Escolha o módulo" />
                  </SelectTrigger>
                  <SelectContent>
                    {opcoes.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-panel">
            <div className="space-y-1.5">
              <Label htmlFor="pac_nome">Nome</Label>
              <Input id="pac_nome" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pac_tel">Telefone</Label>
              <Input
                id="pac_tel"
                inputMode="numeric"
                maxLength={16}
                value={formatPhone(phone)}
                onChange={(e) => setPhone(phoneDigits(e.target.value))}
                placeholder="(11) 90000-0000"
                aria-describedby="pac_tel_ajuda"
              />
              <p id="pac_tel_ajuda" className="text-xs text-muted-foreground">
                Somente números, com DDD (11 dígitos).
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pac_nasc">Nascimento (opcional)</Label>
              <Input
                id="pac_nasc"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pac_email">E-mail (opcional)</Label>
            <Input id="pac_email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          </div>

          <fieldset className="space-y-3 rounded-lg border border-border bg-card p-4">
            <legend className="px-1 text-sm font-medium">Atendimento</legend>
            <div role="radiogroup" aria-label="Particular ou convênio" className="flex flex-wrap gap-2">
              {(["particular", "convenio"] as const).map((v) => (
                <Button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={payer === v}
                  variant={payer === v ? "default" : "outline"}
                  size="sm"
                  onClick={() => setPayer(v)}
                >
                  {v === "particular" ? "Particular" : "Convênio"}
                </Button>
              ))}
            </div>
            {payer === "convenio" ? (
              planos === null ? (
                <p className="text-xs text-muted-foreground">Carregando convênios…</p>
              ) : planos.length === 0 ? (
                <p className="text-sm text-warning-foreground">
                  Não há convênio ativo neste módulo. Cadastre um convênio nas configurações ou escolha
                  Particular.
                </p>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="pac_plano">Convênio</Label>
                  <Select value={planId} onValueChange={setPlanId}>
                    <SelectTrigger id="pac_plano">
                      <SelectValue placeholder="Escolha o convênio" />
                    </SelectTrigger>
                    <SelectContent>
                      {planos.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                          {p.operator ? ` · ${p.operator}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {patient ? (
                    <p className="text-xs text-muted-foreground">
                      Vínculos anteriores e o histórico financeiro são preservados.
                    </p>
                  ) : null}
                </div>
              )
            ) : null}
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="pac_obs">Observação (opcional)</Label>
            <Textarea id="pac_obs" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {patient ? (
            <label className="flex items-center gap-3 text-sm">
              <Switch
                checked={active}
                onCheckedChange={setActive}
                disabled={!canInModule("pacientes.inativar", patient.moduleId)}
              />
              {active ? "Cadastro ativo" : "Cadastro inativo (histórico preservado)"}
            </label>
          ) : null}

          {similares ? (
            <div className="rounded-lg border border-warning/50 bg-warning/10 p-4 text-sm">
              <p className="font-medium">Cadastros semelhantes neste módulo</p>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {similares.map((s) => (
                  <li key={s.id}>
                    {s.name}
                    {s.phone ? ` — ${formatPhone(s.phone)}` : ""}
                    {s.active ? "" : " (inativo)"}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-muted-foreground">
                Nada é unido automaticamente. Confira se é a mesma pessoa antes de continuar.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                disabled={busy}
                onClick={(e) => submit(e, true)}
              >
                Cadastrar mesmo assim
              </Button>
            </div>
          ) : null}

          {patient ? <AuditTrail entity="patient" entityId={patient.id} /> : null}

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter className="border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
