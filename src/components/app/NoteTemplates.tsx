/**
 * Etapa 4A — modelos de evolução por módulo (compacto, dentro das configurações).
 * Alterar um modelo não modifica evoluções já gravadas.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  describeClinicalError,
  listNoteTemplates,
  saveNoteTemplate,
  type NoteTemplate,
} from "@/lib/data/clinical";

function erroTexto(e: unknown): string {
  return describeClinicalError(e instanceof Error ? e.message : String(e));
}

export function NoteTemplates({
  clinicId,
  moduleId,
  moduleName,
}: {
  clinicId: string;
  moduleId: string;
  moduleName: string;
}) {
  const [itens, setItens] = useState<NoteTemplate[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [texto, setTexto] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      setItens(await listNoteTemplates(clinicId, moduleId, false));
    } catch (e) {
      setErro(erroTexto(e));
      setItens([]);
    }
  }, [clinicId, moduleId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function gravar() {
    if (busy || nome.trim() === "") return;
    setBusy(true);
    setErro(null);
    try {
      await saveNoteTemplate({
        clinicId,
        moduleId,
        name: nome.trim(),
        body: texto,
        templateId: editando,
        active: true,
      });
      toast.success(editando ? "Modelo atualizado" : "Modelo criado");
      setNome("");
      setTexto("");
      setEditando(null);
      await carregar();
    } catch (e) {
      setErro(erroTexto(e));
    } finally {
      setBusy(false);
    }
  }

  async function alternar(t: NoteTemplate) {
    setBusy(true);
    try {
      await saveNoteTemplate({
        clinicId,
        moduleId,
        name: t.name,
        body: t.body,
        templateId: t.id,
        active: !t.active,
      });
      await carregar();
    } catch (e) {
      setErro(erroTexto(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-3">
      <p className="text-xs font-medium text-muted-foreground">Modelos de evolução</p>

      {itens === null ? (
        <p className="mt-1 text-sm text-muted-foreground">Carregando…</p>
      ) : itens.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">Nenhum modelo neste módulo.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {itens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-2">
                {t.name}
                {t.active ? null : <Badge variant="outline">Inativo</Badge>}
              </span>
              <span className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setEditando(t.id);
                    setNome(t.name);
                    setTexto(t.body);
                  }}
                >
                  Editar
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void alternar(t)}>
                  {t.active ? "Inativar" : "Reativar"}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {erro ? <p className="mt-2 text-sm text-destructive">{erro}</p> : null}

      <div className="mt-3 space-y-2">
        <div className="space-y-1.5">
          <Label htmlFor={`mod_nome_${moduleId}`} className="text-xs">
            {editando ? "Editando modelo" : `Novo modelo em ${moduleName}`}
          </Label>
          <Input
            id={`mod_nome_${moduleId}`}
            maxLength={80}
            placeholder="Nome do modelo"
            className="max-w-xs"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
        </div>
        <Textarea
          aria-label="Texto-base do modelo (opcional)"
          rows={3}
          maxLength={20000}
          placeholder="Texto-base (opcional)"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={busy || nome.trim() === ""} onClick={() => void gravar()}>
            {busy ? "Salvando…" : editando ? "Salvar modelo" : "Adicionar modelo"}
          </Button>
          {editando ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setEditando(null);
                setNome("");
                setTexto("");
              }}
            >
              Cancelar
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          Alterar um modelo não muda nenhuma evolução já gravada.
        </p>
      </div>
    </div>
  );
}
