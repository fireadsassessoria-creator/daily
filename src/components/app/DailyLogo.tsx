import { cn } from "@/lib/utils";

type DailyLogoProps = {
  variant?: "dark" | "light";
  symbolOnly?: boolean;
  className?: string;
};

export function DailyLogo({ variant = "dark", symbolOnly = false, className }: DailyLogoProps) {
  const primaryStroke = variant === "light" ? "#FFFFFF" : "#6D466B";

  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-2.5", className)}
      aria-label="Daily"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        className="size-8 shrink-0"
        fill="none"
      >
        <path
          d="M12 10h20c14 0 24 9.5 24 22S46 54 32 54H12"
          stroke={primaryStroke}
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 19h18c9.5 0 17 5.5 17 13s-7.5 13-17 13H12"
          stroke="#D49A9A"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 27v10"
          stroke={primaryStroke}
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
      {symbolOnly ? null : (
        <span className="text-xl font-bold leading-none tracking-normal">Daily</span>
      )}
    </span>
  );
}