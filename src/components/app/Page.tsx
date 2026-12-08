import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { usePrototypeStore } from "@/lib/data/store";
import { canAccess, roleLabel, type AppArea, type Permission } from "@/lib/data/roles";
import { isOperationalStatus, lifecycleLabel } from "@/lib/data/platform";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-normal">{title}</h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card p-6 text-center shadow-sm sm:p-8">
      <h2 className="text-base font-medium">{title}</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">{description}</p>
      {action ? <div className="mt-4 flex justify-center gap-2">{action}</div> : null}
    </div>
  );
}


/**
 * Clínica suspensa ou cancelada pela plataforma: o servidor já bloqueia tudo.
 * Aqui explicamos a situação, sem mandar a pessoa criar outra clínica.
 */
export function ClinicBlocked({ name, status }: { name: string; status: string }) {
  const cancelada = status === "cancelada";
  return (
    <div
      role="status"
      className="rounded-xl border border-border bg-card p-6 text-center shadow-panel sm:p-8"
    >
      <h2 className="text-base font-medium">
        {cancelada ? "Acesso cancelado" : "Acesso suspenso"}
      </h2>
      <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
        A clínica <strong>{name}</strong> está com a situação “{lifecycleLabel(status)}” e, por isso, as áreas de
        trabalho estão indisponíveis. Nenhum dado foi apagado. Se a contratação ainda aguarda a confirmação do
        pagamento, o acesso é liberado assim que a equipe do Daily confirmar. Fale com o responsável pela
        contratação para regularizar.
      </p>

    </div>
  );
}

/** Garante que existe clínica e módulo autorizado antes de mostrar a área. */
export function RequireContext({ children }: { children: ReactNode }) {
  const { ready, loading, error, clinic, modules, membership, role, isOwner, can } = usePrototypeStore();

  if (error) {
    return (
      <EmptyState
        title="Não foi possível confirmar os seus acessos"
        description={`${error} Por segurança, os dados anteriores não são exibidos. Atualize a página para tentar de novo.`}
      />
    );
  }

  if (!ready || (loading && !clinic)) {
    return <div className="p-6 text-sm text-muted-foreground">Carregando…</div>;
  }

  if (!clinic) {
    return (
      <EmptyState
        title="Nenhuma clínica selecionada"
        description="Crie a sua primeira clínica para começar a usar as áreas de trabalho."
        action={
          <Button asChild>
            <Link to="/onboarding">Ir para o início</Link>
          </Button>
        }
      />
    );
  }

  if (!isOperationalStatus(clinic.lifecycleStatus)) {
    return <ClinicBlocked name={clinic.name} status={clinic.lifecycleStatus} />;
  }

  if (role === "professional" && !membership?.professionalId) {
    return (
      <EmptyState
        title="Seu acesso profissional ainda precisa ser vinculado"
        description="Peça ao proprietário ou administrador da clínica para vincular a sua conta ao seu cadastro profissional em Configurações › Equipe e acessos. Até lá, agendas, pacientes, prontuários, cobranças e orçamentos individuais permanecem ocultos."
      />
    );
  }

  // Sem módulo autorizado: acesso limitado — nunca onboarding de nova clínica.
  if (modules.length === 0 && !isOwner && !can("modulos.criar")) {
    return (
      <EmptyState
        title="Acesso limitado nesta clínica"
        description={`Você faz parte da equipe de ${clinic.name}, mas ainda não há nenhum módulo (departamento) liberado para a sua conta. Peça ao proprietário ou a quem gerencia a equipe para liberar os módulos em Configurações › Equipe e acessos.`}
      />
    );
  }

  if (modules.length === 0) {
    return (
      <EmptyState
        title="Esta clínica ainda não tem módulos"
        description="Os módulos (odontologia, medicina, estética, fisioterapia ou nomes livres) organizam pacientes, agendas e profissionais. Crie o primeiro módulo nas configurações."
        action={
          <Button asChild>
            <Link to="/configuracoes">Criar módulo</Link>
          </Button>
        }
      />
    );
  }

  return <>{children}</>;
}

/**
 * Navegação por função. A segurança real está no banco (RLS + RPC);
 * isto apenas evita mostrar áreas que a função não usa.
 */
export function RequireArea({ area, children }: { area: AppArea; children: ReactNode }) {
  const { role, permissions } = usePrototypeStore();

  return (
    <RequireContext>
      {canAccess(area, role, permissions) ? (
        children
      ) : (
        <EmptyState
          title="Sem acesso a esta área"
          description={`A sua função nesta clínica (${roleLabel(role)}) não inclui esta área. Peça ao proprietário ou ao administrador da clínica para revisar o seu acesso em Configurações › Equipe e acessos.`}
          action={
            <Button asChild variant="outline">
              <Link to="/agenda">Voltar para a Agenda</Link>
            </Button>
          }
        />
      )}
    </RequireContext>
  );
}

/**
 * Guarda leve para as configurações: exige uma permissão de administração,
 * sem exigir módulos criados (é aqui que eles são criados).
 */
export function RequireManage({ perm, children }: { perm?: Permission; children: ReactNode }) {
  const { ready, error, clinic, can, isOwner, role } = usePrototypeStore();

  const liberado = perm
    ? can(perm)
    : isOwner || can("clinica.editar") || can("modulos.criar") || can("equipe.gerenciar") || can("historico.ver");

  if (error)
    return (
      <EmptyState
        title="Não foi possível confirmar os seus acessos"
        description={`${error} Por segurança, os dados anteriores não são exibidos.`}
      />
    );
  if (!ready) return <div className="p-6 text-sm text-muted-foreground">Carregando…</div>;
  if (!clinic) {
    return (
      <EmptyState
        title="Nenhuma clínica selecionada"
        description="Crie a sua primeira clínica para configurar módulos, especialidades e equipe."
        action={
          <Button asChild>
            <Link to="/onboarding">Ir para o início</Link>
          </Button>
        }
      />
    );
  }
  if (!isOperationalStatus(clinic.lifecycleStatus)) {
    return <ClinicBlocked name={clinic.name} status={clinic.lifecycleStatus} />;
  }

  if (!liberado) {
    return (
      <EmptyState
        title="Sem acesso a esta configuração"
        description={`A sua função nesta clínica (${roleLabel(role)}) não inclui esta ação. Peça ao proprietário ou a quem gerencia a equipe para revisar as suas permissões.`}
        action={
          <Button asChild variant="outline">
            <Link to="/agenda">Voltar para a Agenda</Link>
          </Button>
        }
      />
    );
  }
  return <>{children}</>;
}
