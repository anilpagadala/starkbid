import { cn } from "@/lib/utils";

export const buttonClass = (variant = "primary", className) => cn(
  "inline-flex min-h-10 select-none items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50",
  {
    primary: "bg-primary text-primary-foreground hover:bg-emerald-800 dark:hover:bg-emerald-400",
    outline: "border border-input bg-card text-foreground hover:bg-secondary",
    ghost: "text-foreground hover:bg-secondary",
    danger: "border border-destructive text-destructive hover:bg-destructive/10",
  }[variant],
  className,
);
