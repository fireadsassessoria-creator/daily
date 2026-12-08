import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Daily — gestão integrada em saúde" },
      {
        name: "description",
        content:
          "Gestão integrada para profissionais e negócios de saúde.",
      },
      { property: "og:title", content: "Daily" },
      {
        property: "og:description",
        content: "Gestão integrada para profissionais e negócios de saúde.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  const { resolved, user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!resolved) return;
    navigate({ to: user ? "/home" : "/auth", replace: true });
  }, [resolved, user, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <p className="text-sm text-muted-foreground">Carregando…</p>
    </div>
  );
}
