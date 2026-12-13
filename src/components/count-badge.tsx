import { cn } from "@/lib/utils";

/** Red count pill (e.g. new applications next to Approvals). Nothing for 0. */
export function CountBadge({ n, label, className }: { n: number; label: string; className?: string }) {
  if (n <= 0) return null;
  return (
    <span data-testid="approvals-badge"
      className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs leading-none font-semibold text-white tabular-nums", className)}>
      {n > 99 ? "99+" : n}<span className="sr-only"> {label}</span>
    </span>
  );
}
