/**
 * Etapa 4A — linha do tempo clínica, registro de evolução e adendos.
 * Evoluções salvas são definitivas: correção só por adendo.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AnamnesisSection } from "@/components/app/AnamnesisSection";
import { AttachmentsSection } from "@/components/app/AttachmentsSection";
import { usePrototypeStore } from "@/lib/data/store";
import { dayISO } from "@/lib/data/agenda";
import {
  addAddendum,
  dateBR,
  deleteClinicalNote,
  editClinicalNote,
  listNoteHistory,
  type NoteHistoryEntry,
  describeClinicalError,
  listClinicalNotes,
  listNoteTemplates,
  NOTE_MAX,
  NOTES_PAGE,
  saveClinicalNote,
  stampBR,
  TITLE_MAX,
  type ClinicalNote,
  type NoteTemplate,
} from "@/lib/data/clinical";

function erroTexto(e: unknown): string {
  return describeClinicalError(e instanceof Error ? e.message : String(e));
}

/* --------------------------------------------------- formulário da evolução */

export function NoteFormDialog({
  patientId,
  patientName,
  moduleId,
  appointmentId,
  onSaved,
  onClose,
}: {
  patientId: string;
  patientName?: string;
  moduleId: string;
  appointmentId: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { clinic } = usePrototypeStore();
  const [templates, setTemplates] = useState<NoteTemplate[]>([]);
  const [modelo, setModelo] = useState("nenhum");
  const [data, setData] = useState(dayISO(new Date()));
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const request = useRef<string>(crypto.randomUUID());

  useEffect(() => {
    if (!clinic) return;
    let vivo = true;
    void listNoteTemplates(clinic.id, moduleId, true)
      .then((t) => vivo && setTemplates(t))
      .catch(() => vivo && setTemplates([]));
    return () => {
      vivo = false;
    };
  }, [clinic, moduleId]);

  function aplicarModelo(id: string) {
    setModelo(id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setTexto((atual) => (atual.trim() === "" ? t.body : `${atual}\n${t.body}`));
  }

  async function gravar() {
    if (busy) return;
    setBusy(true);
    setErro(null);
    try {
      await saveClinicalNote({
        patientId,
        content: texto,
        clinicalDate: data,
        title: titulo.trim() || null,
        appointmentId,
        requestId: request.current,
      });
      toast.success("Evolução registrada");
      onSaved();
      onClose();
    } catch (e) {
      setErro(erroTexto(e));
      setConfirmando(false);
    } finally {
      setBusy(false);
    }
  }

  const valido = texto.trim().length > 0 && texto.length <= NOTE_MAX && titulo.length <= TITLE_MAX && !!data;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar evolução</DialogTitle>
          <DialogDescription>
            {patientName ? `Paciente ${patientName}. ` : ""}
            Vinculada ao atendimento aberto. Edições e exclusões posteriores ficam registradas no
            histórico, com autor, data e horário.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ev_data">Data do atendimento</Label>
              <Input id="ev_data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev_modelo">Modelo (opcional)</Label>
              <Select value={modelo} onValueChange={aplicarModelo}>
                <SelectTrigger id="ev_modelo">
                  <SelectValue placeholder="Sem modelo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nenhum">Sem modelo</SelectItem>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ev_titulo">Título (opcional)</Label>
            <Input
              id="ev_titulo"
              maxLength={TITLE_MAX}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ex.: Consulta de retorno"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ev_texto">Evolução</Label>
            <Textarea
              id="ev_texto"
              rows={8}
              required
              maxLength={NOTE_MAX}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Descreva o atendimento em texto simples."
            />
            <p className="text-xs text-muted-foreground">
              {texto.length} de {NOTE_MAX} caracteres.
            </p>
          </div>

          {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

          {confirmando ? (
            <div className="rounded-md border border-border p-3 text-sm">
              <p>Confirmar a gravação? O texto ficará no prontuário deste paciente.</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => void gravar()}>
                  {busy ? "Gravando…" : "Confirmar e gravar"}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmando(false)}>
                  Voltar
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button disabled={!valido || busy} onClick={() => setConfirmando(true)}>
                Gravar evolução
              </Button>
              <Button variant="outline" disabled={busy} onClick={onClose}>
                Cancelar
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------- adendo ----- */

function AddendumForm({
  noteId,
  onSaved,
  onClose,
}: {
  noteId: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const request = useRef<string>(crypto.randomUUID());

  async function gravar() {
    if (busy) return;
    setBusy(true);
    setErro(null);
    try {
      await addAddendum(noteId, texto, request.current);
      toast.success("Adendo registrado");
      onSaved();
      onClose();
    } catch (e) {
      setErro(erroTexto(e));
      setConfirmando(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-md border border-border p-3">
      <Label htmlFor={`ad_${noteId}`} className="text-sm">
        Texto do adendo
      </Label>
      <Textarea
        id={`ad_${noteId}`}
        rows={4}
        className="mt-1.5"
        maxLength={NOTE_MAX}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        O texto original continua visível; o adendo é gravado como complemento, com o seu nome e horário.
      </p>
      {erro ? <p className="mt-2 text-sm text-destructive">{erro}</p> : null}
      {confirmando ? (
        <div className="mt-2 flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => void gravar()}>
            {busy ? "Gravando…" : "Confirmar adendo"}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmando(false)}>
            Voltar
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button size="sm" disabled={busy || texto.trim() === ""} onClick={() => setConfirmando(true)}>
            Adicionar adendo
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------ editar / excluir ----- */

function EditNoteForm({ note, onSaved, onClose }: { note: ClinicalNote; onSaved: () => void; onClose: () => void }) {
  const [titulo, setTitulo] = useState(note.title ?? "");
  const [data, setData] = useState(note.clinicalDate);
  const [texto, setTexto] = useState(note.content);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const evolucao = note.kind === "evolucao";

  async function gravar() {
    if (busy) return;
    setBusy(true);
    setErro(null);
    try {
      await editClinicalNote({
        noteId: note.id,
        content: texto,
        title: evolucao ? titulo.trim() || null : null,
        clinicalDate: evolucao ? data : null,
      });
      toast.success("Registro atualizado");
      onSaved();
      onClose();
    } catch (e) {
      setErro(erroTexto(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-md border border-border p-3">
      {evolucao ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={`ed_d_${note.id}`} className="text-xs">Data do atendimento</Label>
            <Input id={`ed_d_${note.id}`} type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`ed_t_${note.id}`} className="text-xs">Título</Label>
            <Input id={`ed_t_${note.id}`} maxLength={TITLE_MAX} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
          </div>
        </div>
      ) : null}
      <Label htmlFor={`ed_c_${note.id}`} className="text-xs">Texto</Label>
      <Textarea id={`ed_c_${note.id}`} rows={6} maxLength={NOTE_MAX} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <p className="text-xs text-muted-foreground">A versão anterior fica guardada no histórico, com o seu nome e horário.</p>
      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || texto.trim() === ""} onClick={() => void gravar()}>
          {busy ? "Salvando…" : "Salvar edição"}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>Cancelar</Button>
      </div>
    </div>
  );
}

function NoteActions({
  note,
  editando,
  onEdit,
  onDeleted,
}: {
  note: ClinicalNote;
  editando: boolean;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!note.canManage || editando) return null;
  async function excluir() {
    setBusy(true);
    try {
      await deleteClinicalNote(note.id);
      toast.success("Registro excluído");
      onDeleted();
    } catch (e) {
      toast.error(erroTexto(e));
    } finally {
      setBusy(false);
      setConfirmando(false);
    }
  }
  if (confirmando)
    return (
      <div className="mt-2 rounded-md border border-destructive/40 p-2 text-sm">
        <p>
          Excluir {note.kind === "evolucao" ? "esta evolução (e seus adendos)" : "este adendo"}? O registro sai do
          prontuário, mas fica guardado no histórico com seu nome e horário.
        </p>
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void excluir()}>
            {busy ? "Excluindo…" : "Confirmar exclusão"}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmando(false)}>Voltar</Button>
        </div>
      </div>
    );
  return (
    <span className="inline-flex gap-1">
      <Button variant="ghost" size="sm" onClick={onEdit}>Editar</Button>
      <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmando(true)}>Excluir</Button>
    </span>
  );
}

function Autoria({ n }: { n: ClinicalNote }) {
  return (
    <>
      {n.authorName ?? n.authorEmail ?? "Autor não identificado"} · gravado em {stampBR(n.createdAt)}
      {n.updatedAt ? ` · editado por ${n.updatedByName ?? "—"} em ${stampBR(n.updatedAt)}` : ""}
    </>
  );
}

function NoteHistory({ patientId, refreshKey }: { patientId: string; refreshKey: number }) {
  const [rows, setRows] = useState<NoteHistoryEntry[]>([]);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    let vivo = true;
    void listNoteHistory(patientId)
      .then((r) => vivo && setRows(r))
      .catch(() => vivo && setRows([]));
    return () => {
      vivo = false;
    };
  }, [patientId, refreshKey]);
  if (rows.length === 0) return null;
  return (
    <div className="rounded-md border border-border p-3 text-sm">
      <button type="button" className="text-sm font-medium" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
        Histórico de edições e exclusões ({rows.length}) {aberto ? "▲" : "▼"}
      </button>
      {aberto ? (
        <ul className="mt-2 space-y-2">
          {rows.map((h, i) => (
            <li key={`${h.noteId}_${i}`} className="border-l-2 border-border pl-3">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{h.action === "excluido" ? "Excluído" : "Editado"}</span> por{" "}
                {h.actorName ?? "—"} em {stampBR(h.createdAt)} · registro de {dateBR(h.prevClinicalDate)}
                {h.prevTitle ? ` · ${h.prevTitle}` : ""}
              </p>
              <details className="mt-1">
                <summary className="cursor-pointer text-xs text-muted-foreground">Ver texto anterior</summary>
                <p className="mt-1 whitespace-pre-wrap text-xs">{h.prevContent}</p>
              </details>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------- linha do tempo --- */

export function ClinicalTimeline({
  patientId,
  patientName,
  moduleId,
}: {
  patientId: string;
  patientName?: string;
  moduleId: string;
}) {
  const { canInModule } = usePrototypeStore();
  const podeVer = canInModule("prontuario.ver", moduleId);
  const podeEvoluir = canInModule("prontuario.evoluir", moduleId);

  const [notes, setNotes] = useState<ClinicalNote[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [adendoDe, setAdendoDe] = useState<string | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [histKey, setHistKey] = useState(0);

  const carregar = useCallback(async () => {
    if (!podeVer) {
      setCarregando(false);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const r = await listClinicalNotes(patientId, pagina);
      setNotes(r.notes);
      setTotal(r.total);
      setHistKey((k) => k + 1);
    } catch (e) {
      setErro(erroTexto(e));
    } finally {
      setCarregando(false);
    }
  }, [patientId, pagina, podeVer]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const evolucoes = useMemo(() => notes.filter((n) => n.kind === "evolucao"), [notes]);
  const adendos = useMemo(
    () =>
      notes
        .filter((n) => n.kind === "adendo")
        .reduce<Record<string, ClinicalNote[]>>((acc, n) => {
          const k = n.parentNoteId ?? "";
          (acc[k] ??= []).push(n);
          return acc;
        }, {}),
    [notes],
  );

  if (!podeVer) {
    return (
      <p className="text-sm text-muted-foreground">
        A sua função nesta clínica não inclui acesso ao prontuário deste módulo.
      </p>
    );
  }

  const ultimaPagina = Math.max(0, Math.ceil(total / NOTES_PAGE) - 1);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Prontuário</h3>
        {podeEvoluir ? (
          <p className="text-xs text-muted-foreground">
            Novas evoluções são registradas no atendimento, na Agenda, depois da chegada do paciente.
          </p>
        ) : null}
      </div>

      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      {carregando ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : evolucoes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Ainda não há evolução registrada para este paciente neste módulo.
        </p>
      ) : (
        <ol className="space-y-3">
          {evolucoes.map((n) => (
            <li key={n.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{dateBR(n.clinicalDate)}</span>
                {n.title ? <span className="text-sm">· {n.title}</span> : null}
                {n.appointmentId ? <Badge variant="outline">Do atendimento</Badge> : null}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                <Autoria n={n} />
              </p>
              {editandoId === n.id ? (
                <EditNoteForm note={n} onSaved={() => void carregar()} onClose={() => setEditandoId(null)} />
              ) : (
                <p className="mt-2 whitespace-pre-wrap text-sm">{n.content}</p>
              )}
              <NoteActions
                note={n}
                editando={editandoId === n.id}
                onEdit={() => setEditandoId(n.id)}
                onDeleted={() => void carregar()}
              />

              {(adendos[n.id] ?? []).map((a) => (
                <div key={a.id} className="mt-3 rounded-md border-l-2 border-primary/50 bg-muted/40 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">Adendo</Badge>
                    <span className="text-xs text-muted-foreground">
                      <Autoria n={a} />
                    </span>
                  </div>
                  {editandoId === a.id ? (
                    <EditNoteForm note={a} onSaved={() => void carregar()} onClose={() => setEditandoId(null)} />
                  ) : (
                    <p className="mt-2 whitespace-pre-wrap text-sm">{a.content}</p>
                  )}
                  <NoteActions
                    note={a}
                    editando={editandoId === a.id}
                    onEdit={() => setEditandoId(a.id)}
                    onDeleted={() => void carregar()}
                  />
                </div>
              ))}

              {podeEvoluir ? (
                adendoDe === n.id ? (
                  <AddendumForm
                    noteId={n.id}
                    onSaved={() => void carregar()}
                    onClose={() => setAdendoDe(null)}
                  />
                ) : (
                  <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAdendoDe(n.id)}>
                    Adicionar adendo
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {total > NOTES_PAGE ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {total} evolução(ões) · página {pagina + 1} de {ultimaPagina + 1}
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
      ) : null}

      <NoteHistory patientId={patientId} refreshKey={histKey} />

      <AnamnesisSection patientId={patientId} moduleId={moduleId} />
      <AttachmentsSection patientId={patientId} moduleId={moduleId} />
    </div>
  );
}
