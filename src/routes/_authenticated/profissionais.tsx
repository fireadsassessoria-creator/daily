import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, LayoutGrid, List, Pencil, Search, UserPlus } from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import { PageHeader, EmptyState, RequireArea } from "@/components/app/Page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { AvailabilityDialog } from "@/components/app/AvailabilityDialog";
import { usePrototypeStore } from "@/lib/data/store";
import { PALETTE, DEFAULT_COLOR, colorCss, type Professional } from "@/lib/data/types";

export const Route = createFileRoute("/_authenticated/profissionais")({
  head: () => ({
    meta: [
      { title: "Profissionais — Daily" },
      {
        name: "description",
        content:
          "Cadastro de profissionais com módulos vinculados, especialidades, cor de agenda e conselho profissional opcional.",
      },
      { property: "og:title", content: "Profissionais — Daily" },
      {
        property: "og:description",
        content: "Cadastro funcional de profissionais do protótipo de gestão de clínicas.",
      },
    ],
  }),
  component: () => (
    <AppShell>
      <RequireArea area="profissionais">
        <ProfissionaisPage />
      </RequireArea>
    </AppShell>
  ),
});

const UFS = [
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO",
];

function ProfissionaisPage() {
  const { professionals, modules, module, data, clinic, canInModule, setProfessionalActive } =
    usePrototypeStore();
  const [view, setView] = useState<"cards" | "tabela">("cards");
  const [query, setQuery] = useState("");
  const [onlyActive, setOnlyActive] = useState(true);
  const [editing, setEditing] = useState<Professional | null | undefined>(undefined);
  const [agenda, setAgenda] = useState<Professional | null>(null);

  // Criar exige autoridade em pelo menos um módulo visível.
  const podeCriar = modules.some((m) => canInModule("profissionais.criar", m.id));
  // Alterar um profissional compartilhado exige autoridade em TODOS os módulos dele.
  const podeAlterar = (p: Professional, acao: "profissionais.editar" | "profissionais.inativar") =>
    p.moduleIds.length > 0 && p.moduleIds.every((id) => canInModule(acao, id));

  const list = useMemo(
    () =>
      professionals
        .filter((p) => (onlyActive ? p.active : true))
        .filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [professionals, onlyActive, query],
  );

  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name ?? "—";
  const specialtyName = (id: string) =>
    data.specialties.find((s) => s.id === id)?.name ?? "—";

  return (
    <>
      <PageHeader
        title="Profissionais"
        description={
          module
            ? `Mostrando profissionais do módulo ${module.name}.`
            : `Visão da clínica: profissionais dos módulos liberados para a sua conta em ${clinic?.name}.`
        }
        actions={podeCriar ? <Button onClick={() => setEditing(null)}><UserPlus aria-hidden className="size-4" />Novo profissional</Button> : undefined}
      />


      <div className="mb-5 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-panel sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-[200px] flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Buscar profissional"
            className="pl-8"
            placeholder="Buscar por nome"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
          <Switch id="ativos" checked={onlyActive} onCheckedChange={setOnlyActive} />
          <Label htmlFor="ativos" className="text-sm font-normal">
            Apenas ativos
          </Label>
        </div>
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(v) => v && setView(v as "cards" | "tabela")}
          variant="outline"
        >
          <ToggleGroupItem value="cards" aria-label="Ver em cartões">
            <LayoutGrid className="size-4" />
          </ToggleGroupItem>
          <ToggleGroupItem value="tabela" aria-label="Ver em tabela">
            <List className="size-4" />
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title="Nenhum profissional encontrado"
          description="Cadastre profissionais para organizar a agenda por coluna. Um mesmo profissional pode atuar em mais de um módulo da clínica, mantendo a mesma identidade."
          {...(podeCriar
            ? { action: <Button onClick={() => setEditing(null)}>Cadastrar profissional</Button> }
            : {})}
        />
      ) : view === "cards" ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <li
              key={p.id}
              className="relative overflow-hidden rounded-xl border border-border bg-card p-5 shadow-panel transition-colors hover:border-primary/25"
            >
              <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: colorCss(p.color) }} />
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-foreground"
                  >
                    {p.name.split(/\s+/).slice(0, 2).map((parte) => parte[0]).join("").toUpperCase()}
                  </span>
                  <div className="min-w-0">
                  <p className="truncate font-semibold">{p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.council
                      ? `${p.council.type} ${p.council.uf} ${p.council.number}`
                      : "Sem conselho informado"}
                  </p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={p.active ? "border-status-completed-bg bg-status-completed-bg text-status-completed" : "border-status-inactive-bg bg-status-inactive-bg text-status-inactive"}
                >
                  {p.active ? "Ativo" : "Inativo"}
                </Badge>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-3">
                {p.moduleIds.map((id) => (
                  <Badge key={id} variant="outline">
                    {moduleName(id)}
                  </Badge>
                ))}
              </div>
              {p.specialtyIds.length > 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {p.specialtyIds.map(specialtyName).join(" · ")}
                </p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {podeAlterar(p, "profissionais.editar") ? (
                    <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                      <Pencil aria-hidden className="size-3.5" />
                    Editar
                  </Button>
                ) : null}
                {p.moduleIds.some((id) => canInModule("disponibilidade.gerenciar", id)) ? (
                    <Button size="sm" variant="outline" onClick={() => setAgenda(p)}>
                      <CalendarClock aria-hidden className="size-3.5" />
                    Disponibilidade
                  </Button>
                ) : null}
                {podeAlterar(p, "profissionais.inativar") ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setProfessionalActive(p.id, !p.active);
                      toast.success(p.active ? "Profissional inativado" : "Profissional reativado");
                    }}
                  >
                    {p.active ? "Inativar" : "Reativar"}
                  </Button>
                ) : null}
                {!podeAlterar(p, "profissionais.editar") && !podeAlterar(p, "profissionais.inativar") ? (
                  <span className="text-xs text-muted-foreground">Somente leitura</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="max-w-full overflow-hidden rounded-xl border border-border bg-card shadow-panel">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Módulos</TableHead>
                <TableHead>Especialidades</TableHead>
                <TableHead>Conselho</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((p) => (
                <TableRow key={p.id} className="hover:bg-muted/30">
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block size-2.5 rounded-full"
                        style={{ backgroundColor: colorCss(p.color) }}
                      />
                      {p.name}
                    </span>
                  </TableCell>
                  <TableCell>{p.moduleIds.map(moduleName).join(", ")}</TableCell>
                  <TableCell>{p.specialtyIds.map(specialtyName).join(", ") || "—"}</TableCell>
                  <TableCell>
                    {p.council ? `${p.council.type} ${p.council.uf} ${p.council.number}` : "—"}
                  </TableCell>
                  <TableCell>{p.active ? "Ativo" : "Inativo"}</TableCell>
                  <TableCell className="text-right">
                    {p.moduleIds.some((id) => canInModule("disponibilidade.gerenciar", id)) ? (
                      <Button size="sm" variant="outline" onClick={() => setAgenda(p)}>
                        <CalendarClock aria-hidden className="size-3.5" />
                        Disponibilidade
                      </Button>
                    ) : null}
                    {podeAlterar(p, "profissionais.editar") ? (
                      <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                        Editar
                      </Button>
                    ) : null}
                    {podeAlterar(p, "profissionais.inativar") ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setProfessionalActive(p.id, !p.active);
                          toast.success(
                            p.active ? "Profissional inativado" : "Profissional reativado",
                          );
                        }}
                      >
                        {p.active ? "Inativar" : "Reativar"}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {editing !== undefined ? (
        <ProfessionalDialog professional={editing} onClose={() => setEditing(undefined)} />
      ) : null}

      {agenda ? <AvailabilityDialog professional={agenda} onClose={() => setAgenda(null)} /> : null}
    </>
  );
}

function ProfessionalDialog({
  professional,
  onClose,
}: {
  professional: Professional | null;
  onClose: () => void;
}) {
  const { modules, data, module, canInModule, saveProfessional } = usePrototypeStore();
  const perm = professional ? "profissionais.editar" : "profissionais.criar";
  // Só oferece módulos sobre os quais a conta tem autoridade; vínculos fora
  // disso permanecem intactos no servidor.
  const activeModules = modules.filter(
    (m) => (m.active || professional?.moduleIds.includes(m.id)) && canInModule(perm, m.id),
  );

  const [name, setName] = useState(professional?.name ?? "");
  const [moduleIds, setModuleIds] = useState<string[]>(
    professional?.moduleIds ?? (module ? [module.id] : []),
  );
  const [specialtyIds, setSpecialtyIds] = useState<string[]>(professional?.specialtyIds ?? []);
  const [color, setColor] = useState(professional?.color ?? DEFAULT_COLOR);
  const [hasCouncil, setHasCouncil] = useState(Boolean(professional?.council));
  const [councilType, setCouncilType] = useState(professional?.council?.type ?? "");
  const [councilUf, setCouncilUf] = useState(professional?.council?.uf ?? "");
  const [councilNumber, setCouncilNumber] = useState(professional?.council?.number ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Mesmo identificador em reenvios: o servidor não duplica o cadastro.
  const requestId = useRef<string>(crypto.randomUUID());

  const compatible = data.specialties.filter((s) => moduleIds.includes(s.moduleId));

  function toggleModule(id: string, on: boolean) {
    setModuleIds((prev) => {
      const next = on ? [...prev, id] : prev.filter((m) => m !== id);
      setSpecialtyIds((sel) =>
        sel.filter((sid) => {
          const spec = data.specialties.find((s) => s.id === sid);
          return spec ? next.includes(spec.moduleId) : false;
        }),
      );
      return next;
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Informe o nome do profissional.");
    if (moduleIds.length === 0) return setError("Vincule ao menos um módulo.");
    if (hasCouncil && (!councilType.trim() || !councilUf || !councilNumber.trim()))
      return setError("Preencha tipo, UF e número do conselho, ou desative o conselho.");

    if (busy) return;
    setBusy(true);
    setError(null);
    void (async () => {
      const res = await saveProfessional({
        id: professional?.id,
        name,
        moduleIds,
        specialtyIds,
        color,
        council: hasCouncil
          ? { type: councilType.trim(), uf: councilUf, number: councilNumber.trim() }
          : undefined,
        requestId: professional ? undefined : requestId.current,
      });
      setBusy(false);
      if (!res.ok) {
        setError(res.reason ?? "Não foi possível salvar.");
        return;
      }
      if (res.outcome === "salvo-sem-atualizar") {
        toast.warning("Cadastro gravado", { description: res.reason });
      } else {
        toast.success(professional ? "Profissional atualizado" : "Profissional cadastrado");
      }
      onClose();
    })();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{professional ? "Editar profissional" : "Novo profissional"}</DialogTitle>
          <DialogDescription>
            O cadastro de profissional não cria usuário com login. Contas e permissões entram na
            etapa 2.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="nome">Nome</Label>
            <Input id="nome" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>

          <fieldset className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
            <legend className="text-sm font-medium">Módulos da clínica</legend>
            {activeModules.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum módulo ativo.{" "}
                <Link to="/configuracoes" className="underline">
                  Criar módulo
                </Link>
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {activeModules.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={moduleIds.includes(m.id)}
                      onCheckedChange={(v) => toggleModule(m.id, Boolean(v))}
                    />
                    <span
                      aria-hidden
                      className="inline-block size-2.5 rounded-full"
                      style={{ backgroundColor: colorCss(m.color) }}
                    />
                    {m.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <fieldset className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
            <legend className="text-sm font-medium">Especialidades compatíveis</legend>
            {compatible.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma especialidade cadastrada nos módulos selecionados.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {compatible.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={specialtyIds.includes(s.id)}
                      onCheckedChange={(v) =>
                        setSpecialtyIds((prev) =>
                          v ? [...prev, s.id] : prev.filter((i) => i !== s.id),
                        )
                      }
                    />
                    {s.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="cor-agenda">Cor na agenda</Label>
            <Select value={color} onValueChange={setColor}>
              <SelectTrigger id="cor-agenda">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PALETTE.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block size-2.5 rounded-full"
                        style={{ backgroundColor: c.css }}
                      />
                      {c.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
            <div className="flex items-center gap-2">
              <Switch id="conselho" checked={hasCouncil} onCheckedChange={setHasCouncil} />
              <Label htmlFor="conselho" className="text-sm font-normal">
                Informar conselho profissional (opcional)
              </Label>
            </div>
            {hasCouncil ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_100px_1fr]">
                <div className="space-y-1.5">
                  <Label htmlFor="tipo">Tipo</Label>
                  <Input
                    id="tipo"
                    list="conselhos"
                    placeholder="CRO, CRM, CREFITO…"
                    value={councilType}
                    onChange={(e) => setCouncilType(e.target.value)}
                  />
                  <datalist id="conselhos">
                    <option value="CRO" />
                    <option value="CRM" />
                    <option value="CREFITO" />
                    <option value="CRP" />
                    <option value="COREN" />
                    <option value="CRN" />
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="uf">UF</Label>
                  <Select value={councilUf} onValueChange={setCouncilUf}>
                    <SelectTrigger id="uf">
                      <SelectValue placeholder="UF" />
                    </SelectTrigger>
                    <SelectContent>
                      {UFS.map((uf) => (
                        <SelectItem key={uf} value={uf}>
                          {uf}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="numero">Número</Label>
                  <Input
                    id="numero"
                    value={councilNumber}
                    onChange={(e) => setCouncilNumber(e.target.value)}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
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
