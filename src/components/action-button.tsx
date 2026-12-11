"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";

/**
 * Button that runs a (bound) server action and toasts the result.
 * With `confirm`, the first click arms it and the second runs it.
 */
export function ActionButton({ action, children, confirm, variant = "outline", size = "sm", ...rest }: {
  action: () => Promise<ActionResult>; children: React.ReactNode; confirm?: string;
  variant?: React.ComponentProps<typeof Button>["variant"]; size?: React.ComponentProps<typeof Button>["size"];
} & Omit<React.ComponentProps<typeof Button>, "onClick" | "variant" | "size" | "children">) {
  const [armed, setArmed] = useState(false);
  const [pending, start] = useTransition();
  return (
    <Button {...rest} size={size} variant={armed ? "destructive" : variant} disabled={pending || rest.disabled}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (confirm && !armed) return setArmed(true);
        start(async () => {
          const r = await action();
          setArmed(false);
          if (r.ok) toast.success(r.message ?? "Done"); else toast.error(r.message);
        });
      }}>
      {armed ? confirm : children}
    </Button>
  );
}
