import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { platformSession, type PlatformSession } from "./platform";

/** Sessão da administração da plataforma (o servidor é a fonte da verdade). */
export function usePlatformSession() {
  const { user, resolved } = useAuth();
  return useQuery<PlatformSession>({
    queryKey: ["platform-session", user?.id ?? "anon"],
    queryFn: platformSession,
    enabled: resolved && !!user,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
