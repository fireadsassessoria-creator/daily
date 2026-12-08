import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePlatformSession } from "@/lib/data/use-platform";
import { DailyLogo } from "@/components/app/DailyLogo";

export const Route = createFileRoute("/_authenticated/plataforma")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Administração da plataforma — Daily" },
      {
        name: "description",
        content:
          "Área dos responsáveis pela plataforma: acompanhar clínicas clientes e controlar a situação operacional de cada uma.",
      },
      { property: "og:title", content: "Administração da plataforma" },
      {
        property: "og:description",
        content: "Acompanhamento de clínicas clientes e controle da situação operacional.",
      },
    ],
  }),
  component: PlataformaLayout,
});

/** Casca própria: esta área não é da clínica e não mostra dados operacionais. */
function PlataformaLayout() {
  const { data, isLoading, error } = usePlatformSession();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-topbar-accent bg-topbar text-topbar-foreground">
        <div className="mx-auto grid w-full max-w-[1200px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <DailyLogo variant="light" symbolOnly />
            <ShieldCheck aria-hidden className="size-4 shrink-0 text-topbar-muted" />
            <span className="truncate text-sm font-semibold">Administração da plataforma</span>
          </div>
          <div className="flex shrink-0 items-center gap-1 [&_a]:text-topbar-muted [&_a:hover]:bg-topbar-accent [&_a:hover]:text-topbar-foreground">
            {data?.isAdmin ? (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/plataforma" activeOptions={{ exact: true }}>
                    Clínicas
                  </Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/plataforma/planos">Planos</Link>
                </Button>
              </>
            ) : null}
            <Button asChild variant="ghost" size="sm">
              <Link to="/agenda">Voltar ao aplicativo</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : error ? (
          <p className="text-sm text-destructive">
            Não foi possível confirmar o seu acesso a esta área. Atualize a página e tente de novo.
          </p>
        ) : data?.isAdmin ? (
          <Outlet />
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center shadow-sm">
            <h1 className="text-base font-medium">Área restrita</h1>
            <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
              Esta área é exclusiva dos responsáveis pela plataforma. A sua conta não tem essa autorização.
            </p>
            <div className="mt-4">
              <Button asChild variant="outline">
                <Link to="/agenda">Voltar ao aplicativo</Link>
              </Button>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-border bg-surface px-4 py-2 text-center text-xs text-muted-foreground sm:px-6">
        Sem acesso a pacientes, prontuários, agenda ou valores das clínicas
      </footer>
    </div>
  );
}
