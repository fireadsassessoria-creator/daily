import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import { PageHeader, EmptyState, RequireArea } from "@/components/app/Page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BudgetsSection } from "@/components/app/BudgetsSection";
import { PatientPlansSection } from "@/components/app/PatientPlansSection";
import { PatientAuthorizationsSection } from "@/components/app/PatientAuthorizationsSection";

import { PatientDialog } from "@/components/app/PatientDialog";
import { formatPhone } from "@/lib/phone";

import { ClinicalTimeline } from "@/components/app/ClinicalNotes";
import { AuditTrail } from "@/components/app/AuditTrail";

import { usePrototypeStore } from "@/lib/data/store";
import {
  describeAgendaError,
  durationMinutes,
  formatDayShort,
  listPatientAppointments,
  listPatients,
  setPatientActive,
  STATUS_LABEL,
  timeLabel,
  type Appointment,
  type Patient,
} from "@/lib/data/agenda";

export const Route = createFileRoute("/_authenticated/pacientes")({
  head: () => ({
    meta: [
      { title: "Pacientes — Daily" },
      {
        name: "description",
        content: "Cadastro de pacientes por clínica e módulo, com busca, filtros, ficha e histórico.",
      },
      { property: "og:title", content: "Pacientes — Daily" },
      {
        property: "og:description",
        content: "Lista de pacientes por módulo, com ficha, próximos agendamentos e histórico.",
      },
    ],
  }),
  component: () => (
    <AppShell>
      <RequireArea area="pacientes">
        <PacientesPage />
      </RequireArea>
    </AppShell>
  ),
});

const TAMANHO = 20;

function PacientesPage() {
  const { module, modules, canInModule } = usePrototypeStore();
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [situacao, setSituacao] = useState<"todos" | "ativos" | "inativos">("ativos");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [pagina, setPagina] = useState(0);
  const [rows, setRows] = useState<Patient[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState<Patient | null | undefined>(undefined);
  const [ficha, setFicha] = useState<Patient | null>(null);

  const escopo = useMemo(
    () => (module ? [module] : modules).filter((m) => canInModule("pacientes.ver", m.id)),
    [module, modules, canInModule],
  );
  const escopoIds = useMemo(() => escopo.map((m) => m.id), [escopo]);
  const podeCriar = escopo.some((m) => canInModule("pacientes.criar", m.id));

  useEffect(() => {
    const t = window.setTimeout(() => {
      setTermo(busca);
      setPagina(0);
    }, 300);
    return () => window.clearTimeout(t);
  }, [busca]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const r = await listPatients({
        moduleIds: escopoIds,
        search: termo,
        situacao,
        from: de || undefined,
        to: ate || undefined,
        page: pagina,
        pageSize: TAMANHO,
      });
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      setErro(describeAgendaError(e instanceof Error ? e.message : String(e)));
    } finally {
      setCarregando(false);
    }
  }, [escopoIds, termo, situacao, de, ate, pagina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name ?? "—";
  const ultimaPagina = Math.max(0, Math.ceil(total / TAMANHO) - 1);

  async function alternarSituacao(p: Patient) {
    try {
      await setPatientActive(p.id, !p.active);
      toast.success(p.active ? "Paciente inativado" : "Paciente reativado");
      await carregar();
    } catch (e) {
      toast.error(describeAgendaError(e instanceof Error ? e.message : String(e)));
    }
  }

  return (
    <>
      <PageHeader
        title="Pacientes"
        description={
          module
            ? `Módulo ${module.name}. Cadastros não são unidos entre módulos.`
            : "Todos os módulos liberados para a sua conta. O cadastro pertence sempre a um módulo."
        }
        actions={podeCriar ? <Button onClick={() => setEditando(null)}>Novo paciente</Button> : undefined}
      />

      <section
        aria-label="Filtros de pacientes"
        className="mb-5 grid gap-3 rounded-lg border border-border bg-card p-4 shadow-panel sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Buscar paciente por nome ou telefone"
            className="pl-8"
            placeholder="Nome ou telefone"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <div>
          <Select
            value={situacao}
            onValueChange={(v) => {
              setSituacao(v as typeof situacao);
              setPagina(0);
            }}
          >
            <SelectTrigger aria-label="Situação">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ativos">Somente ativos</SelectItem>
              <SelectItem value="inativos">Somente inativos</SelectItem>
              <SelectItem value="todos">Todas as situações</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pac_de" className="text-xs text-muted-foreground">
            Cadastro de
          </Label>
          <Input
            id="pac_de"
            type="date"
            value={de}
            onChange={(e) => {
              setDe(e.target.value);
              setPagina(0);
            }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pac_ate" className="text-xs text-muted-foreground">
            Cadastro até
          </Label>
          <Input
            id="pac_ate"
            type="date"
            value={ate}
            onChange={(e) => {
              setAte(e.target.value);
              setPagina(0);
            }}
          />
        </div>
      </section>

      {erro ? (
        <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          {erro}
        </div>
      ) : null}

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : rows.length === 0 ? (
        <EmptyState
          title="Nenhum paciente encontrado"
          description={
            termo || de || ate || situacao !== "ativos"
              ? "Nenhum cadastro corresponde aos filtros aplicados neste módulo."
              : "Ainda não há pacientes cadastrados neste contexto. Cadastre o primeiro ou crie durante o agendamento."
          }
          action={podeCriar ? <Button onClick={() => setEditando(null)}>Novo paciente</Button> : undefined}
        />
      ) : (
        <div className="max-w-full overflow-hidden rounded-lg border border-border bg-card shadow-panel">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Telefone</TableHead>
                <TableHead>Módulo</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id} className="h-14">
                  <TableCell className="font-semibold text-foreground">{p.name}</TableCell>
                  <TableCell>{p.phone ? formatPhone(p.phone) : "—"}</TableCell>
                  <TableCell>{moduleName(p.moduleId)}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={p.active ? "border-status-completed-bg bg-status-completed-bg text-status-completed" : "border-status-inactive-bg bg-status-inactive-bg text-status-inactive"}
                    >
                      {p.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setFicha(p)}>
                        Ficha
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!canInModule("pacientes.editar", p.moduleId)}
                        onClick={() => setEditando(p)}
                      >
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!canInModule("pacientes.inativar", p.moduleId)}
                        onClick={() => void alternarSituacao(p)}
                      >
                        {p.active ? "Inativar" : "Reativar"}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-sm text-muted-foreground">
            <span>
              {total} cadastro(s) · página {pagina + 1} de {ultimaPagina + 1}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={pagina === 0}
                onClick={() => setPagina((p) => Math.max(0, p - 1))}
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina >= ultimaPagina}
                onClick={() => setPagina((p) => p + 1)}
              >
                Próxima
              </Button>
            </div>
          </div>
        </div>
      )}

      {editando !== undefined ? (
        <PatientDialog
          patient={editando}
          onClose={() => setEditando(undefined)}
          onSaved={() => void carregar()}
        />
      ) : null}

      {ficha ? <FichaPaciente patient={ficha} onClose={() => setFicha(null)} /> : null}
    </>
  );
}

function FichaPaciente({ patient, onClose }: { patient: Patient; onClose: () => void }) {
  const { modules } = usePrototypeStore();
  const [aba, setAba] = useState<
    "resumo" | "agendamentos" | "prontuario" | "convenios" | "orcamentos"
  >("resumo");

  const [ags, setAgs] = useState<Appointment[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void listPatientAppointments(patient.id)
      .then((r) => vivo && setAgs(r))
      .catch((e) => vivo && setErro(describeAgendaError(e instanceof Error ? e.message : String(e))));
    return () => {
      vivo = false;
    };
  }, [patient.id]);

  const agora = Date.now();
  const proximos = (ags ?? [])
    .filter((a) => new Date(a.startsAt).getTime() >= agora && a.status !== "cancelado")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const historico = (ags ?? []).filter(
    (a) => new Date(a.startsAt).getTime() < agora || a.status === "cancelado",
  );

  const linha = (a: Appointment) => (
    <li key={a.id} className="rounded-md border border-border px-3 py-2 text-sm">
      <span className="font-medium">
        {formatDayShort(a.startsAt)} às {timeLabel(a.startsAt)}
      </span>{" "}
      · {durationMinutes(a.startsAt, a.endsAt)} min · {STATUS_LABEL[a.status]}
      <span className="block text-xs text-muted-foreground">
        Módulo {modules.find((m) => m.id === a.moduleId)?.name ?? "—"}
        {a.cancelReason ? ` · motivo: ${a.cancelReason}` : ""}
      </span>
    </li>
  );

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <SheetHeader className="shrink-0 border-b border-border bg-card px-5 py-5 pr-14 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <SheetTitle className="text-xl">{patient.name}</SheetTitle>
              <SheetDescription className="mt-1">
                Ficha do módulo {modules.find((m) => m.id === patient.moduleId)?.name ?? "—"}.
              </SheetDescription>
            </div>
            <Badge
              variant="outline"
              className={patient.active ? "border-status-completed-bg bg-status-completed-bg text-status-completed" : "border-status-inactive-bg bg-status-inactive-bg text-status-inactive"}
            >
              {patient.active ? "Ativo" : "Inativo"}
            </Badge>
          </div>
        </SheetHeader>

        <Tabs
          value={aba}
          onValueChange={(v) => setAba(v as typeof aba)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="shrink-0 overflow-x-auto border-b border-border bg-card px-5 py-3 sm:px-6">
            <TabsList aria-label="Seções da ficha" className="h-auto min-w-max justify-start bg-muted/70">
              <TabsTrigger value="resumo">Resumo</TabsTrigger>
              <TabsTrigger value="agendamentos">Agendamentos</TabsTrigger>
              <TabsTrigger value="prontuario">Prontuário</TabsTrigger>
              <TabsTrigger value="convenios">Convênios</TabsTrigger>
              <TabsTrigger value="orcamentos">Orçamentos</TabsTrigger>

            </TabsList>
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">

        <TabsContent value="resumo" className="mt-0">
          <section className="grid gap-3 text-sm sm:grid-cols-2">
            <h3 className="sr-only">Dados</h3>
            <div className="rounded-lg border border-border bg-card p-4">
              <span className="block text-xs text-muted-foreground">Telefone</span>
              <span className="mt-1 block font-medium">{patient.phone ? formatPhone(patient.phone) : "—"}</span>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <span className="block text-xs text-muted-foreground">Nascimento</span>
              <span className="mt-1 block font-medium">
                {patient.birthDate ? patient.birthDate.split("-").reverse().join("/") : "—"}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <span className="block text-xs text-muted-foreground">Idade</span>
              <span className="mt-1 block font-medium">{idadeTexto(patient.birthDate)}</span>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <span className="block text-xs text-muted-foreground">E-mail</span>
              <span className="mt-1 block break-words font-medium">{patient.email ?? "—"}</span>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <span className="block text-xs text-muted-foreground">Situação</span>
              <span className="mt-1 block font-medium">{patient.active ? "Ativo" : "Inativo"}</span>
            </div>
            {patient.notes ? (
              <div className="rounded-lg border border-border bg-card p-4 sm:col-span-2">
                <span className="block text-xs text-muted-foreground">Observação</span>
                <p className="mt-1 whitespace-pre-wrap text-foreground">{patient.notes}</p>
              </div>
            ) : null}
            <div className="rounded-lg border border-border bg-card p-4">
              <span className="block text-xs text-muted-foreground">Atendimento</span>
              <span className="mt-1 block font-medium">
                {patient.payerType === "convenio" ? "Convênio" : patient.payerType === "particular" ? "Particular" : "Particular (padrão)"}
              </span>
            </div>
            <div className="sm:col-span-2">
              <AuditTrail entity="patient" entityId={patient.id} />
            </div>
          </section>
        </TabsContent>

        <TabsContent value="agendamentos" className="mt-0 space-y-5">
          <>
            {erro ? <p className="text-sm text-destructive">{erro}</p> : null}
            <section className="space-y-2 rounded-lg border border-border bg-card p-4">
              <h3 className="text-sm font-semibold">Próximos agendamentos</h3>
              {ags === null ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : proximos.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum agendamento futuro.</p>
              ) : (
                <ul className="space-y-2">{proximos.map(linha)}</ul>
              )}
            </section>

            <section className="space-y-2 rounded-lg border border-border bg-card p-4">
              <h3 className="text-sm font-semibold">Histórico</h3>
              {ags === null ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : historico.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sem atendimentos anteriores.</p>
              ) : (
                <ul className="space-y-2">{historico.map(linha)}</ul>
              )}
            </section>
          </>
        </TabsContent>

        <TabsContent value="prontuario" className="mt-0">
          <ClinicalTimeline patientId={patient.id} patientName={patient.name} moduleId={patient.moduleId} />
        </TabsContent>

        <TabsContent value="convenios" className="mt-0">
          <PatientPlansSection patientId={patient.id} moduleId={patient.moduleId} />
          <PatientAuthorizationsSection patientId={patient.id} moduleId={patient.moduleId} />
        </TabsContent>

        <TabsContent value="orcamentos" className="mt-0">

          <BudgetsSection patientId={patient.id} moduleId={patient.moduleId} />
        </TabsContent>
          </div>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}


function idadeTexto(birth?: string | null): string {
  if (!birth) return "—";
  const [y, m, d] = birth.split("-").map(Number);
  if (!y || !m || !d) return "—";
  const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  let meses = (hoje.getFullYear() - y) * 12 + (hoje.getMonth() + 1 - m);
  if (hoje.getDate() < d) meses -= 1;
  if (meses < 0) return "—";
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  if (anos === 0) return resto === 1 ? "1 mês" : `${resto} meses`;
  const a = anos === 1 ? "1 ano" : `${anos} anos`;
  if (anos < 3 && resto > 0) return `${a} e ${resto === 1 ? "1 mês" : `${resto} meses`}`;
  return a;
}
