/**
 * Etapa 4B — modelos de anamnese por módulo (compacto, dentro das configurações).
 * Alterar um modelo não modifica anamneses já gravadas.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  erroClinico,
  listAnamnesisTemplates,
  QUESTION_KINDS,
  saveAnamnesisTemplate,
  type AnamnesisQuestion,
  type AnamnesisTemplate,
  type QuestionKind,
} from "@/lib/data/clinical-4b";

function novaPergunta(): AnamnesisQuestion {
  return { id: crypto.randomUUID(), label: "", kind: "texto_curto", options: [] };
}

export function AnamnesisTemplates({
  clinicId,
  moduleId,
  moduleName,
}: {
  clinicId: string;
  moduleId: string;
  moduleName: string;
}) {
  const [itens, setItens] = useState<AnamnesisTemplate[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [perguntas, setPerguntas] = useState<AnamnesisQuestion[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      setItens(await listAnamnesisTemplates(clinicId, moduleId, false));
    } catch (e) {
      setErro(erroClinico(e));
      setItens([]);
    }
  }, [clinicId, moduleId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function limpar() {
    setEditando(null);
    setNome("");
    setPerguntas([]);
  }

  function alterar(i: number, patch: Partial<AnamnesisQuestion>) {
    setPerguntas((atual) => atual.map((q, idx) => (idx === i ? { ...q, ...patch } : q)));
  }

  function mover(i: number, delta: number) {
    setPerguntas((atual) => {
      const destino = i + delta;
      if (destino < 0 || destino >= atual.length) return atual;
      const copia = [...atual];
      const [item] = copia.splice(i, 1);
      copia.splice(destino, 0, item!);
      return copia;
    });
  }

  async function gravar(active = true) {
    if (busy || nome.trim() === "") return;
    setBusy(true);
    setErro(null);
    try {
      await saveAnamnesisTemplate({
        clinicId,
        moduleId,
        name: nome.trim(),
        questions: perguntas,
        templateId: editando,
        active,
      });
      toast.success(editando ? "Modelo de anamnese atualizado" : "Modelo de anamnese criado");
      limpar();
      await carregar();
    } catch (e) {
      setErro(erroClinico(e));
    } finally {
      setBusy(false);
    }
  }

  async function alternar(t: AnamnesisTemplate) {
    setBusy(true);
    try {
      await saveAnamnesisTemplate({
        clinicId,
        moduleId,
        name: t.name,
        questions: t.questions,
        templateId: t.id,
        active: !t.active,
      });
      await carregar();
    } catch (e) {
      setErro(erroClinico(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-3">
      <p className="text-xs font-medium text-muted-foreground">Modelos de anamnese</p>

      {itens === null ? (
        <p className="mt-1 text-sm text-muted-foreground">Carregando…</p>
      ) : itens.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">Nenhum modelo de anamnese neste módulo.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {itens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-2">
                {t.name}
                <span className="text-xs text-muted-foreground">
                  {t.questions.length} pergunta(s)
                </span>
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
                    setPerguntas(t.questions.map((q) => ({ ...q, options: [...q.options] })));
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
          <Label htmlFor={`anam_nome_${moduleId}`} className="text-xs">
            {editando ? "Editando modelo de anamnese" : `Novo modelo de anamnese em ${moduleName}`}
          </Label>
          <Input
            id={`anam_nome_${moduleId}`}
            maxLength={80}
            placeholder="Nome do modelo"
            className="max-w-xs"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
        </div>

        {perguntas.map((q, i) => (
          <div key={q.id} className="rounded-md border border-border p-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[12rem] flex-1 space-y-1">
                <Label htmlFor={`q_${q.id}`} className="text-xs">
                  Pergunta {i + 1}
                </Label>
                <Input
                  id={`q_${q.id}`}
                  maxLength={200}
                  value={q.label}
                  placeholder="Enunciado da pergunta"
                  onChange={(e) => alterar(i, { label: e.target.value })}
                />
              </div>
              <Select value={q.kind} onValueChange={(v) => alterar(i, { kind: v as QuestionKind })}>
                <SelectTrigger className="w-40" aria-label={`Tipo da pergunta ${i + 1}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUESTION_KINDS.map((k) => (
                    <SelectItem key={k.value} value={k.value}>
                      {k.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Mover pergunta ${i + 1} para cima`}
                  disabled={i === 0}
                  onClick={() => mover(i, -1)}
                >
                  ↑
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Mover pergunta ${i + 1} para baixo`}
                  disabled={i === perguntas.length - 1}
                  onClick={() => mover(i, 1)}
                >
                  ↓
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPerguntas((a) => a.filter((_, idx) => idx !== i))}
                >
                  Remover
                </Button>
              </div>
            </div>
            {q.kind === "escolha_unica" ? (
              <div className="mt-2 space-y-1">
                <Label htmlFor={`opt_${q.id}`} className="text-xs">
                  Opções separadas por ponto e vírgula (mínimo duas)
                </Label>
                <Input
                  id={`opt_${q.id}`}
                  value={q.options.join("; ")}
                  placeholder="Sim; Não; Não sei"
                  onChange={(e) =>
                    alterar(i, {
                      options: e.target.value
                        .split(";")
                        .map((s) => s.trim())
                        .filter((s) => s !== ""),
                    })
                  }
                />
              </div>
            ) : null}
          </div>
        ))}

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => setPerguntas((a) => [...a, novaPergunta()])}>
            Adicionar pergunta
          </Button>
          <Button size="sm" variant="outline" disabled={busy || nome.trim() === ""} onClick={() => void gravar()}>
            {busy ? "Salvando…" : editando ? "Salvar modelo" : "Adicionar modelo"}
          </Button>
          {editando ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={limpar}>
              Cancelar
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          Alterar um modelo não muda nenhuma anamnese já gravada.
        </p>
      </div>
    </div>
  );
}
