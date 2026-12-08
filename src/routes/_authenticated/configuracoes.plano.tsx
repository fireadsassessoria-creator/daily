import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/app/Page";
import { usePrototypeStore } from "@/lib/data/store";
import { brl, clinicSubscriptionOverview, commercialLabel, dateOnlyBR } from "@/lib/data/commercial";

export const Route = createFileRoute("/_authenticated/configuracoes/plano")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Plano e utilização — Daily" },
      {
        name: "description",
        content: "Consulta do plano contratado, período de teste ou vencimento e uso de módulos e usuários.",
      },
      { property: "og:title", content: "Plano e utilização — Daily" },
      {
        property: "og:description",
        content: "Plano contratado, estado comercial e utilização de módulos e usuários da clínica.",
      },
    ],
  }),
  component: PlanoUtilizacao,
});

function PlanoUtilizacao() {
  const { ready, clinic, role } = usePrototypeStore();
  const podeVer = role === "owner" || role === "admin";

  const query = useQuery({
    queryKey: ["clinic-subscription", clinic?.id ?? "none"],
    queryFn: () => clinicSubscriptionOverview(clinic!.id),
    enabled: !!clinic && podeVer,
    retry: false,
  });

  if (!ready) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (!clinic)
    return <EmptyState title="Nenhuma clínica selecionada" description="Selecione uma clínica para ver o plano." />;
  if (!podeVer)
    return (
      <EmptyState
        title="Área restrita"
        description="Somente o proprietário e o administrador da clínica podem consultar o plano e a utilização."
      />
    );

  const sub = query.data?.subscription ?? null;
  const uso = query.data?.usage;
  const modulosNoLimite = !!sub && !!uso && uso.modulesActive >= sub.moduleLimit;
  const usuariosNoLimite = !!sub && !!uso && uso.usersActive + uso.invitesPending >= sub.userLimit;

  return (
    <section className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Plano e utilização</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Consulta das condições contratadas e do uso atual da clínica. Ajustes comerciais são feitos pela equipe
          responsável pela plataforma.
        </p>
      </div>

      {query.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando plano…</p>
      ) : query.error ? (
        <p className="text-sm text-destructive">
          Não foi possível carregar o plano desta clínica. Atualize a página e tente de novo.
        </p>
      ) : !sub ? (
        <EmptyState
          title="Sem plano vinculado"
          description="Esta clínica ainda não tem uma condição comercial registrada. Fale com a equipe responsável pela plataforma."
        />
      ) : (
        <>
          <dl className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 text-sm shadow-panel sm:grid-cols-3">
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Plano</dt>
              <dd className="font-medium">{query.data?.planName ?? "—"}</dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Situação comercial</dt>
              <dd>
                <Badge variant="outline">{commercialLabel(sub.commercialStatus)}</Badge>
              </dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Início</dt>
              <dd className="font-medium">{dateOnlyBR(sub.startedOn)}</dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Fim do período de teste</dt>
              <dd className="font-medium">{dateOnlyBR(sub.trialEndsOn)}</dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Próximo vencimento</dt>
              <dd className="font-medium">{dateOnlyBR(sub.nextDueOn)}</dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Valor mensal</dt>
              <dd className="font-medium">
                {query.data?.monthlyTotalCents === null || query.data?.monthlyTotalCents === undefined
                  ? "Sob consulta"
                  : brl(query.data.monthlyTotalCents)}
              </dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Departamentos contratados</dt>
              <dd className="font-medium">{sub.contractedModules}</dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Cupom</dt>
              <dd className="font-medium">
                {query.data?.coupon
                  ? `${query.data.coupon.code} (${query.data.coupon.discountPercent}% até ${dateOnlyBR(sub.benefitEndsOn)})`
                  : "Nenhum"}
              </dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Convites pendentes</dt>
              <dd className="font-medium">{uso?.invitesPending ?? 0}</dd>
            </div>

            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Módulos ativos</dt>
              <dd className="font-medium">
                {uso?.modulesActive ?? 0} de {sub.moduleLimit}
              </dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3">
              <dt className="text-muted-foreground">Usuários ativos</dt>
              <dd className="font-medium">
                {uso?.usersActive ?? 0} de {sub.userLimit}
              </dd>
            </div>
            <div className="rounded-lg bg-muted/35 p-3 text-muted-foreground sm:col-span-3">
              Profissionais cadastrados sem acesso ao sistema não ocupam vaga de usuário.
            </div>
          </dl>

          {modulosNoLimite || usuariosNoLimite ? (
            <div className="rounded-xl border border-status-pending-bg bg-status-pending-bg p-4 text-sm text-status-pending">
              <p className="font-medium">Limite alcançado</p>
              <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                {modulosNoLimite ? <li>Não é possível criar ou reativar módulos até ampliar o limite.</li> : null}
                {usuariosNoLimite ? (
                  <li>Não é possível convidar ou reativar pessoas da equipe até ampliar o limite.</li>
                ) : null}
              </ul>
              <p className="mt-2 text-muted-foreground">
                Para ampliar, fale com a equipe responsável pela plataforma. Nada é apagado nem desativado por causa
                do limite.
              </p>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
