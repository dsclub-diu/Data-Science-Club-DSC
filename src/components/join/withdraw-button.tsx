"use client";

import { useState, useTransition } from "react";
import { withdrawApplication } from "@/app/(public)/join/actions";
import { Button } from "@/components/ui/button";

/** Two-step inline confirm (no browser dialog). */
export function WithdrawButton() {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  if (!confirming) {
    return <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>Withdraw application</Button>;
  }
  return (
    <div role="group" aria-label="Confirm withdrawal" className="flex flex-wrap items-center gap-2 text-sm">
      <span>Withdraw your application?</span>
      <Button variant="destructive" size="sm" disabled={pending} onClick={() => start(() => withdrawApplication())}>
        {pending ? "Withdrawing…" : "Yes, withdraw"}
      </Button>
      <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirming(false)} autoFocus>Keep it</Button>
    </div>
  );
}
