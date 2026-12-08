import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FinanceSection } from "@/components/app/FinanceSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PatientDialog } from "@/components/app/PatientDialog";
import { NoteFormDialog, ClinicalTimeline } from "@/components/app/ClinicalNotes";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AuditTrail } from "@/components/app/AuditTrail";
import { AppointmentAuthorizationBadge, NewAppointmentGuidePicker } from "@/components/app/AppointmentAuthorizationBadge";
import { Checkbox } from "@/components/ui/checkbox";

import { usePrototypeStore } from "@/lib/data/store";
import {
  cancelAppointment,
  createAppointment,
  deleteAppointment,
  describeAgendaError,
  formatDayLong,
  listPatients,
  minutesToHHMM,
  registerArrival,
  rescheduleAppointment,
  updateAppointmentNotes,

  STATUS_LABEL,
  hhmmToMinutes,
  durationMinutes,
  instantToZoned,
  type Appointment,
  type Patient,
} from "@/lib/data/agenda";

const DURACOES = [15, 20, 30, 40, 45, 60, 90, 120];

export interface AppointmentPreset {
  moduleId?: string | null;
  professionalId?: string | null;
  day: string;
  startMinute: number;
  patientId?: string | null;
  patientName?: string | null;
  originAppointmentId?: string | null;
  /** aberto a partir de horário já ocupado: sugere o encaixe explícito */
  allowOverlap?: boolean;
}

export function AppointmentPanel({
  appointment,
  preset,
  onClose,
  onChanged,
  onFinanceChanged,
  onScheduleReturn,
}: {
  appointment?: Appointment | null;
  preset?: AppointmentPreset;
  onClose: () => void;
  onChanged: () => void;
  onFinanceChanged?: () => void;
  onScheduleReturn?: (origin: Appointment) => void;
}) {
  const { clinic, modules, data, canInModule } = usePrototypeStore();
  const editando = Boolean(appointment);

  const inicial = appointment
    ? {
        moduleId: appointment.moduleId,
        professionalId: appointment.professionalId,
        ...instantToZoned(appointment.startsAt),
      }
    : null;

  const [guiaKey, setGuiaKey] = useState(0);
  const [moduleId, setModuleId] = useState<string>(
    inicial?.moduleId ?? preset?.moduleId ?? "",
  );
  const [professionalId, setProfessionalId] = useState<string>(
    inicial?.professionalId ?? preset?.professionalId ?? "",
  );
  const [day, setDay] = useState<string>(inicial?.day ?? preset?.day ?? "");
  const [hora, setHora] = useState<string>(
    minutesToHHMM(inicial?.minutes ?? preset?.startMinute ?? 480),
  );
  const [specialtyId, setSpecialtyId] = useState<string>("");
  const [guiaItem, setGuiaItem] = useState<string>("");
  const [, setGuiaOpcoes] = useState(0);
  const [duracao, setDuracao] = useState<number>(
    appointment ? durationMinutes(appointment.startsAt, appointment.endsAt) : 30,
  );
  const [notes, setNotes] = useState(appointment?.notes ?? "");
  const [patientId, setPatientId] = useState<string | null>(
    appointment?.patientId ?? preset?.patientId ?? null,
  );
  const [patientLabel, setPatientLabel] = useState(
    appointment?.patientName ?? preset?.patientName ?? "",
  );
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<Patient[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [novoPaciente, setNovoPaciente] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [cancelando, setCancelando] = useState(false);
  const [evoluindo, setEvoluindo] = useState(false);
  const [allowOverlap, setAllowOverlap] = useState<boolean>(
    appointment?.allowOverlap ?? preset?.allowOverlap ?? false,
  );
  const [excluindo, setExcluindo] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string>(crypto.randomUUID());

  const modulosDisponiveis = useMemo(
    () =>
      modules.filter(
        (m) => (m.active || m.id === appointment?.moduleId) && canInModule(editando ? "agenda.editar" : "agenda.criar", m.id),
      ),
    [modules, canInModule, editando, appointment],
  );

  const profissionais = useMemo(
    () =>
      data.professionals.filter(
        (p) =>
          p.clinicId === clinic?.id &&
          (p.active || p.id === appointment?.professionalId) &&
          p.moduleIds.includes(moduleId),
      ),
    [data.professionals, clinic, moduleId, appointment],
  );

  // Especialidades do profissional no módulo (escolha obrigatória quando há mais de uma).
  const especialidades = useMemo(() => {
    const prof = data.professionals.find((p) => p.id === professionalId);
    if (!prof) return [];
    return data.specialties.filter((s) => s.moduleId === moduleId && prof.specialtyIds.includes(s.id));
  }, [data.professionals, data.specialties, professionalId, moduleId]);
  useEffect(() => {
    setSpecialtyId(especialidades.length === 1 ? especialidades[0]!.id : "");
  }, [especialidades]);

  // Busca de pacientes do módulo escolhido, com dados suficientes para
  // distinguir homônimos (telefone e nascimento).
  useEffect(() => {
    if (!moduleId || editando) return;
    let cancelado = false;
    const termo = busca.trim();
    setBuscando(true);
    const timer = window.setTimeout(() => {
      void listPatients({ moduleIds: [moduleId], search: termo, situacao: "ativos", pageSize: 8 })
        .then((r) => {
          if (!cancelado) setResultados(r.rows);
        })
        .catch(() => {
          if (!cancelado) setResultados([]);
        })
        .finally(() => {
          if (!cancelado) setBuscando(false);
        });
    }, 250);
    return () => {
      cancelado = true;
      window.clearTimeout(timer);
    };
  }, [moduleId, busca, editando]);

  const podeCancelar = canInModule("agenda.cancelar", appointment?.moduleId);
  const podeChegada = canInModule("agenda.chegada", appointment?.moduleId);
  const podeEvoluir = canInModule("prontuario.evoluir", appointment?.moduleId);
  const podeVerProntuario = canInModule("prontuario.ver", appointment?.moduleId);
  const [vendoHistorico, setVendoHistorico] = useState(false);

  const podeEditar = canInModule("agenda.editar", appointment?.moduleId);

  const notasOriginais = (appointment?.notes ?? "").trim();
  const duracaoOriginal = appointment
    ? durationMinutes(appointment.startsAt, appointment.endsAt)
    : null;
  const notasMudaram = editando && notes.trim() !== notasOriginais;
  const agendaMudou =
    editando &&
    (professionalId !== inicial?.professionalId ||
      day !== inicial?.day ||
      hhmmToMinutes(hora) !== (inicial?.minutes ?? null) ||
      duracao !== duracaoOriginal ||
      allowOverlap !== (appointment?.allowOverlap ?? false));
  const podeExcluir =
    Boolean(appointment) &&
    podeEditar &&
    canInModule("agenda.cancelar", appointment?.moduleId);
  // Observação é anotação do atendimento: quem agenda também pode registrar,
  // mesmo sem autoridade para remarcar.
  const podeObservacao = podeEditar || canInModule("agenda.criar", appointment?.moduleId);
  const podeSalvar = agendaMudou ? podeEditar : notasMudaram && podeObservacao;

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !clinic) return;
    const minutos = hhmmToMinutes(hora);
    if (!moduleId) return setError("Escolha o módulo.");
    if (!patientId) return setError("Selecione o paciente.");
    if (!professionalId) return setError("Escolha o profissional.");
    if (!day) return setError("Escolha a data.");
    if (!appointment && especialidades.length > 1 && !specialtyId)
      return setError("Escolha a especialidade do atendimento.");
    if (minutos === null) return setError("Informe um horário válido (HH:MM).");
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        if (appointment) {
          if (notasMudaram && !agendaMudou) {
            await updateAppointmentNotes(appointment.id, notes);
          } else {
            await rescheduleAppointment({
              id: appointment.id,
              professionalId,
              day,
              startMinute: minutos,
              duration: duracao,
              notes,
              allowOverlap,
            });
          }
          toast.success("Agendamento atualizado");

        } else {
          await createAppointment({
            clinicId: clinic.id,
            moduleId,
            patientId,
            professionalId,
            day,
            startMinute: minutos,
            duration: duracao,
            notes,
            originAppointmentId: preset?.originAppointmentId ?? null,
            requestId: requestId.current,
            allowOverlap,
            specialtyId: specialtyId || null,
            authorizationItemId: guiaItem || null,
          });
          toast.success("Agendamento criado");
        }
        onChanged();
        onClose();
      } catch (err) {
        setError(describeAgendaError(err instanceof Error ? err.message : String(err)));
      } finally {
        setBusy(false);
      }
    })();
  }

  async function acao(fn: () => Promise<void>, sucesso: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      toast.success(sucesso);
      onChanged();
      onClose();
    } catch (err) {
      setError(describeAgendaError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet open onOpenChange={(o) => !o && onClose()}>
        <SheetContent className="flex w-full max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
          <SheetHeader className="shrink-0 border-b border-border bg-card px-5 py-5 pr-14 sm:px-6">
            <SheetTitle>
              {appointment ? "Agendamento" : preset?.originAppointmentId ? "Agendar retorno" : "Novo agendamento"}
            </SheetTitle>
            <SheetDescription>
              {day ? formatDayLong(day) : "Escolha data e horário"} · fuso America/São_Paulo
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
            {appointment ? (
              <div className="rounded-lg border border-border bg-muted/35 p-4 text-sm">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-foreground">{appointment.patientName}</p>
                  <Badge variant="outline">{STATUS_LABEL[appointment.status]}</Badge>
                </div>
                <p className="text-muted-foreground">
                  {appointment.arrivedAt ? "Chegada registrada" : "Situação do atendimento"}
                </p>
                {appointment.cancelReason ? (
                  <p className="text-muted-foreground">Motivo: {appointment.cancelReason}</p>
                ) : null}
                {appointment.originAppointmentId ? (
                  <Badge variant="outline" className="mt-2">
                    Retorno de um atendimento anterior
                  </Badge>
                ) : null}
              </div>
            ) : null}

          <form onSubmit={salvar} className="space-y-5">
            <div className="rounded-lg border border-border bg-card p-4 shadow-panel">
              <div className="space-y-1.5">
                <Label htmlFor="ag_modulo">Módulo</Label>
              {editando ? (
                <p className="text-sm text-muted-foreground">
                  {modules.find((m) => m.id === moduleId)?.name ?? "—"} (o agendamento não muda de módulo)
                </p>
              ) : (
                <Select
                  value={moduleId}
                  onValueChange={(v) => {
                    setModuleId(v);
                    setPatientId(null);
                    setPatientLabel("");
                    setProfessionalId("");
                  }}
                >
                  <SelectTrigger id="ag_modulo">
                    <SelectValue placeholder="Escolha o módulo" />
                  </SelectTrigger>
                  <SelectContent>
                    {modulosDisponiveis.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              </div>

            {!editando ? (
              <div className="mt-5 space-y-1.5">
                <Label htmlFor="ag_paciente">Paciente</Label>
                {patientId ? (
                  <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                    <span>{patientLabel}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setPatientId(null);
                        setPatientLabel("");
                      }}
                    >
                      Trocar
                    </Button>
                  </div>
                ) : (
                  <>
                    <Input
                      id="ag_paciente"
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      placeholder="Buscar por nome ou telefone"
                      disabled={!moduleId}
                    />
                    <div className="max-h-48 overflow-y-auto rounded-md border border-border bg-background/40">
                      {!moduleId ? (
                        <p className="p-3 text-sm text-muted-foreground">Escolha o módulo primeiro.</p>
                      ) : buscando ? (
                        <p className="p-3 text-sm text-muted-foreground">Buscando…</p>
                      ) : resultados.length === 0 ? (
                        <p className="p-3 text-sm text-muted-foreground">
                          Nenhum paciente encontrado neste módulo.
                        </p>
                      ) : (
                        <ul className="divide-y divide-border">
                          {resultados.map((p) => (
                            <li key={p.id}>
                              <button
                                type="button"
                                className="w-full px-3 py-2.5 text-left text-sm hover:bg-muted/60"
                                onClick={() => {
                                  setPatientId(p.id);
                                  setPatientLabel(p.name);
                                }}
                              >
                                <span className="font-medium">{p.name}</span>
                                <span className="block text-xs text-muted-foreground">
                                  {[p.phone, p.birthDate ? `nasc. ${p.birthDate.split("-").reverse().join("/")}` : null]
                                    .filter(Boolean)
                                    .join(" · ") || "sem telefone ou nascimento"}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!moduleId || !canInModule("pacientes.criar", moduleId)}
                      onClick={() => setNovoPaciente(true)}
                    >
                      Cadastrar novo paciente
                    </Button>
                  </>
                )}
              </div>
            ) : null}
            </div>

            <div className="rounded-lg border border-border bg-card p-4 shadow-panel">
              <div className="space-y-1.5">
                <Label htmlFor="ag_prof">Profissional</Label>
              <Select value={professionalId} onValueChange={setProfessionalId} disabled={!moduleId}>
                <SelectTrigger id="ag_prof">
                  <SelectValue placeholder="Escolha o profissional" />
                </SelectTrigger>
                <SelectContent>
                  {profissionais.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!editando && especialidades.length > 1 ? (
                <div className="space-y-1.5 pt-2">
                  <Label htmlFor="ag_spec">Especialidade do atendimento</Label>
                  <Select value={specialtyId} onValueChange={setSpecialtyId}>
                    <SelectTrigger id="ag_spec">
                      <SelectValue placeholder="Escolha a especialidade" />
                    </SelectTrigger>
                    <SelectContent>
                      {especialidades.map((e) => (
                        <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : !editando && especialidades.length === 1 ? (
                <p className="pt-1 text-xs text-muted-foreground">Especialidade: {especialidades[0]!.name}</p>
              ) : null}
              {!editando ? (
                <div className="pt-2">
                  <NewAppointmentGuidePicker patientId={patientId} moduleId={moduleId} day={day} specialtyId={specialtyId}
                    value={guiaItem} onChange={setGuiaItem} onOptions={setGuiaOpcoes} />
                </div>
              ) : null}
              {moduleId && profissionais.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhum profissional vinculado a este módulo.
                </p>
              ) : null}
              </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-1">
                <Label htmlFor="ag_data">Data</Label>
                <Input id="ag_data" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ag_hora">Horário</Label>
                <Input id="ag_hora" type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ag_dur">Duração</Label>
                <Select value={String(duracao)} onValueChange={(v) => setDuracao(Number(v))}>
                  <SelectTrigger id="ag_dur">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DURACOES.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {d} min
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            </div>

            {!editando || podeEditar ? (
              <label className="flex items-start gap-2 rounded-lg border border-border bg-card p-3 text-sm">
                <Checkbox
                  checked={allowOverlap}
                  onCheckedChange={(v) => setAllowOverlap(v === true)}
                  className="mt-0.5"
                  aria-describedby="ag_encaixe_ajuda"
                />
                <span>
                  Permitir mais de um paciente neste horário
                  <span id="ag_encaixe_ajuda" className="block text-xs text-muted-foreground">
                    Sem marcar, o sistema impede dois agendamentos no mesmo horário do profissional.
                  </span>
                </span>
              </label>
            ) : null}

            <div className="rounded-lg border border-border bg-card p-4 shadow-panel">
              <div className="space-y-1.5">
                <Label htmlFor="ag_obs">Observação (opcional)</Label>
                <Textarea id="ag_obs" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
            </div>

            {error ? <p className="text-sm text-destructive">{error}</p> : null}

            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Button type="submit" disabled={busy || (editando && !podeSalvar)}>
                {busy ? "Salvando…" : editando ? "Salvar alterações" : "Agendar"}
              </Button>
              <Button type="button" variant="outline" onClick={onClose}>
                Fechar
              </Button>
            </div>
          </form>

          {appointment && appointment.status !== "cancelado" ? (
            <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-panel">
              <p className="text-sm font-semibold">Ações do atendimento</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !podeChegada || Boolean(appointment.arrivedAt)}
                  onClick={() => void acao(() => registerArrival(appointment.id), "Chegada registrada")}
                >
                  {appointment.arrivedAt ? "Chegada registrada" : "Registrar chegada"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !canInModule("agenda.criar", appointment.moduleId)}
                  onClick={() => onScheduleReturn?.(appointment)}
                >
                  Agendar retorno
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !podeCancelar}
                  onClick={() => setCancelando((v) => !v)}
                >
                  Cancelar agendamento
                </Button>
                {podeEvoluir ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || !appointment.arrivedAt}
                    onClick={() => setEvoluindo(true)}
                  >
                    Registrar evolução
                  </Button>
                ) : null}
                {podeVerProntuario && appointment.patientId ? (
                  <Button type="button" variant="outline" onClick={() => setVendoHistorico(true)}>
                    Ver histórico de prontuários
                  </Button>
                ) : null}
              </div>
              {podeEvoluir && !appointment.arrivedAt ? (
                <p className="text-xs text-muted-foreground">
                  A evolução fica disponível depois que a recepção registrar a chegada do paciente.
                </p>
              ) : null}

              {cancelando ? (
                <div className="rounded-md border border-border p-3">
                  <Label htmlFor="ag_motivo" className="text-sm">
                    Motivo (opcional)
                  </Label>
                  <Textarea
                    id="ag_motivo"
                    rows={2}
                    className="mt-1.5"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                  />
                  <p className="mt-2 text-xs text-muted-foreground">
                    O cancelamento libera o horário e mantém o registro no histórico.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void acao(() => cancelAppointment(appointment.id, motivo), "Agendamento cancelado")
                      }
                    >
                      Confirmar cancelamento
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setCancelando(false)}>
                      Voltar
                    </Button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

            {appointment && podeExcluir ? (
              <section className="space-y-2 rounded-lg border border-border bg-card p-4 shadow-panel">
                {excluindo ? (
                  <>
                    <p className="text-sm font-medium">Excluir este agendamento?</p>
                    <p className="text-xs text-muted-foreground">
                      Use somente para agendamento criado por engano ou teste. Se houver cobrança,
                      prontuário ou retorno ligado, a exclusão é bloqueada — use Cancelar. A exclusão fica
                      registrada no histórico de ações.
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={busy}
                        onClick={() => void acao(() => deleteAppointment(appointment.id), "Agendamento excluído")}
                      >
                        Confirmar exclusão
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setExcluindo(false)}>
                        Voltar
                      </Button>
                    </div>
                  </>
                ) : (
                  <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setExcluindo(true)}>
                    Excluir agendamento
                  </Button>
                )}
              </section>
            ) : null}

            {appointment ? <AuditTrail entity="appointment" entityId={appointment.id} /> : null}

            {appointment ? (
              <div className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-panel">
                <AppointmentAuthorizationBadge
                  appointment={appointment}
                  specialties={data.specialties.filter((s) => s.moduleId === appointment.moduleId && (data.professionals.find((p) => p.id === appointment.professionalId)?.specialtyIds ?? []).includes(s.id))}
                  canEdit={podeEditar || canInModule("agenda.criar", appointment.moduleId)}
                  refreshKey={guiaKey}
                  onChanged={() => setGuiaKey((k) => k + 1)}
                  canCharge={canInModule("financeiro.cobranca_gerenciar", appointment.moduleId)}
                  professionalName={data.professionals.find((p) => p.id === appointment.professionalId)?.name ?? ""}
                  onCharged={() => { setGuiaKey((k) => k + 1); onFinanceChanged?.(); }}
                />
                <FinanceSection key={guiaKey} appointment={appointment} onChanged={() => { setGuiaKey((k) => k + 1); onFinanceChanged?.(); }} />
              </div>
            ) : null}

            {appointment && podeVerProntuario ? (
              <Dialog open={vendoHistorico} onOpenChange={setVendoHistorico}>
                <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Histórico de prontuários</DialogTitle>
                    <DialogDescription>{appointment.patientName}</DialogDescription>
                  </DialogHeader>
                  {vendoHistorico ? (
                    <ClinicalTimeline
                      patientId={appointment.patientId}
                      patientName={appointment.patientName}
                      moduleId={appointment.moduleId}
                    />
                  ) : null}
                </DialogContent>
              </Dialog>
            ) : null}
            {appointment && evoluindo ? (
              <NoteFormDialog
                patientId={appointment.patientId}
                patientName={appointment.patientName}
                moduleId={appointment.moduleId}
                appointmentId={appointment.id}
                onSaved={() => onChanged()}
                onClose={() => setEvoluindo(false)}
              />
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      {novoPaciente ? (
        <PatientDialog
          fixedModuleId={moduleId}
          onClose={() => setNovoPaciente(false)}
          onSaved={(p) => {
            setPatientId(p.id);
            setPatientLabel(p.name);
          }}
        />
      ) : null}
    </>
  );
}
