import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage, displayNameOf, useAuth } from "@/lib/auth";

/** Seção "Meu perfil": nome de exibição da própria conta (e-mail segue como login). */
export function MyProfileSection() {
  const { user, resolved } = useAuth();
  const [nome, setNome] = useState("");
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    setNome(displayNameOf(user));
  }, [user]);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErro(null);
    const valor = nome.trim().slice(0, 80);
    if (!valor) {
      setErro("Informe um nome de exibição.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ data: { display_name: valor } });
      if (error) {
        setErro(authErrorMessage(error.message));
        return;
      }
      toast.success("Nome de exibição atualizado");
    } catch (e2) {
      setErro(
        `Não foi possível salvar agora. Tente novamente. (${
          e2 instanceof Error ? e2.message : String(e2)
        })`,
      );
    } finally {
      setBusy(false);
    }
  }

  if (!resolved) {
    return (
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-panel">
        <h2 className="text-sm font-medium">Meu perfil</h2>
        <p className="mt-2 text-sm text-muted-foreground">Carregando…</p>
      </section>
    );
  }

  return (
    <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-panel">
      <h2 className="text-sm font-medium">Meu perfil</h2>
      <p className="text-xs text-muted-foreground">
        Vale só para a sua conta. O e-mail continua sendo o seu acesso.
      </p>
      <form onSubmit={salvar} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor="perfil-nome">Nome de exibição</Label>
          <Input
            id="perfil-nome"
            value={nome}
            onChange={(ev) => setNome(ev.target.value)}
            placeholder="Como podemos te chamar?"
            maxLength={80}
            autoComplete="name"
          />
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? "Salvando…" : "Salvar nome"}
        </Button>
      </form>
      {erro ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {erro}
        </p>
      ) : null}
    </section>
  );
}
