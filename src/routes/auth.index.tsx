import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage, authRedirectUrl, useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PENDING_INVITE_KEY } from "@/routes/convite";
import { brl } from "@/lib/data/commercial";
import {
  listPublicPlans,
  monthlyTotalCents,
  readSignupDraft,
  saveSignupDraft,
} from "@/lib/data/signup";

interface AuthSearch {
  modo?: "criar";
}

export const Route = createFileRoute("/auth/")({
  validateSearch: (search: Record<string, unknown>): AuthSearch =>
    search["modo"] === "criar" ? { modo: "criar" } : {},
  head: () => ({
    meta: [
      { title: "Entrar ou criar conta — Daily" },
      {
        name: "description",
        content:
          "Acesso ao Daily: entrar com e-mail e senha ou criar uma conta com confirmação por e-mail.",
      },
      { property: "og:title", content: "Entrar ou criar conta — Daily" },
      {
        property: "og:description",
        content: "Autenticação por e-mail e senha do Daily.",
      },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { user, resolved } = useAuth();
  const navigate = useNavigate();
  const { modo } = Route.useSearch();
  const [mode, setMode] = useState<"entrar" | "criar">(modo === "criar" ? "criar" : "entrar");
  const [email, setEmail] = useState("");
  const [nome, setNome] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Convite pendente: enquanto existir, o fluxo comercial (plano/módulos/cupom)
  // é ignorado e o redirecionamento para /convite?token= tem prioridade.
  const [invitePendente, setInvitePendente] = useState(false);

  // Rascunho comercial vindo de /planos (apenas plano, quantidade e cupom).
  const [planId, setPlanId] = useState("");
  const [modulos, setModulos] = useState(1);
  const [cupom, setCupom] = useState("");

  useEffect(() => {
    try {
      const destino = sessionStorage.getItem(PENDING_INVITE_KEY);
      if (destino && destino.startsWith("/convite?token=")) {
        setInvitePendente(true);
        return;
      }
    } catch {
      // sessionStorage indisponível: trata como sem convite.
    }
    const draft = readSignupDraft();
    if (!draft) return;
    setPlanId(draft.planId);
    setModulos(draft.contractedModules);
    setCupom(draft.couponCode);
  }, []);

  const comercial = mode === "criar" && planId !== "" && !invitePendente;
  const planos = useQuery({
    queryKey: ["public-plans"],
    queryFn: listPublicPlans,
    retry: false,
    enabled: comercial,
  });
  const plano = useMemo(
    () => (planos.data ?? []).find((p) => p.id === planId) ?? null,
    [planos.data, planId],
  );
  const total = monthlyTotalCents(plano, modulos);
  const adicionais = plano ? Math.max(modulos - plano.includedModules, 0) : 0;

  useEffect(() => {
    if (!resolved || !user) return;
    let destino: string | null = null;
    try {
      destino = sessionStorage.getItem(PENDING_INVITE_KEY);
      if (destino) sessionStorage.removeItem(PENDING_INVITE_KEY);
    } catch {
      destino = null;
    }
    if (destino && destino.startsWith("/convite?token=")) {
      window.location.replace(destino);
      return;
    }
    // Com convite pendente, um rascunho comercial antigo não deve levar ao onboarding.
    if (invitePendente) {
      navigate({ to: "/agenda", replace: true });
      return;
    }
    if (readSignupDraft()) {
      navigate({ to: "/onboarding", replace: true });
      return;
    }
    navigate({ to: "/agenda", replace: true });
  }, [resolved, user, navigate, invitePendente]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setInfo(null);
    if (!email.trim() || !password) {
      setError("Informe e-mail e senha.");
      return;
    }
    if (mode === "criar" && !nome.trim()) {
      setError("Informe como podemos te chamar.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "criar") {
        // Convite pendente: não salvar rascunho comercial no signUp.
        if (planId && !invitePendente) {
          saveSignupDraft({ planId, contractedModules: modulos, couponCode: cupom });
        }
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: authRedirectUrl("/auth"),
            data: { display_name: nome.trim().slice(0, 80) },
          },
        });
        if (err) {
          setError(authErrorMessage(err.message));
          return;
        }
        if (!data.session) {
          setInfo(
            "Conta criada. Enviamos um e-mail de confirmação: confirme o endereço para poder entrar.",
          );
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) {
          setError(authErrorMessage(err.message));
          return;
        }
        toast.success("Sessão iniciada");
        navigate({ to: "/agenda", replace: true });
      }
    } catch (e2) {
      setError(
        `Falha de conexão com o servidor de autenticação. Tente novamente. (${
          e2 instanceof Error ? e2.message : String(e2)
        })`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1">
      <h1 className="text-2xl font-semibold tracking-tight">
        {mode === "entrar" ? "Entrar" : "Criar conta"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {mode === "entrar"
          ? "Use o e-mail e a senha da sua conta Daily."
          : "A conta é criada com confirmação por e-mail."}
      </p>

      {comercial ? (
        <section
          aria-label="Resumo da contratação"
          className="mt-6 space-y-4 rounded-xl border border-border bg-card p-5 shadow-panel"
        >
          {planos.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando o plano escolhido…</p>
          ) : planos.error ? (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível carregar o plano agora. Você pode criar a conta e escolher o plano em seguida.
            </p>
          ) : plano ? (
            <>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Plano escolhido</p>
                <h2 className="text-lg font-semibold">{plano.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {brl(plano.monthlyPriceCents)}/mês · até {plano.includedUsers} usuários ·{" "}
                  {plano.includedModules} departamento incluído
                  {plano.extraModulePriceCents
                    ? ` · adicional ${brl(plano.extraModulePriceCents)}/mês`
                    : ""}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="qtd-modulos">Departamentos contratados</Label>
                <Input
                  id="qtd-modulos"
                  type="number"
                  min={1}
                  max={50}
                  inputMode="numeric"
                  value={modulos}
                  onChange={(e) =>
                    setModulos(Math.max(1, Math.min(50, Number(e.target.value) || 1)))
                  }
                />
                <p className="text-xs text-muted-foreground">
                  {adicionais === 0
                    ? "Nenhum departamento adicional."
                    : `${adicionais} departamento(s) adicional(is) de ${brl(plano.extraModulePriceCents)} por mês.`}
                </p>
              </div>

              <div className="rounded-lg bg-muted/40 p-3 text-sm">
                <p className="font-medium">
                  Total mensal: {total === null ? "Sob consulta" : `${brl(total)} por mês`}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {brl(plano.monthlyPriceCents)} do plano {plano.name}
                  {adicionais > 0 && plano.extraModulePriceCents
                    ? ` + ${adicionais} × ${brl(plano.extraModulePriceCents)}`
                    : ""}
                  .
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cupom">Cupom (opcional)</Label>
                <Input
                  id="cupom"
                  value={cupom}
                  onChange={(e) => setCupom(e.target.value.toUpperCase())}
                  placeholder="Informe o código, se tiver um"
                  autoComplete="off"
                  className="uppercase"
                />
                <p className="text-xs text-muted-foreground">
                  O cupom é conferido depois da confirmação do e-mail e pode ter restrição de e-mail, plano e prazo.
                </p>
              </div>

              <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
                Não há pagamento on-line. Sem um cupom válido, a contratação fica aguardando a confirmação manual do
                pagamento pela equipe do Daily.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Plano indisponível no momento. Crie a conta e escolha o plano em seguida.
            </p>
          )}
        </section>
      ) : null}

      <form
        onSubmit={submit}
        className="mt-6 space-y-4 rounded-xl border border-border bg-card p-5 shadow-panel"
      >
        {mode === "criar" ? (
          <div className="space-y-1.5">
            <Label htmlFor="nome">Como podemos te chamar?</Label>
            <Input
              id="nome"
              type="text"
              autoComplete="name"
              placeholder="Seu nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              maxLength={80}
            />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="senha">Senha</Label>
          <Input
            id="senha"
            type="password"
            autoComplete={mode === "entrar" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {info ? <p className="text-sm text-foreground">{info}</p> : null}

        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Enviando…" : mode === "entrar" ? "Entrar" : "Criar conta"}
        </Button>

        <div className="flex items-center justify-between border-t border-border pt-3 text-sm">
          <button
            type="button"
            className="text-muted-foreground underline hover:text-foreground"
            onClick={() => {
              setMode(mode === "entrar" ? "criar" : "entrar");
              setError(null);
              setInfo(null);
            }}
          >
            {mode === "entrar" ? "Criar uma conta" : "Já tenho uma conta"}
          </button>
          <Link to="/auth/recuperar" className="text-muted-foreground underline hover:text-foreground">
            Esqueci a senha
          </Link>
        </div>
      </form>
    </div>
  );
}
