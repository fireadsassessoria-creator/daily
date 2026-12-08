import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DailyLogo } from "@/components/app/DailyLogo";

export const Route = createFileRoute("/auth")({
  component: AuthLayout,
});

function AuthLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
        <DailyLogo className="mb-3" />
        <p className="text-sm text-muted-foreground">Sua rotina em um só lugar.</p>
        <Outlet />
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Daily — gestão de clínicas
        </p>

      </div>
    </div>
  );
}
