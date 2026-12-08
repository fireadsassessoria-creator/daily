import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import {
  createAvailability,
  createBlock,
  deleteAvailability,
  deleteBlock,
  describeAgendaError,
  formatDayShort,
  hhmmToMinutes,
  listAvailability,
  listProfessionalBlocks,
  minutesToHHMM,
  timeLabel,
  WEEKDAY_LABEL,
  type Availability,
  type Block,
} from "@/lib/data/agenda";
import type { Professional } from "@/lib/data/types";

/**
 * Disponibilidade semanal por módulo e bloqueios pontuais do profissional.
 * Bloqueios valem para todos os módulos da mesma clínica.
 */
export function AvailabilityDialog({
  professional,
  onClose,
}: {
  professional: Professional;
  onClose: () => void;
}) {
  const { clinic, modules, canInModule } = usePrototypeStore();
  const [faixas, setFaixas] = useState<Availability[]>([]);
  const [bloqueios, setBloqueios] = useState<Block[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const modulosEditaveis = useMemo(
    () =>
      modules.filter(
        (m) => professional.moduleIds.includes(m.id) && canInModule("disponibilidade.gerenciar", m.id),
      ),
    [modules, professional, canInModule],
  );

  const [moduleId, setModuleId] = useState(modulosEditaveis[0]?.id ?? "");
  const [weekday, setWeekday] = useState("1");
  const [inicio, setInicio] = useState("08:00");
  const [fim, setFim] = useState("12:00");

  const [dataBloqueio, setDataBloqueio] = useState("");
  const [diaInteiro, setDiaInteiro] = useState(true);
  const [bloqInicio, setBloqInicio] = useState("08:00");
  const [bloqFim, setBloqFim] = useState("12:00");
  const [motivo, setMotivo] = useState("");

  const carregar = useCallback(async () => {
    if (!clinic) return;
    try {
      const [disp, blk] = await Promise.all([
        listAvailability(clinic.id),
        listProfessionalBlocks(clinic.id, professional.id),
      ]);
      setFaixas(disp.filter((d) => d.professionalId === professional.id));
      setBloqueios(blk);
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    }
  }, [clinic, professional.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function executar(fn: () => Promise<void>, sucesso: string) {
    if (busy) return;
    setBusy(true);
    setErro(null);
    try {
      await fn();
      toast.success(sucesso);
      await carregar();
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  function adicionarFaixa() {
    if (!clinic || !moduleId) return setErro("Escolha o módulo.");
    const s = hhmmToMinutes(inicio);
    const e = hhmmToMinutes(fim);
    if (s === null || e === null || e <= s) return setErro("Informe uma faixa válida (fim depois do início).");
    void executar(
      () =>
        createAvailability({
          clinicId: clinic.id,
          professionalId: professional.id,
          moduleId,
          weekday: Number(weekday),
          startMinute: s,
          endMinute: e,
        }),
      "Faixa de atendimento adicionada",
    );
  }

  function adicionarBloqueio() {
    if (!clinic) return;
    if (!dataBloqueio) return setErro("Informe a data do bloqueio.");
    const s = diaInteiro ? 0 : hhmmToMinutes(bloqInicio);
    const e = diaInteiro ? 24 * 60 : hhmmToMinutes(bloqFim);
    if (s === null || e === null || e <= s) return setErro("Informe um intervalo válido.");
    void executar(
      () =>
        createBlock({
          clinicId: clinic.id,
          professionalId: professional.id,
          day: dataBloqueio,
          startMinute: s,
          endMinute: e,
          reason: motivo,
        }),
      "Bloqueio registrado",
    );
  }

  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name ?? "—";
  const podeGerenciar = modulosEditaveis.length > 0;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Disponibilidade de {professional.name}</DialogTitle>
          <DialogDescription>
            Faixas de atendimento por dia da semana e módulo. Bloqueios valem em todos os módulos da
            clínica. Compromissos já marcados não são cancelados automaticamente.
          </DialogDescription>
        </DialogHeader>

        {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

        <section className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
          <h3 className="text-sm font-semibold">Faixas de atendimento</h3>
          {faixas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma faixa cadastrada: nenhum horário fica livre para agendamento.
            </p>
          ) : (
            <ul className="space-y-2">
              {faixas
                .slice()
                .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute)
                .map((f) => (
                  <li
                    key={f.id}
                    className="flex flex-col gap-2 rounded-xl border border-border bg-card px-3 py-3 text-sm shadow-panel sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span>
                      {WEEKDAY_LABEL[f.weekday]} · {minutesToHHMM(f.startMinute)}–{minutesToHHMM(f.endMinute)} ·{" "}
                      {moduleName(f.moduleId)}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy || !canInModule("disponibilidade.gerenciar", f.moduleId)}
                      onClick={() => void executar(() => deleteAvailability(f.id), "Faixa removida")}
                    >
                      Remover
                    </Button>
                  </li>
                ))}
            </ul>
          )}

          {podeGerenciar ? (
            <div className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-5">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="disp_mod">Módulo</Label>
                <Select value={moduleId} onValueChange={setModuleId}>
                  <SelectTrigger id="disp_mod">
                    <SelectValue placeholder="Módulo" />
                  </SelectTrigger>
                  <SelectContent>
                    {modulosEditaveis.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="disp_dia">Dia</Label>
                <Select value={weekday} onValueChange={setWeekday}>
                  <SelectTrigger id="disp_dia">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEKDAY_LABEL.map((label, i) => (
                      <SelectItem key={label} value={String(i)}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="disp_ini">Início</Label>
                <Input id="disp_ini" type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="disp_fim">Fim</Label>
                <Input id="disp_fim" type="time" value={fim} onChange={(e) => setFim(e.target.value)} />
              </div>
              <div className="sm:col-span-5">
                <Button type="button" onClick={adicionarFaixa} disabled={busy}>
                  Adicionar faixa
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Você não tem permissão para gerenciar a disponibilidade nos módulos deste profissional.
            </p>
          )}
        </section>

        <section className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
          <h3 className="text-sm font-semibold">Bloqueios pontuais</h3>
          {bloqueios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum bloqueio registrado.</p>
          ) : (
            <ul className="space-y-2">
              {bloqueios.map((b) => (
                <li
                  key={b.id}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-card px-3 py-3 text-sm shadow-panel sm:flex-row sm:items-center sm:justify-between"
                >
                  <span>
                    {formatDayShort(b.startsAt)} · {timeLabel(b.startsAt)}–{timeLabel(b.endsAt)}
                    {b.reason ? ` · ${b.reason}` : ""}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || !podeGerenciar}
                    onClick={() => void executar(() => deleteBlock(b.id), "Bloqueio removido")}
                  >
                    Remover
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {podeGerenciar ? (
            <div className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-panel sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="blq_data">Data</Label>
                <Input
                  id="blq_data"
                  type="date"
                  value={dataBloqueio}
                  onChange={(e) => setDataBloqueio(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="blq_tipo">Período</Label>
                <Select value={diaInteiro ? "dia" : "faixa"} onValueChange={(v) => setDiaInteiro(v === "dia")}>
                  <SelectTrigger id="blq_tipo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dia">Dia inteiro</SelectItem>
                    <SelectItem value="faixa">Faixa de horário</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {!diaInteiro ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="blq_ini">Início</Label>
                    <Input
                      id="blq_ini"
                      type="time"
                      value={bloqInicio}
                      onChange={(e) => setBloqInicio(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="blq_fim">Fim</Label>
                    <Input id="blq_fim" type="time" value={bloqFim} onChange={(e) => setBloqFim(e.target.value)} />
                  </div>
                </>
              ) : null}
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="blq_motivo">Motivo (opcional)</Label>
                <Input id="blq_motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              </div>
              <div className="sm:col-span-4">
                <Button type="button" onClick={adicionarBloqueio} disabled={busy}>
                  Registrar bloqueio
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </DialogContent>
    </Dialog>
  );
}
