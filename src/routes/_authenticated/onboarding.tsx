import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePrototypeStore } from "@/lib/data/store";
import { PALETTE, DEFAULT_COLOR } from "@/lib/data/types";
import { DailyLogo } from "@/components/app/DailyLogo";
import { brl, dateOnlyBR } from "@/lib/data/commercial";
import {
  clearPlanChoice,
  clearSignupDraft,
  describeSignupError,
  listPublicPlans,
  monthlyTotalCents,
  readPlanChoice,
  readSignupDraft,
  signupClinic,
} from "@/lib/data/signup";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: "Contratar o Daily — criar clínica" },
      {
        name: "description",
        content: "Crie a clínica, o primeiro departamento e escolha o plano do Daily.",
      },
      { property: "og:title", content: "Contratar o Daily — criar clínica" },
      {
        property: "og:description",
        content: "Cadastro da clínica, do primeiro departamento e do plano contratado.",
      },
    ],
  }),
  component: Onboarding,
});

function Onboarding() {
  const { clinics, refresh, selectClinic } = usePrototypeStore();
  const navigate = useNavigate();
  const [clinicName, setClinicName] = useState("");
  const [moduleName, setModuleName] = useState("");
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [planId, setPlanId] = useState("");
  const [modulos, setModulos] = useState(1);
  const [cupom, setCupom] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const hasClinics = clinics.length > 0;

  const planos = useQuery({ queryKey: ["public-plans"], queryFn: listPublicPlans, retry: false });
  const contratáveis = useMemo(() => (planos.data ?? []).filter((p) => !p.onRequest), [planos.data]);

  // Rascunho comercial guardado antes da criação da conta (plano, quantidade e cupom).
  const draftAplicado = useRef(false);
  useEffect(() => {
    if (draftAplicado.current) return;
    const draft = readSignupDraft();
    if (!draft) return;
    draftAplicado.current = true;
    setModulos(draft.contractedModules);
    if (draft.couponCode) setCupom(draft.couponCode);
  }, []);

  useEffect(() => {
    if (planId || contratáveis.length === 0) return;
    const escolhido = readSignupDraft()?.planId ?? readPlanChoice();
    const inicial =
      contratáveis.find((p) => p.id === escolhido) ?? contratáveis.find((p) => p.isDefault) ?? contratáveis[0];
    if (inicial) setPlanId(inicial.id);
  }, [contratáveis, planId]);

  const plano = contratáveis.find((p) => p.id === planId) ?? null;
  const total = monthlyTotalCents(plano, modulos);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!clinicName.trim() || !moduleName.trim()) {
      setError("Informe o nome da clínica e do primeiro departamento.");
      return;
    }
    if (!planId) {
      setError("Escolha um plano para continuar.");
      return;
    }
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const res = await signupClinic({
          clinicName,
          moduleName,
          moduleColor: color,
          planId,
          contractedModules: modulos,
          couponCode: cupom,
          requestId: requestId.current,
        });
        clearPlanChoice();
        clearSignupDraft();
        await refresh();
        selectClinic(res.clinicId);
        if (res.operational) {
          toast.success("Clínica criada", {
            description: res.couponCode
              ? `Cupom ${res.couponCode} aplicado. Benefício válido até ${dateOnlyBR(res.benefitEndsOn)}.`
              : undefined,
          });
          navigate({ to: "/home" });
        } else {
          navigate({ to: "/aguardando" });
        }
      } catch (e2) {
        setError(describeSignupError(e2 instanceof Error ? e2.message : String(e2)));
        // Nova tentativa manual recebe outra identificação para não colidir com a anterior.
        requestId.current = crypto.randomUUID();
      } finally {
        setBusy(false);
      }
    })();
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <DailyLogo className="mb-3" />
        <p className="text-sm text-muted-foreground">Sua rotina em um só lugar.</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          {hasClinics ? "Criar nova clínica" : "Vamos criar a sua clínica"}
        </h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          Informe os dados da clínica, o primeiro departamento e o plano contratado. A cobrança é combinada
          diretamente com a equipe do Daily.
        </p>

        <form
          onSubmit={submit}
          className="mt-6 space-y-5 rounded-xl border border-border bg-card p-5 shadow-panel"
        >
          <div className="space-y-1.5">
            <Label htmlFor="clinica">Nome da clínica</Label>
            <Input
              id="clinica"
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              placeholder="Ex.: Clínica Central"
              autoFocus
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
            <div className="space-y-1.5">
              <Label htmlFor="modulo">Primeiro departamento</Label>
              <Input
                id="modulo"
                value={moduleName}
                onChange={(e) => setModuleName(e.target.value)}
                placeholder="Ex.: Odontologia"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cor">Cor do departamento</Label>
              <Select value={color} onValueChange={setColor}>
                <SelectTrigger id="cor">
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
          </div>

          <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-[1fr_200px]">
            <div className="space-y-1.5">
              <Label htmlFor="plano">Plano contratado</Label>
              <Select value={planId} onValueChange={setPlanId}>
                <SelectTrigger id="plano">
                  <SelectValue placeholder={planos.isLoading ? "Carregando…" : "Escolher plano"} />
                </SelectTrigger>
                <SelectContent>
                  {contratáveis.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} — {brl(p.monthlyPriceCents)}/mês
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {plano ? (
                <p className="text-xs text-muted-foreground">{plano.description}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qtd-modulos">Departamentos contratados</Label>
              <Input
                id="qtd-modulos"
                type="number"
                min={1}
                max={50}
                value={modulos}
                onChange={(e) => setModulos(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              />
            </div>
          </div>

          <div className="rounded-lg bg-muted/40 p-3 text-sm">
            <p className="font-medium">
              Valor mensal estimado: {total === null ? "Sob consulta" : `${brl(total)} por mês`}
            </p>
            {plano ? (
              <p className="mt-1 text-muted-foreground">
                {brl(plano.monthlyPriceCents)} do plano {plano.name}
                {modulos > plano.includedModules && plano.extraModulePriceCents
                  ? ` + ${modulos - plano.includedModules} departamento(s) adicional(is) de ${brl(
                      plano.extraModulePriceCents,
                    )}`
                  : ""}
                . O valor final é confirmado pela equipe do Daily.
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cupom">Cupom (opcional)</Label>
            <Input
              id="cupom"
              value={cupom}
              onChange={(e) => setCupom(e.target.value.toUpperCase())}
              placeholder="Informe o código, se tiver um"
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">
              Cupons são conferidos no servidor e podem ter restrição de e-mail, plano e prazo.
            </p>
          </div>

          <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
            Não há pagamento on-line. Sem um cupom válido, a clínica fica aguardando a confirmação do pagamento pela
            equipe do Daily antes de liberar o uso.
          </p>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button type="submit" disabled={busy || !planId}>
              {busy ? "Criando…" : "Criar clínica"}
            </Button>
            {hasClinics ? (
              <Button asChild variant="ghost">
                <Link to="/agenda">Voltar ao trabalho</Link>
              </Button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
