/**
 * Etapa 4B — anamnese preenchida a partir de um modelo ativo do módulo.
 * A gravação guarda uma fotografia imutável do modelo e das respostas.
 */
import { useCallback, useEffect, useRef, useState } from "react";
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
import { usePrototypeStore } from "@/lib/data/store";
import { dayISO } from "@/lib/data/agenda";
import { dateBR, stampBR } from "@/lib/data/clinical";
import {
  ANAMNESIS_PAGE,
  erroClinico,
  listAnamnesisResponses,
  listAnamnesisTemplates,
  saveAnamnesisResponse,
  type AnamnesisResponse,
  type AnamnesisTemplate,
} from "@/lib/data/clinical-4b";

function AnamnesisFormDialog({
  patientId,
  moduleId,
  onSaved,
  onClose,
}: {
  patientId: string;
  moduleId: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { clinic } = usePrototypeStore();
  const [modelos, setModelos] = useState<AnamnesisTemplate[] | null>(null);
  const [modeloId, setModeloId] = useState<string>("");
  const [data, setData] = useState(dayISO(new Date()));
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [confirmando, setConfirmando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const request = useRef<string>(crypto.randomUUID());

  useEffect(() => {
    if (!clinic) return;
    let vivo = true;
    void listAnamnesisTemplates(clinic.id, moduleId, true)
      .then((t) => vivo && setModelos(t))
      .catch((e) => {
        if (!vivo) return;
        setModelos([]);
        setErro(erroClinico(e));
      });
    return () => {
      vivo = false;
    };
  }, [clinic, moduleId]);

  const modelo = (modelos ?? []).find((m) => m.id === modeloId) ?? null;

  async function gravar() {
    if (busy || !modelo) return;
    setBusy(true);
    setErro(null);
    try {
      await saveAnamnesisResponse({
        patientId,
        templateId: modelo.id,
        answers: respostas,
        requestId: request.current,
        clinicalDate: data,
      });
      toast.success("Anamnese registrada");
      onSaved();
      onClose();
    } catch (e) {
      setErro(erroClinico(e));
      setConfirmando(false);
    } finally {
      setBusy(false);
    }
  }

  const preenchida = modelo ? modelo.questions.some((q) => (respostas[q.id] ?? "").trim() !== "") : false;

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (o || busy) return;
        if (preenchida && !window.confirm("Descartar a anamnese em preenchimento?")) return;
        onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Preencher anamnese</DialogTitle>
          <DialogDescription>
            Depois de gravada, a anamnese não pode ser editada nem excluída. As perguntas ficam
            guardadas exatamente como estão hoje.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="an_data">Data do atendimento</Label>
              <Input id="an_data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="an_modelo">Modelo</Label>
              <Select value={modeloId} onValueChange={setModeloId} disabled={!modelos?.length}>
                <SelectTrigger id="an_modelo">
                  <SelectValue placeholder="Escolha um modelo" />
                </SelectTrigger>
                <SelectContent>
                  {(modelos ?? []).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {modelos === null ? (
            <p className="text-sm text-muted-foreground">Carregando modelos…</p>
          ) : modelos.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum modelo de anamnese ativo neste módulo. Peça a quem administra a clínica para criar
              um em Configurações.
            </p>
          ) : null}

          {modelo?.questions.map((q) => (
            <div key={q.id} className="space-y-1.5">
              <Label htmlFor={`an_${q.id}`}>{q.label}</Label>
              {q.kind === "texto_longo" ? (
                <Textarea
                  id={`an_${q.id}`}
                  rows={3}
                  maxLength={5000}
                  value={respostas[q.id] ?? ""}
                  onChange={(e) => setRespostas((r) => ({ ...r, [q.id]: e.target.value }))}
                />
              ) : q.kind === "texto_curto" ? (
                <Input
                  id={`an_${q.id}`}
                  maxLength={5000}
                  value={respostas[q.id] ?? ""}
                  onChange={(e) => setRespostas((r) => ({ ...r, [q.id]: e.target.value }))}
                />
              ) : (
                <Select
                  value={respostas[q.id] ?? ""}
                  onValueChange={(v) => setRespostas((r) => ({ ...r, [q.id]: v }))}
                >
                  <SelectTrigger id={`an_${q.id}`}>
                    <SelectValue placeholder="Sem resposta" />
                  </SelectTrigger>
                  <SelectContent>
                    {(q.kind === "sim_nao"
                      ? [
                          { v: "sim", l: "Sim" },
                          { v: "nao", l: "Não" },
                        ]
                      : q.options.map((o) => ({ v: o, l: o }))
                    ).map((o) => (
                      <SelectItem key={o.v} value={o.v}>
                        {o.l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          ))}

          {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

          {confirmando ? (
            <div className="rounded-md border border-border p-3 text-sm">
              <p>Confirmar a gravação? As respostas ficarão permanentes no prontuário.</p>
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
              <Button disabled={!modelo || !preenchida || busy} onClick={() => setConfirmando(true)}>
                Gravar anamnese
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

export function AnamnesisSection({
  patientId,
  moduleId,
}: {
  patientId: string;
  moduleId: string;
}) {
  const { canInModule } = usePrototypeStore();
  const podeEvoluir = canInModule("prontuario.evoluir", moduleId);

  const [itens, setItens] = useState<AnamnesisResponse[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [preenchendo, setPreenchendo] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const r = await listAnamnesisResponses(patientId, pagina);
      setItens(r.items);
      setTotal(r.total);
    } catch (e) {
      setErro(erroClinico(e));
      setItens([]);
    }
  }, [patientId, pagina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const ultimaPagina = Math.max(0, Math.ceil(total / ANAMNESIS_PAGE) - 1);

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Anamnese</h3>
        {podeEvoluir ? (
          <Button size="sm" variant="outline" onClick={() => setPreenchendo(true)}>
            Preencher anamnese
          </Button>
        ) : null}
      </div>

      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      {itens === null ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Ainda não há anamnese registrada para este paciente neste módulo.
        </p>
      ) : (
        <ol className="space-y-3">
          {itens.map((a) => (
            <li key={a.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">Anamnese</Badge>
                <span className="text-sm font-medium">{dateBR(a.clinicalDate)}</span>
                <span className="text-sm">· {a.snapshot?.name ?? "Modelo"}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {a.authorEmail ?? "Autor não identificado"} · gravado em {stampBR(a.createdAt)}
              </p>
              <dl className="mt-2 space-y-1.5 text-sm">
                {(a.snapshot?.questions ?? []).map((q) => {
                  const valor = a.answers?.[q.id];
                  const texto =
                    q.kind === "sim_nao" && valor ? (valor === "sim" ? "Sim" : "Não") : valor;
                  return (
                    <div key={q.id}>
                      <dt className="text-xs text-muted-foreground">{q.label}</dt>
                      <dd className="whitespace-pre-wrap">{texto?.trim() ? texto : "Sem resposta"}</dd>
                    </div>
                  );
                })}
              </dl>
            </li>
          ))}
        </ol>
      )}

      {total > ANAMNESIS_PAGE ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {total} anamnese(s) · página {pagina + 1} de {ultimaPagina + 1}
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

      {preenchendo ? (
        <AnamnesisFormDialog
          patientId={patientId}
          moduleId={moduleId}
          onSaved={() => {
            setPagina(0);
            void carregar();
          }}
          onClose={() => setPreenchendo(false)}
        />
      ) : null}
    </section>
  );
}
