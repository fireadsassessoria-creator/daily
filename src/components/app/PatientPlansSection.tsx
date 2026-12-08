/**
 * Convênios e planos do paciente.
 * O vínculo aqui não define o pagamento: cada atendimento escolhe
 * Particular ou Convênio na própria cobrança.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import { listBudgetPlans, type BudgetPlan } from "@/lib/data/budgets";
import {
  describePatientPlanError,
  listPatientPlans,
  savePatientPlan,
  type PatientPlan,
} from "@/lib/data/patient-plans";

const dataBR = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

export function PatientPlansSection({
  patientId,
  moduleId,
}: {
  patientId: string;
  moduleId: string;
}) {
  const { clinic, canInModule } = usePrototypeStore();
  const podeVer = canInModule("pacientes.ver", moduleId);
  const podeEditar = canInModule("pacientes.editar", moduleId);

  const [vinculos, setVinculos] = useState<PatientPlan[] | null>(null);
  const [catalogo, setCatalogo] = useState<BudgetPlan[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [planId, setPlanId] = useState("");
  const [carteirinha, setCarteirinha] = useState("");
  const [titular, setTitular] = useState("");
  const [validade, setValidade] = useState("");
  const [observacao, setObservacao] = useState("");
  const [ativo, setAtivo] = useState(true);

  const carregar = useCallback(async () => {
    try {
      setErro(null);
      const [lista, planos] = await Promise.all([
        listPatientPlans(patientId),
        clinic
          ? listBudgetPlans({ clinicId: clinic.id, moduleIds: [moduleId], onlyActive: true })
          : Promise.resolve([]),
      ]);
      setVinculos(lista);
      setCatalogo(planos);
    } catch (e) {
      setVinculos([]);
      setErro(describePatientPlanError(e instanceof Error ? e.message : String(e)));
    }
  }, [patientId, moduleId, clinic]);

  useEffect(() => {
    if (podeVer) void carregar();
    else setVinculos([]);
  }, [podeVer, carregar]);

  function limpar() {
    setPlanId("");
    setCarteirinha("");
    setTitular("");
    setValidade("");
    setObservacao("");
    setAtivo(true);
    setNovo(false);
    setEditandoId(null);
  }

  function abrirEdicao(v: PatientPlan) {
    setNovo(false);
    setEditandoId(v.id);
    setPlanId(v.planId);
    setCarteirinha(v.cardNumber ?? "");
    setTitular(v.holderName ?? "");
    setValidade(v.validUntil ?? "");
    setObservacao(v.notes ?? "");
    setAtivo(v.active);
    setErro(null);
  }

  async function salvar(id: string | null) {
    if (busy) return;
    if (!planId) return setErro("Escolha o plano.");
    setBusy(true);
    setErro(null);
    try {
      await savePatientPlan({
        patientId,
        planId,
        cardNumber: carteirinha,
        holderName: titular,
        validUntil: validade || null,
        notes: observacao,
        active: ativo,
        id,
      });
      toast.success(id ? "Vínculo atualizado" : "Plano vinculado");
      limpar();
      await carregar();
    } catch (e) {
      setErro(describePatientPlanError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  if (!podeVer) return null;

  const formulario = (id: string | null) => (
    <div className="mt-2 space-y-3 rounded-xl border border-border bg-card p-4 shadow-panel">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`pp_plano_${id ?? "novo"}`}>Plano</Label>
          <Select value={planId} onValueChange={setPlanId}>
            <SelectTrigger id={`pp_plano_${id ?? "novo"}`}>
              <SelectValue placeholder="Escolha o plano" />
            </SelectTrigger>
            <SelectContent>
              {catalogo.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.operator ? `${p.operator} · ${p.name}` : p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`pp_cart_${id ?? "novo"}`}>Número da carteirinha (opcional)</Label>
          <Input
            id={`pp_cart_${id ?? "novo"}`}
            value={carteirinha}
            onChange={(e) => setCarteirinha(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`pp_tit_${id ?? "novo"}`}>Nome do titular (opcional)</Label>
          <Input
            id={`pp_tit_${id ?? "novo"}`}
            value={titular}
            onChange={(e) => setTitular(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`pp_val_${id ?? "novo"}`}>Validade (opcional)</Label>
          <Input
            id={`pp_val_${id ?? "novo"}`}
            type="date"
            value={validade}
            onChange={(e) => setValidade(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`pp_obs_${id ?? "novo"}`}>Observação (opcional)</Label>
        <Textarea
          id={`pp_obs_${id ?? "novo"}`}
          rows={2}
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
        />
      </div>
      <div className="flex items-center gap-2">
        <Switch id={`pp_ativo_${id ?? "novo"}`} checked={ativo} onCheckedChange={setAtivo} />
        <Label htmlFor={`pp_ativo_${id ?? "novo"}`}>Ativo</Label>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !planId} onClick={() => void salvar(id)}>
          {busy ? "Salvando…" : "Salvar"}
        </Button>
        <Button size="sm" variant="ghost" onClick={limpar}>
          Voltar
        </Button>
      </div>
    </div>
  );

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-medium">Convênios e planos</h3>
        <p className="text-xs text-muted-foreground">
          O plano vinculado fica disponível na cobrança do atendimento. Cada atendimento continua
          podendo ser particular.
        </p>
      </div>

      {erro ? <p className="text-sm text-destructive">{erro}</p> : null}

      {vinculos === null ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : vinculos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum convênio vinculado. Os planos disponíveis são cadastrados em Configurações.
        </p>
      ) : (
        <ul className="space-y-2">
          {vinculos.map((v) => (
            <li key={v.id} className="rounded-xl border border-border bg-card p-3 text-sm shadow-panel">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <strong>{v.operator ? `${v.operator} · ${v.planName}` : v.planName}</strong>
                  {v.active ? null : (
                    <Badge variant="outline" className="ml-2">
                      Inativo
                    </Badge>
                  )}
                  {v.planActive ? null : (
                    <Badge variant="outline" className="ml-2">
                      Plano inativo na clínica
                    </Badge>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    Carteirinha: {v.cardNumber ?? "—"} · Titular: {v.holderName ?? "—"} · Validade:{" "}
                    {dataBR(v.validUntil)}
                  </span>
                  {v.notes ? (
                    <span className="block text-xs text-muted-foreground">{v.notes}</span>
                  ) : null}
                </span>
                {podeEditar ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => (editandoId === v.id ? limpar() : abrirEdicao(v))}
                  >
                    {editandoId === v.id ? "Fechar" : "Editar"}
                  </Button>
                ) : null}
              </div>
              {editandoId === v.id ? formulario(v.id) : null}
            </li>
          ))}
        </ul>
      )}

      {podeEditar ? (
        novo ? (
          formulario(null)
        ) : catalogo.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhum plano ativo cadastrado neste módulo. Cadastre em Configurações.
          </p>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              limpar();
              setNovo(true);
            }}
          >
            Vincular plano
          </Button>
        )
      ) : null}
    </section>
  );
}
