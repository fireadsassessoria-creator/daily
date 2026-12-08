/**
 * Etapa 6A — planos e convênios do módulo (usados nos orçamentos).
 */
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  describeBudgetError,
  listBudgetPlans,
  saveBudgetPlan,
  type BudgetPlan,
} from "@/lib/data/budgets";

export function PlansSection({
  clinicId,
  moduleId,
  moduleName,
}: {
  clinicId: string;
  moduleId: string;
  moduleName: string;
}) {
  const [planos, setPlanos] = useState<BudgetPlan[] | null>(null);
  const [nome, setNome] = useState("");
  const [operadora, setOperadora] = useState("");
  const [observacao, setObservacao] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [eNome, setENome] = useState("");
  const [eOperadora, setEOperadora] = useState("");
  const [eObservacao, setEObservacao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setErro(null);
      setPlanos(await listBudgetPlans({ clinicId, moduleIds: [moduleId] }));
    } catch (e) {
      setErro(describeBudgetError(e instanceof Error ? e.message : String(e)));
    }
  }, [clinicId, moduleId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function adicionar(e: React.FormEvent) {
    e.preventDefault();
    if (!nome.trim()) return;
    setOcupado(true);
    setErro(null);
    try {
      await saveBudgetPlan({
        clinicId,
        moduleId,
        name: nome.trim(),
        operator: operadora.trim() || null,
        notes: observacao.trim() || null,
        active: true,
      });
      setNome("");
      setOperadora("");
      setObservacao("");
      await carregar();
    } catch (err) {
      setErro(describeBudgetError(err instanceof Error ? err.message : String(err)));
    } finally {
      setOcupado(false);
    }
  }

  function abrirEdicao(p: BudgetPlan) {
    setEditandoId(p.id);
    setENome(p.name);
    setEOperadora(p.operator ?? "");
    setEObservacao(p.notes ?? "");
    setErro(null);
  }

  async function salvarEdicao(p: BudgetPlan) {
    if (!eNome.trim()) return setErro("Informe o nome do plano.");
    setOcupado(true);
    setErro(null);
    try {
      await saveBudgetPlan({
        clinicId,
        moduleId,
        name: eNome.trim(),
        operator: eOperadora.trim() || null,
        notes: eObservacao.trim() || null,
        active: p.active,
        id: p.id,
      });
      setEditandoId(null);
      await carregar();
    } catch (err) {
      setErro(describeBudgetError(err instanceof Error ? err.message : String(err)));
    } finally {
      setOcupado(false);
    }
  }

  async function alternar(p: BudgetPlan) {
    setOcupado(true);
    setErro(null);
    try {
      await saveBudgetPlan({
        clinicId,
        moduleId,
        name: p.name,
        operator: p.operator,
        notes: p.notes,
        active: !p.active,
        id: p.id,
      });
      await carregar();
    } catch (err) {
      setErro(describeBudgetError(err instanceof Error ? err.message : String(err)));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className="text-xs font-medium text-muted-foreground">
        Planos e convênios de {moduleName}
      </p>

      {erro ? <p className="mt-1 text-sm text-destructive">{erro}</p> : null}

      {planos === null ? (
        <p className="mt-1 text-sm text-muted-foreground">Carregando…</p>
      ) : planos.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">
          Nenhum plano cadastrado. Orçamentos pagos pelo paciente não precisam de plano.
        </p>
      ) : (
        <ul className="mt-2 space-y-1">
          {planos.map((p) => (
            <li key={p.id} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span>
                  {p.name}
                  {p.operator ? ` · ${p.operator}` : ""}
                  {p.active ? null : (
                    <Badge variant="outline" className="ml-2">
                      Inativo
                    </Badge>
                  )}
                  {p.notes ? (
                    <span className="block text-xs text-muted-foreground">{p.notes}</span>
                  ) : null}
                </span>
                <span className="flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={ocupado}
                    onClick={() => (editandoId === p.id ? setEditandoId(null) : abrirEdicao(p))}
                  >
                    {editandoId === p.id ? "Fechar" : "Editar"}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => void alternar(p)}>
                    {p.active ? "Inativar" : "Reativar"}
                  </Button>
                </span>
              </div>

              {editandoId === p.id ? (
                <div className="mt-1 flex flex-wrap gap-2">
                  <Input
                    aria-label={`Nome do plano ${p.name}`}
                    className="max-w-48"
                    value={eNome}
                    onChange={(e) => setENome(e.target.value)}
                  />
                  <Input
                    aria-label={`Operadora do plano ${p.name}`}
                    className="max-w-48"
                    placeholder="Operadora (opcional)"
                    value={eOperadora}
                    onChange={(e) => setEOperadora(e.target.value)}
                  />
                  <Input
                    aria-label={`Observação do plano ${p.name}`}
                    className="max-w-64"
                    placeholder="Observação (opcional)"
                    value={eObservacao}
                    onChange={(e) => setEObservacao(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ocupado || !eNome.trim()}
                    onClick={() => void salvarEdicao(p)}
                  >
                    Salvar
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => void adicionar(e)}>
        <Input
          aria-label={`Nome do plano em ${moduleName}`}
          className="max-w-48"
          placeholder="Nome do plano"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
        />
        <Input
          aria-label={`Operadora do plano em ${moduleName}`}
          className="max-w-48"
          placeholder="Operadora (opcional)"
          value={operadora}
          onChange={(e) => setOperadora(e.target.value)}
        />
        <Input
          aria-label={`Observação do plano em ${moduleName}`}
          className="max-w-64"
          placeholder="Observação (opcional)"
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={ocupado || !nome.trim()}>
          Adicionar
        </Button>
      </form>
    </div>
  );
}

