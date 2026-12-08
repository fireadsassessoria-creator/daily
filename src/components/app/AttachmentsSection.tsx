/**
 * Etapa 4B — anexos clínicos privados (documento, exame, foto, outro).
 * Arquivo em bucket privado; abertura só por endereço temporário autorizado.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import { stampBR } from "@/lib/data/clinical";
import {
  ATTACHMENT_CATEGORIES,
  categoryLabel,
  checkFile,
  erroClinico,
  formatBytes,
  listClinicalAttachments,
  openClinicalAttachment,
  uploadClinicalAttachment,
  type AttachmentCategory,
  type ClinicalAttachment,
} from "@/lib/data/clinical-4b";

export function AttachmentsSection({
  patientId,
  moduleId,
}: {
  patientId: string;
  moduleId: string;
}) {
  const { canInModule } = usePrototypeStore();
  const podeEnviar = canInModule("prontuario.evoluir", moduleId);

  const [itens, setItens] = useState<ClinicalAttachment[] | null>(null);
  const [filtro, setFiltro] = useState<string>("todas");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [abrindo, setAbrindo] = useState<string | null>(null);

  const [categoria, setCategoria] = useState<AttachmentCategory>("documento");
  const [nome, setNome] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      setItens(await listClinicalAttachments(patientId, filtro === "todas" ? null : filtro));
    } catch (e) {
      setErro(erroClinico(e));
      setItens([]);
    }
  }, [patientId, filtro]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function enviar() {
    if (enviando || !arquivo) return;
    const local = checkFile(arquivo);
    if (local) {
      setErro(local);
      return;
    }
    setEnviando(true);
    setErro(null);
    try {
      await uploadClinicalAttachment({
        patientId,
        category: categoria,
        displayName: nome.trim() || arquivo.name,
        file: arquivo,
        requestId: crypto.randomUUID(),
      });
      toast.success("Anexo enviado");
      setNome("");
      setArquivo(null);
      if (inputRef.current) inputRef.current.value = "";
      await carregar();
    } catch (e) {
      setErro(erroClinico(e));
    } finally {
      setEnviando(false);
    }
  }

  async function abrir(a: ClinicalAttachment) {
    setAbrindo(a.id);
    setErro(null);
    try {
      const url = await openClinicalAttachment(a.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setErro(erroClinico(e));
    } finally {
      setAbrindo(null);
    }
  }

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Anexos</h3>
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="w-44" aria-label="Filtrar anexos por categoria">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as categorias</SelectItem>
            {ATTACHMENT_CATEGORIES.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      {itens === null ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum anexo nesta categoria.</p>
      ) : (
        <ul className="space-y-2">
          {itens.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{categoryLabel(a.category)}</Badge>
                  <span className="font-medium break-all">{a.displayName}</span>
                </span>
                <span className="block text-xs text-muted-foreground">
                  {formatBytes(a.sizeBytes)} · {a.authorEmail ?? "Autor não identificado"} ·{" "}
                  {stampBR(a.createdAt)}
                </span>
              </span>
              <Button size="sm" variant="ghost" disabled={abrindo === a.id} onClick={() => void abrir(a)}>
                {abrindo === a.id ? "Abrindo…" : "Abrir"}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {podeEnviar ? (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="text-xs font-medium text-muted-foreground">Adicionar anexo</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="anexo_cat" className="text-xs">
                Categoria
              </Label>
              <Select value={categoria} onValueChange={(v) => setCategoria(v as AttachmentCategory)}>
                <SelectTrigger id="anexo_cat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ATTACHMENT_CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="anexo_nome" className="text-xs">
                Nome exibido (opcional)
              </Label>
              <Input
                id="anexo_nome"
                maxLength={160}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex.: Exame de sangue"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="anexo_arq" className="text-xs">
              Arquivo PDF, JPG ou PNG de até 10 MB
            </Label>
            <Input
              id="anexo_arq"
              ref={inputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
            />
          </div>
          <Button size="sm" variant="outline" disabled={enviando || !arquivo} onClick={() => void enviar()}>
            {enviando ? "Enviando…" : "Enviar anexo"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
