import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, LogOut, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DailyLogo } from "@/components/app/DailyLogo";
import { usePrototypeStore } from "@/lib/data/store";
import { brl, commercialLabel, dateOnlyBR } from "@/lib/data/commercial";
import { lifecycleLabel } from "@/lib/data/platform";
import { listPendingWorkspaces } from "@/lib/data/signup";

export const Route = createFileRoute("/_authenticated/aguardando")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Cadastro recebido — Daily" },
      {
        name: "description",
        content: "Situação da contratação da sua clínica no Daily enquanto o pagamento é confirmado.",
      },
      { property: "og:title", content: "Cadastro recebido — Daily" },
      {
        property: "og:description",
        content: "Acompanhe a liberação da sua clínica após a confirmação do pagamento.",
      },
    ],
  }),
  component: Aguardando,
});

function Aguardando() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { resetSession } = usePrototypeStore();
  const query = useQuery({ queryKey: ["pending-workspaces"], queryFn: listPendingWorkspaces, retry: false });

  async function sair() {
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
    } catch {
      /* cache opcional */
    }
    await supabase.auth.signOut();
    resetSession();
    navigate({ to: "/auth", replace: true });
  }

  const pendentes = query.data ?? [];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <DailyLogo />
          <Button variant="ghost" size="sm" onClick={() => void sair()}>
            <LogOut aria-hidden className="size-4" />
            Sair
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <div className="flex items-center gap-2 text-primary">
          <Clock aria-hidden className="size-5" />
          <span className="text-sm font-medium">Cadastro recebido</span>
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Aguardando confirmação do pagamento</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Sua clínica já está cadastrada. O acesso é liberado assim que a equipe do Daily confirmar o pagamento da
          contratação. Você receberá o contato pelo e-mail usado no cadastro.
        </p>

        {query.isLoading ? (
          <p className="mt-6 text-sm text-muted-foreground">Carregando a situação da contratação…</p>
        ) : query.error ? (
          <p className="mt-6 text-sm text-destructive">
            Não foi possível consultar a situação agora. Atualize a página e tente de novo.
          </p>
        ) : pendentes.length === 0 ? (
          <div className="mt-6 rounded-xl border border-border bg-card p-5 shadow-panel">
            <p className="text-sm text-muted-foreground">
              Nenhuma contratação pendente nesta conta. Se a clínica já foi liberada, volte ao início.
            </p>
            <Button className="mt-3" onClick={() => navigate({ to: "/home" })}>
              Ir para o início
            </Button>
          </div>
        ) : (
          <ul className="mt-6 space-y-3">
            {pendentes.map((w) => (
              <li key={w.clinicId} className="rounded-xl border border-border bg-card p-5 shadow-panel">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-medium">{w.name}</h2>
                  <Badge variant="outline">{commercialLabel(w.commercialStatus)}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">Plano</dt>
                    <dd className="font-medium">{w.planName ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Departamentos contratados</dt>
                    <dd className="font-medium">{w.contractedModules}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Valor mensal</dt>
                    <dd className="font-medium">
                      {w.monthlyTotalCents === null ? "Sob consulta" : brl(w.monthlyTotalCents)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Situação do acesso</dt>
                    <dd className="font-medium">{lifecycleLabel(w.lifecycleStatus)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Próximo vencimento</dt>
                    <dd className="font-medium">{dateOnlyBR(w.nextDueOn)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}

        <Button variant="outline" className="mt-6" onClick={() => void query.refetch()} disabled={query.isFetching}>
          <RefreshCw aria-hidden className="size-4" />
          {query.isFetching ? "Verificando…" : "Verificar novamente"}
        </Button>
      </main>
    </div>
  );
}
