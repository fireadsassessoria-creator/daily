import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DailyLogo } from "@/components/app/DailyLogo";
import { brl } from "@/lib/data/commercial";
import { listPublicPlans, savePlanChoice, saveSignupDraft, type PublicPlan } from "@/lib/data/signup";

export const Route = createFileRoute("/planos")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Planos e preços — Daily" },
      {
        name: "description",
        content:
          "Planos do Daily para clínicas: Starter até 10 usuários, Avanced de 11 a 50 e Scale acima de 50 usuários, com módulos adicionais.",
      },
      { property: "og:title", content: "Planos e preços — Daily" },
      {
        property: "og:description",
        content: "Escolha o plano da sua clínica: Starter, Avanced ou Scale, com módulos adicionais por departamento.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Planos,
});

const BENEFICIOS = [
  "Agenda por profissional e por departamento",
  "Pacientes, prontuário e documentos",
  "Orçamentos, convênios e financeiro",
  "Indicadores e controle de equipe",
];

function Planos() {
  const navigate = useNavigate();
  const query = useQuery({ queryKey: ["public-plans"], queryFn: listPublicPlans, retry: false });

  function escolher(plan: PublicPlan) {
    savePlanChoice(plan.id);
    saveSignupDraft({ planId: plan.id, contractedModules: 1, couponCode: "" });
    navigate({ to: "/auth", search: { modo: "criar" } });
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <DailyLogo />
          <Button variant="ghost" size="sm" onClick={() => navigate({ to: "/auth" })}>
            Entrar
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Planos do Daily</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Todos os planos têm os mesmos recursos. O que muda é a quantidade de pessoas com acesso e de departamentos
          contratados. Cada departamento adicional custa {brl(9990)} por mês.
        </p>

        {query.isLoading ? (
          <p className="mt-8 text-sm text-muted-foreground">Carregando planos…</p>
        ) : query.error ? (
          <p className="mt-8 text-sm text-destructive">
            Não foi possível carregar os planos agora. Atualize a página e tente de novo.
          </p>
        ) : (
          <div className="mt-8 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-3">
            {(query.data ?? []).map((p) => (
              <article
                key={p.id}
                className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 shadow-panel"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">{p.name}</h2>
                  {p.isDefault ? <Badge variant="secondary">Mais escolhido</Badge> : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{p.description ?? "—"}</p>

                <p className="mt-4 text-2xl font-semibold">
                  {p.onRequest ? "Sob consulta" : brl(p.monthlyPriceCents)}
                  {p.onRequest ? null : <span className="text-sm font-normal text-muted-foreground"> /mês</span>}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {p.includedModules} departamento incluído
                  {p.extraModulePriceCents
                    ? ` · adicional ${brl(p.extraModulePriceCents)}/mês`
                    : ""}
                </p>

                <ul className="mt-4 flex-1 space-y-1.5 text-sm text-muted-foreground">
                  {BENEFICIOS.map((b) => (
                    <li key={b} className="flex gap-2">
                      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-5">
                  {p.onRequest ? (
                    <div className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
                      Acima de 50 usuários o plano é montado sob medida. Fale com a equipe do Daily pelo e-mail{" "}
                      <span className="font-medium text-foreground">contato@dailygestao.com.br</span> para receber
                      uma proposta.
                    </div>
                  ) : (
                    <Button className="w-full" onClick={() => escolher(p)}>
                      Contratar {p.name}
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        <p className="mt-8 max-w-2xl text-sm text-muted-foreground">
          A cobrança é combinada diretamente com a equipe do Daily. Depois de criar a conta, a clínica é liberada
          assim que o pagamento for confirmado.
        </p>
      </main>
    </div>
  );
}
