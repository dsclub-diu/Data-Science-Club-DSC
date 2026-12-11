"use client";

import { useFormStatus } from "react-dom";
import { signInWithGoogle } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";

/**
 * "Sign in": one click goes straight to Google. Afterwards the user comes back to
 * `next` if given, else to a ?next= on the current URL (set when a protected page
 * sent them home), else to the page they were on.
 */
export function SignInButton({
  next,
  label = "Sign in",
  size = "default",
  variant = "default",
  className,
}: {
  next?: string;
  label?: string;
  size?: "default" | "sm" | "lg";
  variant?: "default" | "secondary" | "ghost";
  className?: string;
}) {
  return (
    <form
      action={signInWithGoogle}
      onSubmit={(e) => {
        const input = e.currentTarget.elements.namedItem("next") as HTMLInputElement;
        if (next) { input.value = next; return; }
        const params = new URLSearchParams(window.location.search);
        const wanted = params.get("next");
        // Drop one-off notice params so returning doesn't repeat the notice.
        for (const k of ["next", "signin", "denied", "signed_out"]) params.delete(k);
        input.value = wanted ?? window.location.pathname + (params.size ? `?${params}` : "");
      }}
    >
      <input type="hidden" name="next" defaultValue={next ?? "/"} />
      <Submit label={label} size={size} variant={variant} className={className} />
    </form>
  );
}

function Submit({ label, size, variant, className }: { label: string; size: "default" | "sm" | "lg"; variant: "default" | "secondary" | "ghost"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size={size} variant={variant} loading={pending} className={className}>
      {label}
    </Button>
  );
}
