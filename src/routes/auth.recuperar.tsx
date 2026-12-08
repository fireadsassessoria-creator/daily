import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage, authRedirectUrl } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/recuperar")({
  head: () => ({
    meta: [
      { title: "Recuperar senha — Daily" },
      {
        name: "description",
        content:
          "Solicite um link de redefinição de senha para a sua conta do Daily.",
      },
      { property: "og:title", content: "Recuperar senha — Daily" },
      {
        property: "og:description",
        content: "Solicitação de link de redefinição de senha por e-mail.",
      },
    ],
  }),
  component: Recuperar,
});

function Recuperar() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: authRedirectUrl("/auth/nova-senha"),
      });
      // Resposta neutra: não revela se o e-mail existe.
      if (err && !/rate limit|too many/i.test(err.message)) {
        setSent(true);
      } else if (err) {
        setError(authErrorMessage(err.message));
      } else {
        setSent(true);
      }
    } catch (e2) {
      setError(
        `Falha de conexão: não foi possível solicitar o link. Tente novamente. (${
          e2 instanceof Error ? e2.message : String(e2)
        })`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1">
      <h1 className="text-2xl font-semibold tracking-tight">Recuperar senha</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Informe o e-mail da conta. Se houver uma conta correspondente, enviaremos um link para
        definir uma nova senha.
      </p>

      <form
        onSubmit={submit}
        className="mt-6 space-y-4 rounded-xl border border-border bg-card p-5 shadow-panel"
      >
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
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {sent ? (
          <p className="text-sm text-foreground">
            Se existir uma conta com este e-mail, o link de redefinição foi enviado. Verifique
            também a caixa de spam.
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Enviando…" : "Enviar link"}
        </Button>
        <div className="border-t border-border pt-3 text-sm">
          <Link to="/auth" className="text-muted-foreground underline hover:text-foreground">
            Voltar para entrar
          </Link>
        </div>
      </form>
    </div>
  );
}
