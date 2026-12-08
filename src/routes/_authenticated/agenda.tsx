import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ptBR } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { AppShell } from "@/components/app/AppShell";
import { PageHeader, EmptyState, RequireArea } from "@/components/app/Page";
import { AppointmentPanel, type AppointmentPreset } from "@/components/app/AppointmentPanel";
import { usePrototypeStore } from "@/lib/data/store";
import { DeletedAppointments } from "@/components/app/DeletedAppointments";
import { colorCss } from "@/lib/data/types";
import {
  ACTIVE_STATUSES,
  addDaysISO,
  dayISO,
  dayWindows,
  describeAgendaError,
  durationMinutes,
  formatDayLong,
  instantToZoned,
  isBlocked,
  listAppointments,
  listAvailability,
  listBlocks,
  minutesToHHMM,
  SLOT_MINUTES,
  STATUS_LABEL,
  timeLabel,
  weekdayOf,
  WEEKDAY_LABEL,
  zonedToInstant,
  type Appointment,
  type Availability,
  type Block,
} from "@/lib/data/agenda";

export const Route = createFileRoute("/_authenticated/agenda")({
  head: () => ({
    meta: [
      { title: "Agenda — Daily" },
      {
        name: "description",
        content:
          "Agenda operacional por profissional: dia e semana, disponibilidade, bloqueios, agendamento e chegada.",
      },
      { property: "og:title", content: "Agenda — Daily" },
      {
        property: "og:description",
        content: "Agenda por profissional com agendamento, remarcação, cancelamento e chegada.",
      },
    ],
  }),
  component: () => (
    <AppShell>
      <RequireArea area="agenda">
        <AgendaPage />
      </RequireArea>
    </AppShell>
  ),
});

/** Faixa padrão da grade do dia; se houver disponibilidade ou agendamento fora dela, a grade se estende. */
const GRID_START = 8 * 60;
const GRID_END = 18 * 60;

type ModoFiltro = "atendem" | "agendados" | "todos" | "manual";
const MODOS: ModoFiltro[] = ["atendem", "agendados", "todos", "manual"];

function statusTone(status: string): string {
  if (status === "cancelado") return "border-status-inactive bg-status-inactive-bg text-status-inactive";
  if (status === "chegou" || status === "em_atendimento") return "border-status-progress bg-status-progress-bg text-status-progress";
  if (status === "concluido") return "border-status-completed bg-status-completed-bg text-status-completed";
  if (status === "faltou") return "border-status-cancelled bg-status-cancelled-bg text-status-cancelled";
  if (status === "agendado") return "border-status-pending bg-status-pending-bg text-status-pending";
  if (status === "confirmado") return "border-status-confirmed bg-status-confirmed-bg text-status-confirmed";
  return "border-border bg-surface";
}

/**
 * Área de rolagem horizontal com barra duplicada no topo.
 * A barra superior fica sincronizada com o conteúdo, permitindo arrastar
 * sem precisar descer até o fim da grade (útil com muitos profissionais).
 */
function ScrollXWithTopBar({
  children,
  contentClassName,
  contentStyle,
  alturaLimitada = false,
}: {
  children: ReactNode;
  contentClassName?: string;
  contentStyle?: CSSProperties;
  /** Rola também na vertical dentro da área, para manter o cabeçalho visível. */
  alturaLimitada?: boolean;
}) {
  const topRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const lockRef = useRef(false);

  useEffect(() => {
    const top = topRef.current;
    const main = mainRef.current;
    const inner = innerRef.current;
    if (!top || !main || !inner) return;
    const spacer = top.firstElementChild as HTMLElement | null;
    const syncWidth = () => {
      if (spacer) spacer.style.width = `${inner.scrollWidth}px`;
    };
    syncWidth();
    const ro = new ResizeObserver(syncWidth);
    ro.observe(inner);
    const onMainScroll = () => {
      if (lockRef.current) {
        lockRef.current = false;
        return;
      }
      lockRef.current = true;
      top.scrollLeft = main.scrollLeft;
    };
    const onTopScroll = () => {
      if (lockRef.current) {
        lockRef.current = false;
        return;
      }
      lockRef.current = true;
      main.scrollLeft = top.scrollLeft;
    };
    main.addEventListener("scroll", onMainScroll, { passive: true });
    top.addEventListener("scroll", onTopScroll, { passive: true });
    return () => {
      ro.disconnect();
      main.removeEventListener("scroll", onMainScroll);
      top.removeEventListener("scroll", onTopScroll);
    };
  }, []);

  return (
    <div>
      <div ref={topRef} aria-hidden className="overflow-x-auto">
        <div className="h-3.5" />
      </div>
      <div
        ref={mainRef}
        className={
          alturaLimitada
            ? "max-h-[calc(100vh-17rem)] min-h-80 overflow-auto overscroll-contain"
            : "no-scrollbar-x overflow-x-auto overscroll-x-contain"
        }
      >
        <div ref={innerRef} className={contentClassName} style={contentStyle}>
          {children}
        </div>
      </div>
    </div>
  );
}

function AgendaPage() {
  const { clinic, module, modules, professionals, canInModule } = usePrototypeStore();
  const [dia, setDia] = useState<string>(() => dayISO(new Date()));
  const [vista, setVista] = useState<"dia" | "semana">("dia");
  const [modo, setModo] = useState<ModoFiltro>("atendem");
  const [manual, setManual] = useState<string[]>([]);
  const [busca, setBusca] = useState("");
  const [filtroCarregado, setFiltroCarregado] = useState<string | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [painel, setPainel] = useState<
    { tipo: "novo"; preset: AppointmentPreset } | { tipo: "editar"; appointment: Appointment } | null
  >(null);

  const visiveis = useMemo(
    () => modules.filter((m) => canInModule("agenda.ver", m.id)),
    [modules, canInModule],
  );
  const escopo = useMemo(
    () => (module ? visiveis.filter((m) => m.id === module.id) : visiveis),
    [visiveis, module],
  );
  const escopoIds = useMemo(() => escopo.map((m) => m.id), [escopo]);

  const inicioSemana = useMemo(() => addDaysISO(dia, -weekdayOf(dia)), [dia]);
  const diasSemana = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysISO(inicioSemana, i)),
    [inicioSemana],
  );
  const de = vista === "dia" ? dia : (diasSemana[0] as string);
  const ate = vista === "dia" ? dia : (diasSemana[6] as string);

  const ativos = useMemo(() => professionals.filter((p) => p.active), [professionals]);
  const podeCadastrarProfissional = useMemo(
    () => modules.some((m) => canInModule("profissionais.criar", m.id)),
    [modules, canInModule],
  );

  // Filtro de profissionais: lembrado por clínica neste navegador.
  const chaveFiltro = clinic ? `daily.agenda.filtro.${clinic.id}` : null;
  useEffect(() => {
    if (!chaveFiltro) return;
    let modoSalvo: ModoFiltro = "atendem";
    let manualSalvo: string[] = [];
    try {
      const v = JSON.parse(localStorage.getItem(chaveFiltro) ?? "null") as {
        modo?: unknown;
        manual?: unknown;
      } | null;
      if (v && MODOS.includes(v.modo as ModoFiltro)) modoSalvo = v.modo as ModoFiltro;
      if (v && Array.isArray(v.manual))
        manualSalvo = v.manual.filter((x): x is string => typeof x === "string");
    } catch {
      // sem acesso ao armazenamento do navegador: usa o padrão
    }
    setModo(modoSalvo);
    setManual(manualSalvo);
    setFiltroCarregado(chaveFiltro);
  }, [chaveFiltro]);
  useEffect(() => {
    if (!chaveFiltro || filtroCarregado !== chaveFiltro) return;
    try {
      localStorage.setItem(chaveFiltro, JSON.stringify({ modo, manual }));
    } catch {
      // sem acesso ao armazenamento do navegador: o filtro vale só nesta visita
    }
  }, [chaveFiltro, filtroCarregado, modo, manual]);

  const diasVisao = useMemo(() => (vista === "dia" ? [dia] : diasSemana), [vista, dia, diasSemana]);
  const atendemIds = useMemo(
    () =>
      new Set(
        ativos
          .filter((p) =>
            diasVisao.some((d) => dayWindows(availability, p.id, escopoIds, d).length > 0),
          )
          .map((p) => p.id),
      ),
    [ativos, diasVisao, availability, escopoIds],
  );
  const agendadosPorProfissional = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of appointments) {
      if (a.status === "cancelado" || !diasVisao.includes(instantToZoned(a.startsAt).day)) continue;
      m.set(a.professionalId, (m.get(a.professionalId) ?? 0) + 1);
    }
    return m;
  }, [appointments, diasVisao]);
  const visiveisIds = useMemo(() => {
    if (modo === "todos") return new Set(ativos.map((p) => p.id));
    if (modo === "manual") return new Set(manual);
    if (modo === "agendados") return new Set(agendadosPorProfissional.keys());
    return new Set([...atendemIds, ...agendadosPorProfissional.keys()]);
  }, [modo, manual, ativos, atendemIds, agendadosPorProfissional]);

  const colunas = ativos.filter((p) => visiveisIds.has(p.id));
  const ocultosComAgendamento = ativos.filter(
    (p) => agendadosPorProfissional.has(p.id) && !visiveisIds.has(p.id),
  );
  const listaFiltro = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase("pt-BR");
    return termo ? ativos.filter((p) => p.name.toLocaleLowerCase("pt-BR").includes(termo)) : ativos;
  }, [ativos, busca]);

  function marcarProfissional(id: string, marcar: boolean) {
    const atuais = ativos.filter((p) => visiveisIds.has(p.id)).map((p) => p.id);
    setManual(marcar ? [...new Set([...atuais, id])] : atuais.filter((i) => i !== id));
    setModo("manual");
  }
  function mostrarOcultosComAgendamento() {
    const atuais = ativos.filter((p) => visiveisIds.has(p.id)).map((p) => p.id);
    setManual([...new Set([...atuais, ...ocultosComAgendamento.map((p) => p.id)])]);
    setModo("manual");
  }

  // Grade do dia: 8h às 18h, estendida se houver disponibilidade ou agendamento fora da faixa.
  const slots = useMemo(() => {
    let inicio = GRID_START;
    let fim = GRID_END;
    for (const p of colunas) {
      for (const w of dayWindows(availability, p.id, escopoIds, dia)) {
        inicio = Math.min(inicio, w.start);
        fim = Math.max(fim, w.end);
      }
    }
    for (const a of appointments) {
      if (a.status === "cancelado" || !colunas.some((c) => c.id === a.professionalId)) continue;
      const ini = instantToZoned(a.startsAt);
      if (ini.day !== dia) continue;
      const fz = instantToZoned(a.endsAt);
      inicio = Math.min(inicio, ini.minutes);
      fim = Math.max(fim, fz.day === dia ? fz.minutes : 24 * 60);
    }
    inicio = Math.max(0, Math.floor(inicio / SLOT_MINUTES) * SLOT_MINUTES);
    fim = Math.min(24 * 60, Math.ceil(fim / SLOT_MINUTES) * SLOT_MINUTES);
    return Array.from(
      { length: (fim - inicio) / SLOT_MINUTES },
      (_, i) => inicio + i * SLOT_MINUTES,
    );
  }, [colunas, availability, escopoIds, dia, appointments]);

  const carregar = useCallback(async () => {
    if (!clinic || escopoIds.length === 0) {
      setAppointments([]);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const [ags, disp, blk] = await Promise.all([
        listAppointments({ clinicId: clinic.id, moduleIds: escopoIds, fromDay: de, toDay: ate }),
        listAvailability(clinic.id),
        listBlocks(clinic.id, de, ate),
      ]);
      setAppointments(ags);
      setAvailability(disp);
      setBlocks(blk);
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
  }, [clinic, escopoIds, de, ate]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name ?? "—";

  function cartao(a: Appointment, mostrarModulo: boolean) {
    return (
      <button
        key={a.id}
        type="button"
        onClick={() => setPainel({ tipo: "editar", appointment: a })}
        className={`w-full rounded-md border-l-[3px] px-2.5 py-2 text-left text-xs shadow-sm transition-shadow hover:shadow-panel ${statusTone(a.status)}`}
      >
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 truncate font-semibold text-foreground">{a.patientName}</span>
          {a.originAppointmentId ? (
            <span
              className={cn(
                badgeVariants({ variant: "outline" }),
                "min-h-0 shrink-0 bg-card px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground",
              )}
            >
              Retorno
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-muted-foreground">
          {timeLabel(a.startsAt)} · {durationMinutes(a.startsAt, a.endsAt)} min · {STATUS_LABEL[a.status]}
        </span>
        {mostrarModulo ? (
          <span className="block text-muted-foreground">Módulo {moduleName(a.moduleId)}</span>
        ) : null}
      </button>
    );
  }

  function celulaDia(profissionalId: string, slot: number) {
    const inicio = zonedToInstant(dia, slot);
    const fim = zonedToInstant(dia, slot + SLOT_MINUTES);
    const noSlot = appointments.filter(
      (a) =>
        a.professionalId === profissionalId &&
        a.status !== "cancelado" &&
        instantToZoned(a.startsAt).day === dia &&
        instantToZoned(a.startsAt).minutes >= slot &&
        instantToZoned(a.startsAt).minutes < slot + SLOT_MINUTES,
    );
    const janelaLivre = () => {
      if (isBlocked(blocks, profissionalId, inicio, fim)) return null;
      const j = dayWindows(availability, profissionalId, escopoIds, dia).find(
        (w) => slot >= w.start && slot + SLOT_MINUTES <= w.end,
      );
      return j && canInModule("agenda.criar", j.moduleId) ? j : null;
    };
    const encaixe = (moduleId: string) => (
      <button
        type="button"
        className="w-full rounded px-1.5 py-0.5 text-left text-[11px] text-muted-foreground hover:bg-accent/60 hover:text-foreground"
        onClick={() =>
          setPainel({
            tipo: "novo",
            preset: { moduleId, professionalId: profissionalId, day: dia, startMinute: slot, allowOverlap: true },
          })
        }
      >
        + Encaixe {minutesToHHMM(slot)}
      </button>
    );
    const ocupado = appointments.some(
      (a) =>
        a.professionalId === profissionalId &&
        a.status !== "cancelado" &&
        new Date(a.startsAt).getTime() < fim.getTime() &&
        new Date(a.endsAt).getTime() > inicio.getTime(),
    );
    if (noSlot.length > 0 || ocupado) {
      const j = janelaLivre();
      return (
        <div className={`space-y-1 p-1 ${noSlot.length === 0 ? "h-full bg-surface/60" : ""}`}>
          {noSlot.map((a) => cartao(a, !module))}
          {j ? encaixe(j.moduleId) : null}
        </div>
      );
    }
    if (isBlocked(blocks, profissionalId, inicio, fim)) {
      return (
        <div className="flex h-full items-center bg-muted/80 px-2 text-[11px] font-medium text-muted-foreground">Bloqueado</div>
      );
    }
    const janela = janelaLivre();
    if (!janela) return <div className="h-full bg-muted/30" aria-hidden />;
    return (
      <button
        type="button"
        className="h-full w-full px-2 text-left text-[11px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
        onClick={() =>
          setPainel({
            tipo: "novo",
            preset: {
              moduleId: janela.moduleId,
              professionalId: profissionalId,
              day: dia,
              startMinute: slot,
            },
          })
        }
      >
        Livre {minutesToHHMM(slot)}
      </button>
    );
  }

  const semAgendamentos = appointments.filter((a) => ACTIVE_STATUSES.includes(a.status)).length === 0;

  return (
    <>
      <PageHeader
        title="Agenda"
        description={
          module
            ? `Módulo ${module.name}. Horário de Brasília (America/São_Paulo).`
            : "Visão agregada: todos os módulos liberados para a sua conta, com o módulo indicado em cada cartão."
        }
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <ToggleGroup
              type="single"
              value={vista}
              onValueChange={(v) => v && setVista(v as "dia" | "semana")}
              variant="outline"
            >
              <ToggleGroupItem value="dia">Dia</ToggleGroupItem>
              <ToggleGroupItem value="semana">Semana</ToggleGroupItem>
            </ToggleGroup>
            <Button variant="outline" className="bg-card" onClick={() => setDia(dayISO(new Date()))}>
              Hoje
            </Button>
            <Button
              className="sm:ml-1"
              variant="outline"
              size="icon"
              aria-label={vista === "dia" ? "Dia anterior" : "Semana anterior"}
              onClick={() => setDia((d) => addDaysISO(d, vista === "dia" ? -1 : -7))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={vista === "dia" ? "Próximo dia" : "Próxima semana"}
              onClick={() => setDia((d) => addDaysISO(d, vista === "dia" ? 1 : 7))}
            >
              <ChevronRight className="size-4" />
            </Button>
            <Button
              onClick={() =>
                setPainel({
                  tipo: "novo",
                  preset: {
                    moduleId: module?.id ?? null,
                    day: dia,
                    startMinute: 9 * 60,
                  },
                })
              }
              disabled={!escopo.some((m) => canInModule("agenda.criar", m.id))}
            >
              <Plus className="size-4" aria-hidden />
              Novo agendamento
            </Button>
          </div>
        }
      />

      {erro ? (
        <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          {erro}
        </div>
      ) : null}

      <div className="grid min-w-0 gap-5 lg:grid-cols-[272px_minmax(0,1fr)]">
        {/* Em telas largas a coluna rola por conta própria, para a lista longa de
            profissionais não empurrar a grade para fora da tela. */}
        <aside className="space-y-4 lg:max-h-[calc(100vh-13.5rem)] lg:min-h-96 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          <section className="min-w-0 rounded-lg border border-border bg-card p-3 shadow-panel">
            <div className="mb-2 flex items-center gap-2 px-1">
              <CalendarDays className="size-4 text-primary" aria-hidden />
              <h2 className="text-sm font-semibold">Calendário</h2>
            </div>
            <Calendar
              mode="single"
              selected={new Date(`${dia}T12:00:00`)}
              onSelect={(d) => d && setDia(dayISO(d))}
              locale={ptBR}
              className="w-full min-w-0"
            />
          </section>

          <section className="rounded-lg border border-border bg-card p-4 shadow-panel">
            <div className="mb-3 flex items-center gap-2">
              <Users className="size-4 text-muted-foreground" aria-hidden />
              <h2 className="text-sm font-semibold">Profissionais</h2>
            </div>
            {ativos.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum profissional ativo.</p>
            ) : (
              <>
                <div className="mb-3 grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ["atendem", vista === "dia" ? "Atendem no dia" : "Atendem na semana"],
                      ["agendados", "Com agendamento"],
                      ["todos", "Todos"],
                    ] as const
                  ).map(([valor, rotulo]) => (
                    <Button
                      key={valor}
                      type="button"
                      size="sm"
                      variant={modo === valor ? "default" : "outline"}
                      className="h-8 px-2 text-xs"
                      aria-pressed={modo === valor}
                      onClick={() => setModo(valor)}
                    >
                      {rotulo}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant={modo === "manual" && manual.length === 0 ? "default" : "outline"}
                    className="h-8 px-2 text-xs"
                    onClick={() => {
                      setManual([]);
                      setModo("manual");
                    }}
                  >
                    Nenhum
                  </Button>
                </div>
                <Input
                  type="search"
                  placeholder="Buscar profissional"
                  aria-label="Buscar profissional"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  className="mb-2 h-9"
                />
                {ocultosComAgendamento.length > 0 ? (
                  <div className="mb-2 rounded-md border border-status-pending bg-status-pending-bg px-2.5 py-2 text-xs">
                    {ocultosComAgendamento.length === 1
                      ? "1 profissional com agendamento está oculto."
                      : `${ocultosComAgendamento.length} profissionais com agendamento estão ocultos.`}{" "}
                    <button
                      type="button"
                      className="font-medium text-primary underline-offset-2 hover:underline"
                      onClick={mostrarOcultosComAgendamento}
                    >
                      Mostrar
                    </button>
                  </div>
                ) : null}
                {listaFiltro.length === 0 ? (
                  <p className="px-1.5 text-sm text-muted-foreground">
                    Nenhum profissional encontrado.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {listaFiltro.map((p) => {
                      const qtd = agendadosPorProfissional.get(p.id) ?? 0;
                      return (
                        <li
                          key={p.id}
                          className="flex min-h-9 items-center gap-2 rounded-md px-1.5 hover:bg-muted/50"
                        >
                          <Checkbox
                            id={`f_${p.id}`}
                            checked={visiveisIds.has(p.id)}
                            onCheckedChange={(v) => marcarProfissional(p.id, v === true)}
                          />
                          <span
                            aria-hidden
                            className="inline-block size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: colorCss(p.color) }}
                          />
                          <Label
                            htmlFor={`f_${p.id}`}
                            className="min-w-0 flex-1 text-sm font-normal"
                          >
                            <span className="block truncate">{p.name}</span>
                            {!atendemIds.has(p.id) ? (
                              <span className="block text-[11px] text-muted-foreground">
                                {vista === "dia"
                                  ? "Não atende neste dia"
                                  : "Não atende nesta semana"}
                              </span>
                            ) : null}
                          </Label>
                          {qtd > 0 ? (
                            <span
                              className="shrink-0 text-xs tabular-nums text-muted-foreground"
                              title={`${qtd} agendamento(s) no período`}
                            >
                              {qtd}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </section>
          {clinic ? <DeletedAppointments clinicId={clinic.id} moduleIds={escopoIds} refreshKey={appointments} /> : null}
        </aside>

        <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card shadow-panel">
          <div className="flex flex-col gap-1 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="font-semibold first-letter:uppercase">
              {vista === "dia"
                ? formatDayLong(dia)
                : `Semana de ${formatDayLong(diasSemana[0] as string)}`}
            </h2>
            <span className="text-sm tabular-nums text-muted-foreground">
              {carregando ? "Carregando…" : `${appointments.length} agendamento(s)`}
            </span>
          </div>

          {ativos.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Nenhum profissional cadastrado neste contexto"
                description={
                  podeCadastrarProfissional
                    ? "A agenda organiza colunas por profissional. Cadastre profissionais e configure a disponibilidade para liberar horários."
                    : "A agenda organiza colunas por profissional. Nenhum profissional está disponível nos departamentos liberados para você."
                }
                {...(podeCadastrarProfissional
                  ? {
                      action: (
                        <Button asChild>
                          <Link to="/profissionais">Cadastrar profissional</Link>
                        </Button>
                      ),
                    }
                  : {})}
              />
            </div>

          ) : vista === "semana" ? (
            <div className="p-4">
              <ScrollXWithTopBar
                contentClassName="grid min-w-max gap-3"
                contentStyle={{ gridTemplateColumns: "repeat(7, minmax(150px, 1fr))" }}
              >
                {diasSemana.map((d) => {
                  const doDia = appointments
                    .filter((a) => instantToZoned(a.startsAt).day === d)
                    .filter((a) => colunas.some((c) => c.id === a.professionalId))
                    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
                  return (
                    <div key={d} className="space-y-2 rounded-md border border-border bg-background/40 p-2">
                      <div className="border-b border-border pb-2 text-xs font-semibold">
                        {WEEKDAY_LABEL[weekdayOf(d)]} {d.slice(8, 10)}/{d.slice(5, 7)}
                      </div>
                      {doDia.length === 0 ? (
                        <p className="rounded-md border border-dashed border-border p-2 text-xs text-muted-foreground">
                          Sem agendamentos
                        </p>
                      ) : (
                        doDia.map((a) => cartao(a, !module))
                      )}
                    </div>
                  );
                })}
              </ScrollXWithTopBar>
            </div>
          ) : (
            <ScrollXWithTopBar
              alturaLimitada
              contentClassName="min-w-max"
              contentStyle={{
                display: "grid",
                gridTemplateColumns: `72px repeat(${Math.max(colunas.length, 1)}, minmax(160px, 1fr))`,
              }}
            >
                 <div className="sticky left-0 top-0 z-30 border-b border-border bg-muted px-3 py-3 text-xs font-medium text-muted-foreground">
                  Horário
                </div>
                {colunas.map((p) => (
                  <div key={p.id} className="sticky top-0 z-20 border-b border-l border-border bg-muted px-3 py-3 text-sm font-semibold">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block h-4 w-1 rounded-full"
                        style={{ backgroundColor: colorCss(p.color) }}
                      />
                      {p.name}
                    </span>
                  </div>
                ))}
                {colunas.length === 0 ? (
                  <div className="border-b border-l border-border px-3 py-2 text-sm text-muted-foreground">
                    {modo === "atendem"
                      ? "Nenhum profissional atende neste dia"
                      : modo === "agendados"
                        ? "Nenhum profissional com agendamento neste dia"
                        : "Nenhum profissional selecionado no filtro"}
                  </div>
                ) : null}

                {slots.map((slot) => (
                  <div key={slot} className="contents">
                    <div className="sticky left-0 z-10 border-b border-border bg-card px-3 py-2 text-xs tabular-nums text-muted-foreground">
                      {minutesToHHMM(slot)}
                    </div>
                    {colunas.map((p) => (
                      <div key={`${p.id}_${slot}`} className="min-h-14 border-b border-l border-border bg-card">
                        {celulaDia(p.id, slot)}
                      </div>
                    ))}
                    {colunas.length === 0 ? <div className="border-b border-l border-border" /> : null}
                  </div>
                ))}
              </ScrollXWithTopBar>
          )}

          {!carregando && semAgendamentos && ativos.length > 0 ? (
            <div className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
              Nenhum agendamento neste período. Clique em um horário livre para agendar.
            </div>
          ) : null}
        </section>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline" className="border-status-pending bg-status-pending-bg text-status-pending">Agendado</Badge>
        <Badge variant="outline" className="border-status-progress bg-status-progress-bg text-status-progress">
          Chegou / em atendimento
        </Badge>
        <Badge variant="outline" className="border-status-cancelled bg-status-cancelled-bg text-status-cancelled">
          Faltou
        </Badge>
        <span>Situação também aparece em texto em cada cartão.</span>
      </div>

      {painel ? (
        <AppointmentPanel
          {...(painel.tipo === "editar"
            ? { appointment: painel.appointment }
            : { preset: painel.preset })}
          onClose={() => setPainel(null)}
          onChanged={() => void carregar()}
          onScheduleReturn={(origin) => {
            const z = instantToZoned(origin.endsAt);
            setPainel({
              tipo: "novo",
              preset: {
                moduleId: origin.moduleId,
                professionalId: origin.professionalId,
                day: addDaysISO(z.day, 7),
                startMinute: instantToZoned(origin.startsAt).minutes,
                patientId: origin.patientId,
                patientName: origin.patientName,
                originAppointmentId: origin.id,
              },
            });
          }}
        />
      ) : null}
    </>
  );
}
