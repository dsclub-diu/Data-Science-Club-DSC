"use client";

import { useState, useTransition } from "react";
import { IdCard } from "lucide-react";
import { toast } from "sonner";
import { regenerateAllIdCards } from "@/app/(admin)/admin/members/actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

/** Super admin: redraw every member's ID card (e.g. after the site URL in the QR changed). */
export function RegenerateAllCards() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(false);
  const [pending, start] = useTransition();

  const run = () => start(async () => {
    try {
      const r = await regenerateAllIdCards(email);
      if (r.ok) { toast.success(r.message ?? "Done."); setOpen(false); setEmail(false); }
      else toast.error(r.message);
    } catch {
      toast.error("Something went wrong. Please try again.");
    }
  });

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
      <DialogTrigger asChild>
        <Button variant="outline" data-testid="regenerate-all-cards"><IdCard aria-hidden /> Regenerate all ID cards</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Regenerate all ID cards</DialogTitle>
          <DialogDescription>
            Redraws every active and alumni member&apos;s card with their current details and QR link, replacing the stored image.
            QR codes keep the same verify code, so printed cards still verify.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-3 rounded-xl border border-border/60 p-3">
          <Checkbox id="regen-email" checked={email} onCheckedChange={(v) => setEmail(v === true)} disabled={pending} />
          <Label htmlFor="regen-email" className="flex-col items-start gap-1 font-normal leading-snug">
            <span className="font-medium">Email each member their new card</span>
            <span className="text-xs text-muted-foreground">Queued and sent within the daily email limit. Off by default.</span>
          </Label>
        </div>
        <DialogFooter>
          <DialogClose asChild><Button variant="ghost" disabled={pending}>Cancel</Button></DialogClose>
          <Button onClick={run} loading={pending} data-testid="regenerate-all-confirm">{pending ? "Regenerating…" : "Regenerate all"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
