import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Building2,
  CalendarDays,
  Home,
  Layers,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Stethoscope,
  UsersRound,
  WalletCards,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import type { ReactNode } from "react";
import { usePrototypeStore } from "@/lib/data/store";
import { colorCss } from "@/lib/data/types";
import { canAccess } from "@/lib/data/roles";
import { isOperationalStatus, lifecycleLabel } from "@/lib/data/platform";
import { usePlatformSession } from "@/lib/data/use-platform";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { DailyLogo } from "@/components/app/DailyLogo";

const NAV = [
  { to: "/home", label: "Início", area: null, icon: Home },
  { to: "/agenda", label: "Agenda", area: "agenda", icon: CalendarDays },
  { to: "/pacientes", label: "Pacientes", area: "pacientes", icon: UsersRound },
  { to: "/financeiro", label: "Financeiro", area: "financeiro", icon: WalletCards },
  { to: "/profissionais", label: "Profissionais", area: "profissionais", icon: Stethoscope },
  { to: "/indicadores", label: "Indicadores", area: "indicadores", icon: BarChart3 },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { clinics, clinic, modules, module, selectClinic, selectModule, role, permissions } = usePrototypeStore();
  // O menu segue a função; a autorização real é do banco (RLS + RPC).
  const bloqueada = !!clinic && !isOperationalStatus(clinic.lifecycleStatus);
  // Clínica suspensa/cancelada: sem menus operacionais (o servidor já bloqueia).
  const nav = bloqueada ? [] : NAV.filter((item) => item.area === null || canAccess(item.area, role, permissions));
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-surface shadow-sm">
        <div className="bg-topbar text-topbar-foreground">
          <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center gap-3 px-4 sm:px-6">
            <Link to="/home" aria-label="Ir para o início" className="mr-1 text-topbar-foreground">
              <DailyLogo variant="light" className="[&_svg]:size-7 sm:[&_svg]:size-8" />
            </Link>

            <nav aria-label="Navegação principal" className="hidden min-w-0 flex-1 items-center gap-1 lg:flex">
              {nav.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="relative inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-topbar-muted transition-colors hover:bg-topbar-accent hover:text-topbar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:gap-2 xl:px-3"
                    activeProps={{
                      className:
                        "bg-topbar-accent text-topbar-foreground after:absolute after:inset-x-3 after:-bottom-[10px] after:h-0.5 after:rounded-full after:bg-soft",
                    }}
                  >
                    <Icon aria-hidden className="size-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="ml-auto flex items-center gap-1">
              <HeaderActions />
              <div className="lg:hidden">
                <MobileNavigation nav={nav} />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-surface">
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2 px-4 py-2 sm:flex-row sm:items-center sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none">
              <Building2 aria-hidden className="size-4 text-muted-foreground" />
              <Select
                value={clinic?.id ?? ""}
                onValueChange={(v) => {
                  if (v === "__nova") {
                    navigate({ to: "/onboarding" });
                    return;
                  }
                  selectClinic(v);
                }}
              >
                <SelectTrigger className="h-8 min-w-0 flex-1 sm:w-[220px] sm:flex-none" aria-label="Selecionar clínica">
                  <SelectValue placeholder="Selecionar clínica" />
                </SelectTrigger>
                <SelectContent>
                  {clinics.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                  <SelectItem value="__nova">+ Nova clínica…</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none">
              <Layers aria-hidden className="size-4 text-muted-foreground" />
              <Select value={module?.id ?? "__todos"} onValueChange={(v) => selectModule(v === "__todos" ? null : v)}>
                <SelectTrigger className="h-8 min-w-0 flex-1 sm:w-[220px] sm:flex-none" aria-label="Selecionar módulo">
                  <SelectValue placeholder="Módulo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__todos">Visão da clínica</SelectItem>
                  {modules
                    .filter((m) => m.active)
                    .map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden
                            className="inline-block size-2.5 rounded-full"
                            style={{ backgroundColor: colorCss(m.color) }}
                          />
                          {m.name}
                        </span>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            </div>
          </div>
        </div>

        {bloqueada && clinic ? (
          <div className="border-t border-border bg-muted/40 px-4 py-2 text-center text-xs text-muted-foreground sm:px-6">
            <Badge variant="outline">{lifecycleLabel(clinic.lifecycleStatus)}</Badge>{" "}
            O acesso operacional desta clínica está indisponível.
          </div>
        ) : null}

      </header>

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6">{children}</main>

      <footer className="border-t border-border bg-surface px-4 py-2 text-center text-xs text-muted-foreground sm:px-6">
        Daily — sua rotina em um só lugar
      </footer>

    </div>
  );
}

function MobileNavigation({ nav }: { nav: readonly (typeof NAV)[number][] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Abrir menu de navegação"
          className="text-topbar-foreground hover:bg-topbar-accent hover:text-topbar-foreground"
        >
          <Menu aria-hidden className="size-4" />
          <span>Menu</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Navegação</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {nav.map((item) => {
          const Icon = item.icon;
          return (
            <DropdownMenuItem key={item.to} asChild>
              <Link
                to={item.to}
                className="cursor-pointer"
                activeProps={{ className: "bg-accent font-semibold text-accent-foreground" }}
              >
                <Icon aria-hidden className="size-4" />
                {item.label}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HeaderActions() {
  const { user } = useAuth();
  const platform = usePlatformSession();
  const { isOwner, can } = usePrototypeStore();
  const canOpenSettings =
    isOwner || can("clinica.editar") || can("modulos.criar") || can("equipe.gerenciar") || can("historico.ver");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { resetSession } = usePrototypeStore();

  async function sair() {
    // Limpa de fato os dados do store (e o cache de queries, se houver).
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
    } catch {
      /* cache opcional: não impede a saída */
    }
    const { error } = await supabase.auth.signOut().catch((e: unknown) => ({
      error: e instanceof Error ? e : new Error(String(e)),
    }));
    if (error) {
      toast.error("Não foi possível encerrar a sessão no servidor", {
        description: "A saída não foi confirmada. Tente novamente.",
      });
      return;
    }
    resetSession();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex items-center gap-1">
      {platform.data?.isAdmin ? (
        <Button asChild variant="ghost" size="sm" className="text-topbar-muted hover:bg-topbar-accent hover:text-topbar-foreground">
          <Link to="/plataforma" aria-label="Administração da plataforma">
            <ShieldCheck aria-hidden className="size-4" />
            <span className="hidden xl:inline">Administração da plataforma</span>
          </Link>
        </Button>
      ) : null}
      {user?.email ? (
        <span className="hidden max-w-[180px] truncate text-xs text-topbar-muted xl:inline">{user.email}</span>
      ) : null}
      {canOpenSettings ? (
        <Button asChild variant="ghost" size="sm" className="text-topbar-muted hover:bg-topbar-accent hover:text-topbar-foreground">
          <Link to="/configuracoes" aria-label="Configurações">
            <Settings aria-hidden className="size-4" />
            <span className="hidden xl:inline">Configurações</span>
          </Link>
        </Button>
      ) : null}
      <Button variant="ghost" size="sm" onClick={sair} aria-label="Sair da conta" className="text-topbar-muted hover:bg-topbar-accent hover:text-topbar-foreground">
        <LogOut aria-hidden className="size-4" />
        <span className="hidden xl:inline">Sair</span>
      </Button>
    </div>
  );
}
