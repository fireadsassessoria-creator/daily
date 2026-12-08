import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  LogIn,
  Plus,
  UserPlus,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import { HomeInsights } from "@/components/app/HomeInsights";
import { PageHeader, EmptyState, RequireContext } from "@/components/app/Page";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { firstNameOf, useAuth } from "@/lib/auth";
import { usePrototypeStore } from "@/lib/data/store";
import { colorCss } from "@/lib/data/types";
import {
  dayISO,
  describeAgendaError,
  formatDayLong,
  listAppointments,
  STATUS_LABEL,
  timeLabel,
  type Appointment,
} from "@/lib/data/agenda";

export const Route = createFileRoute("/_authenticated/home")({
  head: () => ({
    meta: [
      { title: "Início — Daily" },
      {
        name: "description",
        content:
          "Resumo operacional do dia: atendimentos, confirmações, chegadas e prioridades da clínica selecionada.",
      },
      { property: "og:title", content: "Início — Daily" },
      {
        property: "og:description",
        content: "Resumo operacional do dia da clínica selecionada, com agenda de hoje e prioridades.",
      },
    ],
  }),
  component: () => (
    <AppShell>
      <RequireContext>
        <HomePage />
      </RequireContext>
    </AppShell>
  ),
});

function saudacao(now = new Date()): string {
  const hora = Number(
    new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).format(now),
  );
  if (hora >= 5 && hora < 12) return "Bom dia";
  if (hora >= 12 && hora < 18) return "Boa tarde";
  return "Boa noite";
}

function statusTone(status: string): string {
  if (status === "cancelado") return "border-status-inactive-bg bg-status-inactive-bg text-status-inactive";
  if (status === "chegou" || status === "em_atendimento") return "border-status-progress-bg bg-status-progress-bg text-status-progress";
  if (status === "concluido") return "border-status-completed-bg bg-status-completed-bg text-status-completed";
  if (status === "faltou") return "border-status-cancelled-bg bg-status-cancelled-bg text-status-cancelled";
  if (status === "agendado") return "border-status-pending-bg bg-status-pending-bg text-status-pending";
  if (status === "confirmado") return "border-status-confirmed-bg bg-status-confirmed-bg text-status-confirmed";
  return "border-border bg-surface";
}

function HomePage() {
  const { user } = useAuth();
  const { clinic, module, modules, professionals, canInModule } = usePrototypeStore();
  const navigate = useNavigate();

  const hoje = useMemo(() => dayISO(new Date()), []);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const visiveis = useMemo(
    () => modules.filter((m) => m.active && canInModule("agenda.ver", m.id)),
    [modules, canInModule],
  );
  const escopo = useMemo(
    () => (module ? visiveis.filter((m) => m.id === module.id) : visiveis),
    [visiveis, module],
  );
  const escopoIds = useMemo(() => escopo.map((m) => m.id), [escopo]);

  const podeAgendar = useMemo(
    () => modules.some((m) => m.active && canInModule("agenda.criar", m.id)),
    [modules, canInModule],
  );
  const podeCadastrarPaciente = useMemo(
    () => modules.some((m) => m.active && canInModule("pacientes.criar", m.id)),
    [modules, canInModule],
  );

  const carregar = useCallback(async () => {
    if (!clinic || escopoIds.length === 0) {
      setAppointments([]);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const lista = await listAppointments({
        clinicId: clinic.id,
        moduleIds: escopoIds,
        fromDay: hoje,
        toDay: hoje,
      });
      setAppointments(lista);
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
  }, [clinic, escopoIds, hoje]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const nomeProfissional = useCallback(
    (id: string) => professionals.find((p) => p.id === id)?.name ?? "Profissional",
    [professionals],
  );
  const corProfissional = useCallback(
    (id: string) => professionals.find((p) => p.id === id)?.color,
    [professionals],
  );
  const nomeModulo = useCallback((id: string) => modules.find((m) => m.id === id)?.name ?? "Módulo", [modules]);

  const doDia = useMemo(() => appointments.filter((a) => a.status !== "cancelado"), [appointments]);
  const aguardando = doDia.filter((a) => a.status === "agendado");
  const confirmados = doDia.filter((a) => a.status === "confirmado");
  const chegadas = doDia.filter((a) => a.status === "chegou" || a.status === "em_atendimento");
  const faltas = doDia.filter((a) => a.status === "faltou");

  const proximos = useMemo(
    () => [...doDia].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 6),
    [doDia],
  );

  const primeiroNome = useMemo(() => firstNameOf(user), [user]);


  const semAgenda = escopoIds.length === 0;

  const cards = [
    {
      key: "hoje",
      label: "Atendimentos de hoje",
      valor: doDia.length,
      icone: CalendarDays,
      micro: "Sem contar cancelados",
      tom: "text-foreground",
    },
    {
      key: "aguardando",
      label: "Aguardando confirmação",
      valor: aguardando.length,
      icone: Clock,
      micro: "Ainda com situação “Agendado”",
      tom: "text-warning-foreground",
    },
    {
      key: "confirmados",
      label: "Confirmados",
      valor: confirmados.length,
      icone: CalendarCheck,
      micro: "Presença confirmada pelo paciente",
      tom: "text-foreground",
    },
    {
      key: "chegadas",
      label: "Chegadas",
      valor: chegadas.length,
      icone: LogIn,
      micro: "Na recepção ou em atendimento",
      tom: "text-primary",
    },
  ] as const;

  return (
    <div className="min-w-0">
      <PageHeader
        title={primeiroNome ? `${saudacao()}, ${primeiroNome}` : saudacao()}
        description="Aqui está o resumo da sua operação hoje."
        actions={
          <>
            {podeAgendar ? (
              <Button onClick={() => navigate({ to: "/agenda" })}>
                <Plus aria-hidden className="size-4" />
                Novo agendamento
              </Button>
            ) : null}
            {podeCadastrarPaciente ? (
              <Button variant="outline" onClick={() => navigate({ to: "/pacientes" })}>
                <UserPlus aria-hidden className="size-4" />
                Novo paciente
              </Button>
            ) : null}
          </>
        }
      />

      {erro ? (
        <div role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
          {erro}
        </div>
      ) : null}

      {semAgenda ? (
        <EmptyState
          title="Sem agenda liberada para a sua conta"
          description="Você não tem permissão de ver a agenda em nenhum módulo ativo desta clínica, por isso o resumo do dia não é exibido. Peça ao proprietário ou a quem gerencia a equipe para revisar os seus acessos."
        />
      ) : (
        <>
          <section aria-label="Resumo de hoje" className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((c) => {
              const Icone = c.icone;
              return (
                <Link
                  key={c.key}
                  to="/agenda"
                  className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-muted-foreground">{c.label}</span>
                    <Icone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </div>
                  <p className={`mt-2 text-3xl font-bold tabular-nums ${c.tom}`}>
                    {carregando ? "—" : c.valor}
                  </p>
                  <p className="mt-1 truncate text-xs text-muted-foreground">{c.micro}</p>
                </Link>
              );
            })}
          </section>

          <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3">
            <section
              aria-label="Agenda de hoje"
              className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm lg:col-span-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">Agenda de hoje</h2>
                  <p className="truncate text-xs text-muted-foreground">{formatDayLong(hoje)}</p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link to="/agenda">Ver agenda completa</Link>
                </Button>
              </div>

              <div className="mt-3 min-w-0">
                {carregando ? (
                  <p className="py-6 text-sm text-muted-foreground">Carregando…</p>
                ) : proximos.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                    Nenhum atendimento para hoje nos módulos que você acompanha.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {proximos.map((a) => (
                      <li key={a.id} className="flex min-w-0 items-center gap-3 py-2.5">
                        <span className="w-12 shrink-0 text-sm font-semibold tabular-nums">
                          {timeLabel(a.startsAt)}
                        </span>
                        <span
                          aria-hidden
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: colorCss(corProfissional(a.professionalId) ?? "slate") }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{a.patientName}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {nomeProfissional(a.professionalId)} · {nomeModulo(a.moduleId)}
                          </span>
                        </span>
                        <Badge variant="outline" className={`shrink-0 ${statusTone(a.status)}`}>
                          {STATUS_LABEL[a.status]}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section
              aria-label="Prioridades de hoje"
              className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm"
            >
              <h2 className="text-base font-semibold">Prioridades de hoje</h2>
              <p className="text-xs text-muted-foreground">Baseado nos atendimentos de hoje.</p>

              <ul className="mt-3 space-y-2">
                <PriorityItem
                  icon={Clock}
                  label="Aguardando confirmação"
                  value={aguardando.length}
                  hint="Confirme com o paciente pela agenda."
                />
                <PriorityItem
                  icon={Users}
                  label="Na recepção ou em atendimento"
                  value={chegadas.length}
                  hint="Pacientes já presentes."
                />
                <PriorityItem
                  icon={AlertTriangle}
                  label="Faltas registradas hoje"
                  value={faltas.length}
                  hint="Considere reagendar pela agenda."
                />
              </ul>

              {!carregando && aguardando.length === 0 && chegadas.length === 0 && faltas.length === 0 ? (
                <p className="mt-3 flex items-start gap-2 rounded-lg border border-primary/20 bg-status-completed-bg p-3 text-xs text-status-completed">
                  <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
                  Nada pendente por aqui no momento.
                </p>
              ) : null}
            </section>
          </div>
        </>
      )}

      <HomeInsights />
    </div>
  );
}

function PriorityItem({
  icon: Icone,
  label,
  value,
  hint,
}: {
  icon: typeof Clock;
  label: string;
  value: number;
  hint: string;
}) {
  return (
    <li className="flex min-w-0 items-center gap-3 rounded-lg border border-border p-3">
      <Icone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{hint}</span>
      </span>
      <span className="shrink-0 text-lg font-bold tabular-nums">{value}</span>
    </li>
  );
}
