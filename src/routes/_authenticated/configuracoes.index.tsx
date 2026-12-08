import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { PageHeader, EmptyState } from "@/components/app/Page";
import { MyProfileSection } from "@/components/app/MyProfileSection";
import { NoteTemplates } from "@/components/app/NoteTemplates";
import { AnamnesisTemplates } from "@/components/app/AnamnesisTemplates";
import { PlansSection } from "@/components/app/PlansSection";


import { reportResult } from "@/lib/data/feedback";
import { usePrototypeStore } from "@/lib/data/store";
import { PALETTE, DEFAULT_COLOR, colorCss, type ClinicModule } from "@/lib/data/types";

export const Route = createFileRoute("/_authenticated/configuracoes/")({
  head: () => ({
    meta: [
      { title: "Configurações da clínica — Daily" },
      {
        name: "description",
        content: "Editar nome da clínica, criar módulos com cor e especialidades livres por módulo.",
      },
      { property: "og:title", content: "Configurações da clínica — Daily" },
      {
        property: "og:description",
        content: "Configuração de clínica, módulos e especialidades do protótipo.",
      },
    ],
  }),
  component: ConfiguracoesClinica,
});

function ConfiguracoesClinica() {
  const {
    ready,
    clinic,
    modules,
    data,
    can,
    canInModule,
    isOwner,
    renameClinic,
    setModuleActive,
    deleteModule,
    createSpecialty,
    deleteSpecialty,
  } = usePrototypeStore();

  const [name, setName] = useState(clinic?.name ?? "");
  const [nameDirty, setNameDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [moduleDialog, setModuleDialog] = useState<ClinicModule | null | undefined>(undefined);
  const [specDraft, setSpecDraft] = useState<Record<string, string>>({});

  const podeEditarClinica = can("clinica.editar");
  const podeCriarModulo = can("modulos.criar");

  if (!ready) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  if (!clinic) {
    return (
      <EmptyState
        title="Nenhuma clínica"
        description="Crie a primeira clínica do protótipo para configurar módulos e especialidades."
        action={
          <Button asChild>
            <Link to="/onboarding">Criar clínica</Link>
          </Button>
        }
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Clínica e módulos"
        description="Ações desta tela: o nome da clínica vale para a clínica inteira; cada módulo é liberado e editado separadamente, conforme as suas permissões."
      />

      <MyProfileSection />

      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-panel">
        <h2 className="text-sm font-medium">Dados da clínica</h2>
        <p className="text-xs text-muted-foreground">Ação da clínica inteira.</p>
        {podeEditarClinica ? (
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || busy) return;
              setBusy(true);
              void (async () => {
                const res = await renameClinic(clinic.id, name);
                setBusy(false);
                if (reportResult(res, "Nome da clínica atualizado")) setNameDirty(false);
              })();
            }}
          >
            <div className="min-w-[240px] flex-1 space-y-1.5">
              <Label htmlFor="clinica-nome">Nome da clínica</Label>
              <Input
                id="clinica-nome"
                value={nameDirty ? name : clinic.name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameDirty(true);
                }}
              />
            </div>
            <Button type="submit" disabled={busy || !nameDirty || !name.trim()}>
              {busy ? "Salvando…" : "Salvar"}
            </Button>
          </form>
        ) : (
          <p className="mt-2 text-sm">
            {clinic.name}{" "}
            <span className="text-muted-foreground">— você não tem permissão para editar os dados da clínica.</span>
          </p>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-5 shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">Módulos</h2>
            <p className="text-xs text-muted-foreground">
              Ações por módulo. Inativar preserva o histórico; excluir só é possível sem registros vinculados.
              {isOwner ? "" : " Somente os módulos liberados para a sua conta aparecem aqui."}
            </p>
          </div>
          {podeCriarModulo ? <Button onClick={() => setModuleDialog(null)}>Novo módulo</Button> : null}
        </div>


        {modules.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Nenhum módulo liberado para a sua conta nesta clínica.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {modules.map((m) => {
              const specs = data.specialties.filter((s) => s.moduleId === m.id);
              const podeEditar = canInModule("modulos.editar", m.id);
              const podeInativar = canInModule("modulos.inativar", m.id);
              const podeExcluir = canInModule("modulos.excluir", m.id);
              const podeCriarEsp = canInModule("especialidades.criar", m.id);
              const podeExcluirEsp = canInModule("especialidades.excluir", m.id);
              return (
                <li
                  key={m.id}
                  className="min-w-0 rounded-xl border border-border bg-surface p-4 shadow-sm"
                  style={{ borderLeft: `4px solid ${colorCss(m.color)}` }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-medium">{m.name}</span>
                      <Badge
                        variant="outline"
                        className={m.active ? "border-status-completed-bg bg-status-completed-bg text-status-completed" : "border-status-inactive-bg bg-status-inactive-bg text-status-inactive"}
                      >
                        {m.active ? "Ativo" : "Inativo"}
                      </Badge>
                    </div>
                    <div className="flex gap-2">
                      {podeEditar ? (
                        <Button size="sm" variant="outline" onClick={() => setModuleDialog(m)}>
                          Editar
                        </Button>
                      ) : null}
                      {podeInativar ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            void (async () => {
                              const res = await setModuleActive(m.id, !m.active);
                              reportResult(res, m.active ? "Módulo inativado" : "Módulo reativado");
                            })();
                          }}
                        >
                          {m.active ? "Inativar" : "Reativar"}
                        </Button>
                      ) : null}
                      {podeExcluir ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            void (async () => {
                              const res = await deleteModule(m.id);
                              reportResult(res, "Módulo excluído");
                            })();
                          }}
                        >
                          Excluir
                        </Button>
                      ) : null}
                      {!podeEditar && !podeInativar && !podeExcluir ? (
                        <span className="text-xs text-muted-foreground">Somente leitura</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-3">
                    <p className="text-xs font-medium text-muted-foreground">Especialidades</p>
                    {specs.length === 0 ? (
                      <p className="mt-1 text-sm text-muted-foreground">
                        Nenhuma especialidade neste módulo.
                      </p>
                    ) : (
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {specs.map((s) => (
                          <li key={s.id}>
                            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs">
                              {s.name}
                              {podeExcluirEsp ? (
                                <button
                                  type="button"
                                  aria-label={`Remover especialidade ${s.name}`}
                                  className="text-muted-foreground hover:text-destructive"
                                  onClick={() => {
                                    void (async () => {
                                      const res = await deleteSpecialty(s.id);
                                      reportResult(res, "Especialidade removida");
                                    })();
                                  }}
                                >
                                  ×
                                </button>
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {podeCriarEsp ? (
                      <form
                        className="mt-3 flex flex-wrap gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const value = (specDraft[m.id] ?? "").trim();
                          if (!value) return;
                          void (async () => {
                            const res = await createSpecialty(m.id, value);
                            if (reportResult(res, "Especialidade adicionada"))
                              setSpecDraft((d) => ({ ...d, [m.id]: "" }));
                          })();
                        }}
                      >
                        <Input
                          aria-label={`Nova especialidade em ${m.name}`}
                          placeholder="Nome livre da especialidade"
                          className="max-w-xs"
                          value={specDraft[m.id] ?? ""}
                          onChange={(e) => setSpecDraft((d) => ({ ...d, [m.id]: e.target.value }))}
                        />
                        <Button type="submit" variant="outline" size="sm">
                          Adicionar
                        </Button>
                      </form>
                    ) : null}
                  </div>

                  {canInModule("prontuario.modelos_gerenciar", m.id) ? (
                    <>
                      <NoteTemplates clinicId={clinic.id} moduleId={m.id} moduleName={m.name} />
                      <AnamnesisTemplates clinicId={clinic.id} moduleId={m.id} moduleName={m.name} />
                    </>
                  ) : null}

                  {canInModule("planos.gerenciar", m.id) ? (
                    <PlansSection clinicId={clinic.id} moduleId={m.id} moduleName={m.name} />
                  ) : null}

                </li>

              );
            })}
          </ul>
        )}
      </section>


      {moduleDialog !== undefined ? (
        <ModuleDialog module={moduleDialog} onClose={() => setModuleDialog(undefined)} />
      ) : null}
    </>
  );
}

function ModuleDialog({
  module,
  onClose,
}: {
  module: ClinicModule | null;
  onClose: () => void;
}) {
  const { createModule, updateModule } = usePrototypeStore();
  const [name, setName] = useState(module?.name ?? "");
  const [color, setColor] = useState(module?.color ?? DEFAULT_COLOR);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{module ? "Editar módulo" : "Novo módulo"}</DialogTitle>
          <DialogDescription>
            Módulos são departamentos da clínica com nome livre e cor própria.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return setError("Informe o nome do módulo.");
            if (busy) return;
            setBusy(true);
            setError(null);
            void (async () => {
              const res = module
                ? await updateModule(module.id, { name, color })
                : await createModule({ name, color });
              setBusy(false);
              if (!res.ok) {
                setError(res.reason ?? "Não foi possível salvar.");
                return;
              }
              reportResult(res, module ? "Módulo atualizado" : "Módulo criado");
              onClose();
            })();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="mod-nome">Nome</Label>
            <Input
              id="mod-nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Fisioterapia"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mod-cor">Cor</Label>
            <Select value={color} onValueChange={setColor}>
              <SelectTrigger id="mod-cor">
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
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
