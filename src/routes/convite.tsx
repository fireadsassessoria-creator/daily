import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { usePrototypeStore } from "@/lib/data/store";
import { permissionLabel, roleLabel } from "@/lib/data/roles";
import { Button } from "@/components/ui/button";
import { DailyLogo } from "@/components/app/DailyLogo";

export const PENDING_INVITE_KEY = "gestao-clinicas.convite-pendente";

interface ConviteSearch {
  token?: string;
}

export const Route = createFileRoute("/convite")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): ConviteSearch =>
    typeof search["token"] === "string" ? { token: search["token"] } : {},
  head: () => ({
    meta: [
      { title: "Convite para equipe — Daily" },
      {
        name: "description",
        content:
          "Aceite o convite para participar da equipe de uma clínica. O convite só pode ser aceito pela conta com o e-mail convidado.",
      },
      { property: "og:title", content: "Convite para equipe — Daily" },
      {
        property: "og:description",
        content: "Tela de aceite de convite de equipe do Daily.",
      },
    ],
  }),
  component: Convite,
});

type Status =
  | "carregando"
  | "sem-token"
  | "sem-sessao"
  | "valido"
  | "invalido"
  | "expirado"
  | "revogado"
  | "aceito"
  | "email-diferente"
  | "sem-autoridade"
  | "erro"
  | "ok";

const MENSAGEM: Record<string, { titulo: string; texto: string }> = {
  invalido: {
    titulo: "Convite não encontrado",
    texto: "Este link não corresponde a nenhum convite. Peça um link novo a quem administra a clínica.",
  },
  expirado: {
    titulo: "Convite expirado",
    texto: "Convites valem 7 dias. Peça um convite novo a quem administra a clínica.",
  },
  revogado: {
    titulo: "Convite revogado",
    texto: "Este convite foi cancelado por quem administra a clínica e não pode mais ser aceito.",
  },
  aceito: {
    titulo: "Convite já utilizado",
    texto: "Este convite já foi aceito uma vez. Se você já faz parte da equipe, basta entrar normalmente.",
  },
  "email-diferente": {
    titulo: "Convite de outro e-mail",
    texto:
      "Este convite foi feito para um endereço de e-mail diferente do da conta em que você está. Entre com a conta convidada e abra o link novamente.",
  },
  "sem-autoridade": {
    titulo: "Convite sem validade atual",
    texto:
      "Quem criou este convite não tem mais autoridade para conceder acesso a esta clínica. Peça um convite novo a quem gerencia a equipe hoje.",
  },
};

function Convite() {
  const { token } = Route.useSearch();
  const { resolved, user } = useAuth();
  const { refresh, selectClinic } = usePrototypeStore();
  const navigate = useNavigate();

  const [status, setStatus] = useState<Status>("carregando");
  const [detalhe, setDetalhe] = useState<{
    clinic: string;
    role: string;
    email: string;
    modules: string[];
    permissions: string[];
  }>({ clinic: "", role: "", email: "", modules: [], permissions: [] });
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [clinicIdAceito, setClinicId] = useState<string | null>(null);

  useEffect(() => {
    if (!resolved) return;
    if (!token) {
      setStatus("sem-token");
      return;
    }
    if (!user) {
      try {
        sessionStorage.setItem(PENDING_INVITE_KEY, `/convite?token=${token}`);
      } catch {
        /* sessão do navegador indisponível: o link continua funcionando manualmente */
      }
      setStatus("sem-sessao");
      return;
    }
    let ativo = true;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("peek_clinic_invite", { _token: token });
        if (!ativo) return;
        if (error) {
          setErro(error.message);
          setStatus("erro");
          return;
        }
        const r = data as {
          status: string;
          clinic_name?: string;
          role?: string;
          email?: string;
          modules?: string[];
          permissions?: string[];
        };
        setDetalhe({
          clinic: r.clinic_name ?? "",
          role: r.role ?? "",
          email: r.email ?? "",
          modules: r.modules ?? [],
          permissions: r.permissions ?? [],
        });
        setStatus(r.status === "valido" ? "valido" : (r.status as Status));
      } catch (e) {
        if (!ativo) return;
        setErro(e instanceof Error ? e.message : String(e));
        setStatus("erro");
      }
    })();
    return () => {
      ativo = false;
    };
  }, [resolved, user, token]);

  async function aceitar() {
    if (busy || !token) return;
    setBusy(true);
    setErro(null);
    try {
      const { data, error } = await supabase.rpc("accept_clinic_invite", { _token: token });
      if (error) {
        setErro(error.message);
        setStatus("erro");
        return;
      }
      const r = data as { status: string; clinic_name?: string; role?: string; clinic_id?: string };
      if (r.status === "ok") {
        setDetalhe((d) => ({ ...d, clinic: r.clinic_name ?? d.clinic, role: r.role ?? d.role }));
        if (r.clinic_id) setClinicId(r.clinic_id);
        setStatus("ok");
        // O vínculo acabou de ser criado: recarrega os dados e já entra na clínica certa.
        const ok = await refresh();
        if (ok && r.clinic_id) selectClinic(r.clinic_id);
        return;
      }
      setStatus(r.status as Status);
    } catch (e) {
      setErro(
        `Falha de conexão: não foi possível confirmar o aceite. Abra o link novamente para conferir. (${
          e instanceof Error ? e.message : String(e)
        })`,
      );
      setStatus("erro");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
        <DailyLogo className="mb-3" />
        <div className="mt-1 rounded-xl border border-border bg-card p-5 shadow-panel">
          {status === "carregando" ? <p className="text-sm text-muted-foreground">Verificando o convite…</p> : null}

          {status === "sem-token" ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Link incompleto</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                O endereço não contém o código do convite. Peça o link completo a quem administra a clínica.
              </p>
            </>
          ) : null}

          {status === "sem-sessao" ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Entre para aceitar o convite</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Crie sua conta ou entre com o e-mail que recebeu o convite. Depois de entrar, você volta para esta
                tela automaticamente.
              </p>
              <Button asChild className="mt-4 w-full">
                <Link to="/auth">Entrar ou criar conta</Link>
              </Button>
            </>
          ) : null}

          {status === "valido" ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Convite para {detalhe.clinic}</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Você foi convidado como <strong className="text-foreground">{roleLabel(detalhe.role)}</strong> usando o
                e-mail {detalhe.email}.
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                Módulos incluídos:{" "}
                <strong className="text-foreground">
                  {detalhe.modules.length > 0 ? detalhe.modules.join(", ") : "nenhum módulo"}
                </strong>
                .
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Permissões:{" "}
                {detalhe.permissions.length > 0
                  ? detalhe.permissions.map(permissionLabel).join(", ")
                  : "nenhuma permissão"}
                . O acesso final é conferido de novo no aceite, conforme a autoridade atual de quem convidou.
              </p>
              <Button className="mt-4 w-full" onClick={() => void aceitar()} disabled={busy}>
                {busy ? "Aceitando…" : "Aceitar convite"}
              </Button>
            </>
          ) : null}

          {status === "ok" ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Convite aceito</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Você agora faz parte da equipe de {detalhe.clinic} como {roleLabel(detalhe.role)}.
              </p>
              <Button
                className="mt-4 w-full"
                onClick={() => {
                  void (async () => {
                    const ok = await refresh();
                    if (ok && clinicIdAceito) selectClinic(clinicIdAceito);
                    navigate({ to: "/agenda", replace: true });
                  })();
                }}
              >
                Ir para a clínica
              </Button>
            </>
          ) : null}

          {MENSAGEM[status] ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">{MENSAGEM[status]?.titulo}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{MENSAGEM[status]?.texto}</p>
              <Button asChild variant="outline" className="mt-4 w-full">
                <Link to="/auth">Voltar para o acesso</Link>
              </Button>
            </>
          ) : null}

          {status === "erro" ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Não foi possível verificar o convite</h1>
              <p role="alert" className="mt-2 text-sm text-destructive">
                {erro ?? "Erro desconhecido."}
              </p>
              <Button variant="outline" className="mt-4 w-full" onClick={() => window.location.reload()}>
                Tentar novamente
              </Button>
            </>
          ) : null}
        </div>
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Daily — gestão de clínicas
        </p>

      </div>
    </div>
  );
}
