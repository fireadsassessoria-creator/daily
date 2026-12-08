/** Guia de convênio do atendimento: especialidade, escolha do item da guia e saldo daquele item. */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBRL } from "@/lib/data/finance";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  getAppointmentAuthorization,
  listAuthorizationOptions,
  setAppointmentAuthorization,
  launchAppointmentPlanCharge,
  type AppointmentAuthorization,
  type AuthorizationOption,
} from "@/lib/data/authorizations";
import { instantToZoned, type Appointment } from "@/lib/data/agenda";

const dataBR = (d: string) => d.split("-").reverse().join("/");
const SEM_GUIA = "__sem_guia__";

export function AppointmentAuthorizationBadge({
  appointment,
  specialties,
  canEdit,
  refreshKey,
  onChanged,
  canCharge = false,
  professionalName = "",
  onCharged,
}: {
  appointment: Appointment;
  specialties: { id: string; name: string }[];
  canEdit: boolean;
  refreshKey: number;
  onChanged: () => void;
  canCharge?: boolean;
  professionalName?: string;
  onCharged?: () => void;
}) {
  const [trocando, setTrocando] = useState(false);
  const [lancando, setLancando] = useState(false);
  const [copay, setCopay] = useState("0,00");
  const [guia, setGuia] = useState<AppointmentAuthorization | null>(null);
  const [spec, setSpec] = useState("");
  const [opcoes, setOpcoes] = useState<AuthorizationOption[] | null>(null);
  const [escolha, setEscolha] = useState("");
  const [busy, setBusy] = useState(false);
  const day = instantToZoned(appointment.startsAt).day;

  useEffect(() => {
    let vivo = true;
    getAppointmentAuthorization(appointment.id)
      .then((g) => {
        if (!vivo) return;
        setGuia(g);
        setSpec(g?.effectiveSpecialtyId ?? "");
        setEscolha(g?.itemId ?? "");
      })
      .catch(() => { if (vivo) setGuia(null); });
    return () => { vivo = false; };
  }, [appointment.id, refreshKey]);

  useEffect(() => {
    if (!spec) { setOpcoes(null); return; }
    let vivo = true;
    listAuthorizationOptions({ patientId: appointment.patientId, moduleId: appointment.moduleId, day, specialtyId: spec, appointmentId: appointment.id })
      .then((o) => { if (vivo) setOpcoes(o); })
      .catch(() => { if (vivo) setOpcoes([]); });
    return () => { vivo = false; };
  }, [spec, appointment.id, appointment.patientId, appointment.moduleId, day, refreshKey]);

  if (!guia) {
    return (
      <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <p className="font-medium">Guia de convênio</p>
        <p className="text-xs text-muted-foreground">Carregando ou sem acesso às guias deste paciente.</p>
      </div>
    );
  }
  const cancelado = appointment.status === "cancelado";

  // Cobrança já descontou sessão: somente leitura.
  if (guia.linked && guia.itemId) {
    const pouco = guia.remainingSessions <= 2;
    return (
      <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <p className="font-medium">
          Guia nº {guia.number}{guia.planName ? ` · ${guia.planName}` : ""}{guia.specialtyName ? ` · ${guia.specialtyName}` : ""}
        </p>
        <p className="text-xs text-muted-foreground">
          {guia.sessionNumber ? `Sessão ${guia.sessionNumber} de ${guia.totalSessions}` : `${guia.usedSessions} de ${guia.totalSessions} sessões usadas`}
          {" · "}<span className={pouco ? "font-semibold text-destructive" : ""}>restam {guia.remainingSessions}</span>
          {guia.validUntil ? ` · válida até ${dataBR(guia.validUntil)}` : ""}
        </p>
      </div>
    );
  }
  if (cancelado) {
    return guia.itemId ? (
      <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <p className="font-medium">Guia nº {guia.number}{guia.specialtyName ? ` · ${guia.specialtyName}` : ""}</p>
        <p className="text-xs text-muted-foreground">Agendamento cancelado: a reserva foi liberada.</p>
      </div>
    ) : null;
  }
  const estadoTexto = guia.itemId
    ? guia.reservationState === "falta_pendente"
      ? "Falta: sessão pendente de decisão (a cobrança da falta depende do convênio). Escolha \"Sem guia\" para liberar."
      : "1 sessão reservada para este agendamento (ainda não utilizada)."
    : null;

  const salvar = async (novaSpec: string, item: string) => {
    setBusy(true);
    try {
      await setAppointmentAuthorization(appointment.id, novaSpec || null, item && item !== SEM_GUIA ? item : null);
      toast.success(item && item !== SEM_GUIA ? "Guia vinculada ao agendamento" : "Agendamento sem guia");
      setTrocando(false);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const selecionada = opcoes?.find((o) => o.itemId === escolha) ?? null;
  const salvaItem = guia.itemId ?? "";

  const outrasReservas = Math.max(0, guia.reservedSessions - (guia.reservationState === "reservada" ? 1 : 0));
  const copayCents = Math.round(Number(copay.replace(/\./g, "").replace(",", ".")) * 100);
  const copayOk = Number.isFinite(copayCents) && copayCents >= 0;
  const lancar = async () => {
    if (!copayOk) { toast.error("Coparticipação inválida"); return; }
    setBusy(true);
    try {
      await launchAppointmentPlanCharge(appointment.id, copayCents, null, day);
      toast.success("Atendimento lançado no convênio: aguardando faturamento");
      setLancando(false);
      (onCharged ?? onChanged)();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const mostrarEdicao = !guia.itemId || trocando;

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
      <p className="font-medium">Guia de convênio</p>
      {guia.itemId ? (
        <div className="space-y-1 text-xs">
          <p className="font-medium">Guia nº {guia.number} · {guia.specialtyName}{guia.planName ? ` · ${guia.planName}` : ""}</p>
          <p>
            {guia.totalSessions} liberadas · {guia.usedSessions} utilizadas · {guia.reservationState === "reservada" ? "1 reservada neste agendamento" : "falta pendente neste agendamento"}
            {outrasReservas ? ` · ${outrasReservas} reservada(s) em outros agendamentos` : ""}
            {guia.pendingSessions - (guia.reservationState === "falta_pendente" ? 1 : 0) > 0 ? ` · ${guia.pendingSessions - (guia.reservationState === "falta_pendente" ? 1 : 0)} falta(s) pendente(s)` : ""}
            {" · "}{guia.remainingSessions} livres
          </p>
          <p className={guia.reservationState === "falta_pendente" ? "font-semibold text-destructive" : "text-muted-foreground"}>
            Situação desta sessão: {guia.reservationState === "falta_pendente" ? "pendente por falta" : "reservada"}{guia.validUntil ? ` · guia válida até ${dataBR(guia.validUntil)}` : ""}. {estadoTexto}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {canCharge && guia.reservationState === "reservada" && !guia.hasCharge ? (
              <Button type="button" size="sm" disabled={busy} onClick={() => { setCopay("0,00"); setLancando(true); }}>
                Lançar atendimento no convênio
              </Button>
            ) : null}
            {canEdit && !trocando ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setTrocando(true)}>Trocar guia</Button>
            ) : null}
          </div>
          {guia.hasCharge && guia.reservationState === "reservada" ? (
            <p className="text-muted-foreground">Já existe cobrança neste agendamento; ajuste-a manualmente na seção Cobrança.</p>
          ) : null}
        </div>
      ) : null}
      <Dialog open={lancando} onOpenChange={(o) => !busy && setLancando(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lançar atendimento no convênio</DialogTitle>
            <DialogDescription>A cobrança fica aguardando faturamento. Nada é registrado no caixa.</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Paciente</dt><dd>{appointment.patientName}</dd>
            <dt className="text-muted-foreground">Profissional</dt><dd>{professionalName || "—"}</dd>
            <dt className="text-muted-foreground">Especialidade</dt><dd>{guia.specialtyName ?? "—"}</dd>
            <dt className="text-muted-foreground">Convênio</dt><dd>{guia.planName || "—"}</dd>
            <dt className="text-muted-foreground">Guia</dt><dd>nº {guia.number}</dd>
            <dt className="text-muted-foreground">Data do atendimento</dt><dd>{dataBR(day)} (vencimento da cobrança)</dd>
            <dt className="text-muted-foreground">Valor por sessão (esperado do convênio)</dt><dd>{formatBRL(guia.unitPriceCents)}</dd>
          </dl>
          <div className="space-y-1">
            <Label htmlFor="copay">Coparticipação do paciente (R$)</Label>
            <Input id="copay" inputMode="decimal" value={copay} onChange={(e) => setCopay(e.target.value)} />
          </div>
          <p className="text-sm font-medium">Valor do atendimento: {formatBRL(guia.unitPriceCents + (copayOk ? copayCents : 0))}</p>
          <p className="text-xs text-muted-foreground">Ao confirmar, a sessão reservada passa a utilizada.</p>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setLancando(false)}>Voltar</Button>
            <Button type="button" disabled={busy || !copayOk} onClick={() => void lancar()}>Confirmar lançamento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {mostrarEdicao ? (<>
      {specialties.length > 1 || !spec ? (
        <div className="space-y-1">
          <Label htmlFor="guia_spec" className="text-xs">Especialidade do atendimento</Label>
          <Select value={spec} onValueChange={(v) => { setSpec(v); setEscolha(""); }} disabled={!canEdit || busy}>
            <SelectTrigger id="guia_spec"><SelectValue placeholder="Escolha a especialidade" /></SelectTrigger>
            <SelectContent>
              {specialties.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {!spec ? <p className="text-xs text-muted-foreground">Escolha a especialidade antes de vincular guia ou lançar cobrança de convênio.</p> : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Especialidade: {specialties.find((s) => s.id === spec)?.name}</p>
      )}

      {spec && opcoes ? (
        opcoes.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhuma guia ativa, vigente e com saldo para esta especialidade nesta data. O atendimento segue sem guia, sem cobertura de convênio confirmada.
          </p>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="guia_item" className="text-xs">Guia</Label>
            <Select value={escolha || SEM_GUIA} onValueChange={setEscolha} disabled={!canEdit || busy}>
              <SelectTrigger id="guia_item"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_GUIA}>Sem guia</SelectItem>
                {opcoes.map((o) => (
                  <SelectItem key={o.itemId} value={o.itemId}>
                    Nº {o.number} · {o.planName} · {o.specialtyName} · até {dataBR(o.validUntil)} · {o.usedSessions} utilizadas · {o.reservedSessions + o.pendingSessions} reservadas · {o.remainingSessions} disponíveis
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selecionada ? (
              <p className="text-xs text-muted-foreground">
                {selecionada.specialtyName}: {selecionada.usedSessions} utilizadas · {selecionada.reservedSessions + selecionada.pendingSessions} reservadas · {selecionada.remainingSessions} disponíveis de {selecionada.totalSessions}. Salvar reserva 1 sessão; a cobrança de convênio a transforma em utilizada.
              </p>
            ) : null}
          </div>
        )
      ) : null}

      {canEdit && spec && (escolha !== salvaItem || spec !== (guia.specialtyId ?? "")) && (escolha !== SEM_GUIA || salvaItem || spec !== (guia.specialtyId ?? "")) ? (
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void salvar(spec, escolha)}>
          Salvar especialidade e guia
        </Button>
      ) : null}
      {trocando ? <Button type="button" size="sm" variant="ghost" onClick={() => setTrocando(false)}>Fechar troca</Button> : null}
      </>) : null}
    </div>
  );
}


/** Escolha da guia antes de salvar um novo agendamento (reserva 1 sessão ao salvar). */
export function NewAppointmentGuidePicker({
  patientId, moduleId, day, specialtyId, value, onChange, onOptions,
}: {
  patientId: string | null; moduleId: string; day: string; specialtyId: string;
  value: string; onChange: (v: string) => void; onOptions: (n: number) => void;
}) {
  const [opcoes, setOpcoes] = useState<AuthorizationOption[] | null>(null);
  useEffect(() => {
    if (!patientId || !moduleId || !day || !specialtyId) { setOpcoes(null); onOptions(0); return; }
    let vivo = true;
    listAuthorizationOptions({ patientId, moduleId, day, specialtyId })
      .then((o) => {
        if (!vivo) return;
        setOpcoes(o); onOptions(o.length);
        onChange(o.length === 1 ? o[0]!.itemId : "");
      })
      .catch(() => { if (vivo) { setOpcoes([]); onOptions(0); onChange(""); } });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, moduleId, day, specialtyId]);
  if (!patientId || !specialtyId || !day) return null;
  if (!opcoes) return <p className="text-xs text-muted-foreground">Buscando guias de convênio…</p>;
  return (
    <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-3 text-sm">
      <Label htmlFor="novo_guia" className="text-xs">Guia de convênio</Label>
      {opcoes.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhuma guia ativa, vigente e com saldo para esta especialidade nesta data. O agendamento fica sem guia, sem cobertura de convênio confirmada.</p>
      ) : (
        <>
          <Select value={value || SEM_GUIA} onValueChange={(v) => onChange(v === SEM_GUIA ? "" : v)}>
            <SelectTrigger id="novo_guia"><SelectValue placeholder="Escolha a guia" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_GUIA}>Sem guia</SelectItem>
              {opcoes.map((o) => (
                <SelectItem key={o.itemId} value={o.itemId}>
                  Nº {o.number} · {o.specialtyName} · até {dataBR(o.validUntil)} · {o.usedSessions} utilizadas · {o.reservedSessions + o.pendingSessions} reservadas · {o.remainingSessions} disponíveis
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {opcoes.length > 1 && !value ? "Há mais de uma guia compatível: escolha uma para reservar a sessão, ou deixe sem guia." : value ? "Ao salvar, 1 sessão fica reservada (não conta como realizada)." : "Sem guia: sem cobertura de convênio confirmada."}
          </p>
        </>
      )}
    </div>
  );
}
