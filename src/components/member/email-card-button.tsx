"use client";

import { useTransition } from "react";
import { Mail } from "lucide-react";
import { toast } from "sonner";
import { emailMyCard } from "@/app/(dashboard)/dashboard/id-card/actions";
import { Button } from "@/components/ui/button";

export function EmailCardButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      loading={pending}
      onClick={() => start(async () => {
        const r = await emailMyCard();
        if (r.ok) toast.success(r.message ?? "Sent"); else toast.error(r.message);
      })}
    >
      {!pending && <Mail aria-hidden />} {pending ? "Sending…" : "Email it to me again"}
    </Button>
  );
}
