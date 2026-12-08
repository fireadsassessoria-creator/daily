import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage, useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/nova-senha")({
  head: () => ({
    meta: [
      { title: "Definir nova senha — Daily" },
      {
        name: "description",
        content:
          "Defina uma nova senha usando o link de recuperação recebido por e-mail.",
      },
      { property: "og:title", content: "Definir nova senha — Daily" },
      {
        property: "og:description",
        content: "Conclusão do fluxo de recuperação de senha.",
      },
    ],
  }),
  component: NovaSenha,
});

/** Converte o retorno técnico do link de recuperação em aviso claro em português. */
function traduzLink(descricao: string) {
  const d = descricao.toLowerCase();
  if (d.includes("expired")) return "O link expirou.";
  if (d.includes("already been used") || d.includes("already used"))
    return "O link já foi utilizado.";
  if (d.includes("invalid")) return "O link é inválido.";
  return "O servidor não validou este link.";
}

function NovaSenha() {
  const navigate = useNavigate();
  const { resolved, session, recovery } = useAuth();
  // O conteúdo depende do link e da sessão (só existem no navegador):
  // renderiza o mesmo texto no servidor e na primeira passagem do cliente.
  const [hydrated, setHydrated] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHydrated(true);
    const raw = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.search.slice(1);
    const params = new URLSearchParams(raw);
    const description = params.get("error_description") ?? params.get("error");
    if (description) setLinkError(traduzLink(decodeURIComponent(description.replace(/\+/g, " "))));
  }, []);

  const checking = !hydrated || !resolved;
  // Só uma sessão de recuperação (evento PASSWORD_RECOVERY) valida o link.
  const canReset = recovery && !linkError;
  const signedIn = Boolean(session) && !recovery;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (password.length < 6) return setError("A senha deve ter pelo menos 6 caracteres.");
    if (password !== confirm) return setError("As senhas não conferem.");
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) {
        setError(authErrorMessage(err.message));
        return;
      }
      toast.success("Senha atualizada");
      navigate({ to: "/agenda", replace: true });
    } catch (e2) {
      setError(
        `Falha de conexão ao salvar a senha: não é possível confirmar se ela foi alterada. Tente novamente. (${
          e2 instanceof Error ? e2.message : String(e2)
        })`,
      );
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form
      onSubmit={submit}
      className="mt-6 space-y-4 rounded-xl border border-border bg-card p-5 shadow-panel"
    >
      <div className="space-y-1.5">
        <Label htmlFor="nova">Nova senha</Label>
        <Input
          id="nova"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="confirma">Confirmar nova senha</Label>
        <Input
          id="confirma"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
          minLength={6}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Salvando…" : "Salvar nova senha"}
      </Button>
    </form>
  );

  return (
    <div className="mt-1">
      <h1 className="text-2xl font-semibold tracking-tight">
        {signedIn && !canReset ? "Alterar senha da conta" : "Definir nova senha"}
      </h1>

      {checking ? (
        <p className="mt-4 text-sm text-muted-foreground">Validando o link…</p>
      ) : canReset ? (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Link de recuperação validado. Defina a nova senha da sua conta.
          </p>
          {form}
        </>
      ) : signedIn ? (
        <>
          <p role="alert" className="mt-2 text-sm text-destructive">
            O link de recuperação não foi validado nesta sessão (link ausente, já usado ou
            expirado).
            {linkError ? ` ${linkError}` : ""}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Você já está conectado nesta conta, então pode alterar a senha diretamente. Se você não
            reconhece esta sessão, solicite um novo link.
          </p>
          {form}
          <div className="mt-4">
            <Button asChild variant="outline">
              <Link to="/auth/recuperar">Solicitar novo link</Link>
            </Button>
          </div>
        </>
      ) : (
        <div className="mt-6 rounded-xl border border-border bg-card p-5 shadow-panel">
          <p role="alert" className="text-sm text-destructive">
            Link de recuperação inválido ou expirado.
            {linkError ? ` ${linkError}` : ""} Solicite um novo link.
          </p>
          <div className="mt-4">
            <Button asChild variant="outline">
              <Link to="/auth/recuperar">Solicitar novo link</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
