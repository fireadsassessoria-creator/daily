import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { AppShell } from "@/components/app/AppShell";
import { usePrototypeStore } from "@/lib/data/store";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  component: ConfigLayout,
});

const abaClasse = "min-h-10 shrink-0 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground";
const abaAtiva = { className: "border-primary text-primary font-semibold" };

function ConfigLayout() {
  const { canManage, role } = usePrototypeStore();
  const podeVerPlano = role === "owner" || role === "admin";

  return (
    <AppShell>
      <nav aria-label="Configurações" className="mb-5 flex max-w-full gap-1 overflow-x-auto border-b border-border overscroll-x-contain">
        <Link to="/configuracoes" activeOptions={{ exact: true }} className={abaClasse} activeProps={abaAtiva}>
          Clínica e módulos
        </Link>
        {canManage ? (
          <Link to="/configuracoes/equipe" className={abaClasse} activeProps={abaAtiva}>
            Equipe e acessos
          </Link>
        ) : null}
        {podeVerPlano ? (
          <Link to="/configuracoes/plano" className={abaClasse} activeProps={abaAtiva}>
            Plano e utilização
          </Link>
        ) : null}
      </nav>
      <Outlet />
    </AppShell>
  );
}
