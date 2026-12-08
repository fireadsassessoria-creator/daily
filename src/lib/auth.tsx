import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

interface AuthValue {
  /** false enquanto a sessão ainda não foi resolvida (evita mostrar dados antes da hora) */
  resolved: boolean;
  session: Session | null;
  user: User | null;
  /** true quando o link de recuperação abriu uma sessão de redefinição de senha */
  recovery: boolean;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [resolved, setResolved] = useState(false);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    let mounted = true;
    // Um evento de login/logout é sempre mais recente que a leitura inicial.
    let sawEvent = false;

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!mounted) return;
      sawEvent = true;
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") setRecovery(false);
      setSession(next);
      setResolved(true);
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted || sawEvent) return;
        setSession(data.session);
        setResolved(true);
      })
      .catch(() => {
        if (!mounted || sawEvent) return;
        setSession(null);
        setResolved(true);
      });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);


  const value = useMemo<AuthValue>(
    () => ({ resolved, session, user: session?.user ?? null, recovery }),
    [resolved, session, recovery],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth precisa estar dentro de AuthProvider");
  return ctx;
}

/** URL de retorno autorizada: sempre a própria origem deste ambiente de testes. */
export function authRedirectUrl(path = "/auth/nova-senha") {
  if (typeof window === "undefined") return path;
  return `${window.location.origin}${path}`;
}

/** Traduz os erros mais comuns do Supabase Auth. */
export function authErrorMessage(message: string) {
  const m = message.toLowerCase();
  if (m.includes("password is known to be weak") || m.includes("easy to guess"))
    return "Esta senha é muito comum ou fácil de adivinhar. Escolha uma senha mais forte.";
  if (m.includes("invalid login credentials")) return "E-mail ou senha inválidos.";
  if (m.includes("email not confirmed")) return "Confirme seu e-mail antes de entrar.";
  if (m.includes("user already registered")) return "Já existe uma conta com este e-mail.";
  if (m.includes("password should be at least"))
    return "A senha deve ter pelo menos 6 caracteres.";
  if (m.includes("new password should be different") || m.includes("same as the old password"))
    return "A nova senha deve ser diferente da senha atual.";
  if (m.includes("email address is invalid") || m.includes("invalid format for email"))
    return "Informe um e-mail válido.";
  if (m.includes("email rate limit exceeded") || m.includes("only request this after"))
    return "Muitos e-mails enviados. Aguarde alguns minutos antes de pedir novamente.";
  if (m.includes("signups not allowed"))
    return "Novas contas estão desativadas neste momento. Fale com a equipe do Daily.";
  if (m.includes("token has expired") || m.includes("expired"))
    return "Este link expirou. Solicite um novo.";
  if (m.includes("email link is invalid") || m.includes("invalid claim") || m.includes("otp"))
    return "Link inválido ou já utilizado. Solicite um novo link.";
  if (m.includes("rate limit") || m.includes("too many"))
    return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  if (m.includes("auth session missing") || m.includes("invalid claim"))
    return "Sessão de recuperação inválida ou expirada. Solicite um novo link.";
  if (m.includes("failed to fetch"))
    return "Falha de conexão com o servidor de autenticação. Verifique sua internet e tente novamente.";
  // Qualquer outro texto que ainda chegue em inglês técnico é convertido em aviso genérico.
  if (/^[a-z0-9 .,':!/?_-]+$/i.test(message) && /[a-z]{4,}/i.test(message) && !/[áàâãéêíóôõúç]/i.test(message))
    return "Não foi possível concluir a operação. Tente novamente ou solicite um novo link.";
  return message;
}

/** Nome de exibição da conta (nunca expõe o e-mail). */
export function displayNameOf(user: User | null): string {
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const bruto = [meta["display_name"], meta["full_name"], meta["name"], meta["nome"]].find(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  return bruto ? bruto.trim() : "";
}

/** Primeiro nome, para saudações. */
export function firstNameOf(user: User | null): string {
  const nome = displayNameOf(user);
  return nome ? (nome.split(/\s+/)[0] ?? "") : "";
}
