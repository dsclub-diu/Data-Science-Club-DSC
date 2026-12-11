import { Check, Circle, Clock } from "lucide-react";
import { formatInstant } from "@/lib/event-format";
import { cn } from "@/lib/utils";

type Step = { label: string; at: string | null; done: boolean };

/** Submitted → Payment verified → Approved. The first unfinished step is "current". */
export function StatusTimeline({ submittedAt, verifiedAt, approvedAt }: { submittedAt: string; verifiedAt: string | null; approvedAt: string | null }) {
  const steps: Step[] = [
    { label: "Submitted", at: submittedAt, done: true },
    { label: "Payment verified", at: verifiedAt, done: !!verifiedAt },
    { label: "Approved", at: approvedAt, done: !!approvedAt },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-4 sm:grid-cols-3" aria-label="Application progress">
      {steps.map((s, i) => {
        const isCurrent = i === current;
        return (
          <li key={s.label} className="relative flex items-start gap-3 sm:flex-col sm:items-center sm:text-center" aria-current={isCurrent ? "step" : undefined}>
            {i > 0 && (
              <span aria-hidden className={cn("absolute top-[15px] left-[calc(-50%-1rem)] hidden h-0.5 w-[calc(100%+1rem)] sm:block", steps[i].done ? "bg-brand-green" : "bg-border")} />
            )}
            <span
              className={cn(
                "relative z-[1] grid size-8 shrink-0 place-items-center rounded-full border-2",
                s.done ? "border-brand-green bg-brand-green text-black" : isCurrent ? "border-brand-blue bg-background text-brand-blue" : "border-border bg-background text-muted-foreground",
              )}
            >
              {s.done ? <Check className="size-4" aria-hidden /> : isCurrent ? <Clock className="size-4" aria-hidden /> : <Circle className="size-3" aria-hidden />}
            </span>
            <span>
              <span className="block text-sm font-medium">{s.label}</span>
              <span className="block text-xs text-muted-foreground">
                {s.done && s.at ? formatInstant(s.at) : isCurrent ? "In progress" : "Waiting"}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
