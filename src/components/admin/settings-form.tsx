"use client";

import { useState, useTransition } from "react";
import { Mail, Save, Send, Timer } from "lucide-react";
import { toast } from "sonner";
import { runQueueNow, saveSessionSettings, saveSettings, sendTestEmail } from "@/app/(admin)/admin/settings/actions";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";

const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

export function SettingsForm({ settings, email }: { settings: { membership_fee: number; bkash_number: string; bkash_account_name: string; idle_timeout_minutes: number }; email: string }) {
  const [fee, setFee] = useState(String(settings.membership_fee));
  const [number, setNumber] = useState(settings.bkash_number);
  const [name, setName] = useState(settings.bkash_account_name);
  const [idle, setIdle] = useState(String(settings.idle_timeout_minutes));
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>) => start(async () => {
    const r = await fn();
    if (r.ok) toast.success(r.message ?? "Done"); else toast.error(r.message);
  });
  return (
    <>
      <section className="glass rounded-2xl p-6" aria-labelledby="fee-heading">
        <h2 id="fee-heading" className="text-lg font-semibold">Membership fee and bKash</h2>
        <form className="mt-4 grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); run(() => saveSettings({ membership_fee: fee, bkash_number: number, bkash_account_name: name })); }}>
          <div className="space-y-1.5"><label htmlFor="s-fee" className="text-sm font-medium">Fee (৳)</label>
            <input id="s-fee" type="number" min={1} step={1} className={field} value={fee} onChange={(e) => setFee(e.target.value)} required /></div>
          <div className="space-y-1.5"><label htmlFor="s-num" className="text-sm font-medium">bKash number</label>
            <input id="s-num" type="tel" className={field} value={number} onChange={(e) => setNumber(e.target.value)} required /></div>
          <div className="space-y-1.5"><label htmlFor="s-name" className="text-sm font-medium">Account name</label>
            <input id="s-name" className={field} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required /></div>
          <div className="sm:col-span-3"><Button type="submit" disabled={pending}><Save aria-hidden /> Save</Button></div>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">Changing the fee affects new applications and the “short payment” flag on pending ones.</p>
      </section>
      <section className="glass rounded-2xl p-6" aria-labelledby="session-heading">
        <h2 id="session-heading" className="text-lg font-semibold">Sessions</h2>
        <form className="mt-4 flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); run(() => saveSessionSettings({ idle_timeout_minutes: idle })); }}>
          <div className="space-y-1.5"><label htmlFor="s-idle" className="text-sm font-medium">Sign out after (minutes idle)</label>
            <input id="s-idle" type="number" min={5} max={240} step={1} className={`${field} w-40`} value={idle} onChange={(e) => setIdle(e.target.value)} required /></div>
          <Button type="submit" disabled={pending}><Timer aria-hidden /> Save</Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">
          No mouse, keyboard, scroll or touch activity in any tab for this long signs people out (with a 60-second warning).
          Admin pages always use 15 minutes or less. Everyone must sign in again after 7 days.
        </p>
      </section>
      <section className="glass rounded-2xl p-6" aria-labelledby="test-heading">
        <h2 id="test-heading" className="text-lg font-semibold">Email</h2>
        <p className="mt-1 text-sm text-muted-foreground">Send a test message to {email} through the queue to check SMTP.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending} onClick={() => run(sendTestEmail)}><Mail aria-hidden /> Send test email to me</Button>
          <Button variant="outline" disabled={pending} onClick={() => run(runQueueNow)}><Send aria-hidden /> Send queued mail now</Button>
        </div>
      </section>
    </>
  );
}
