"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { restoreCommittee } from "@/app/(admin)/admin/committee/dismiss-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** Super admin: undo a dismissal. Offered only while no newer committee exists (the database checks again). */
export function RestoreCommittee({ id, name, emailsSent }: { id: string; name: string; emailsSent: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const run = () => start(async () => {
    try {
      const r = await restoreCommittee(id);
      if (!r.ok) { toast.error(r.message, { duration: 8000 }); return; }
      toast.success(r.message);
      setOpen(false);
      router.push("/admin/committee");
    } catch {
      toast.error("Something went wrong. Reload the page to see whether it was restored.");
    }
  });
  return (
    <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><RotateCcw aria-hidden /> Restore this committee</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Restore {name}?</DialogTitle>
          <DialogDescription>
            Everyone gets their position and its permissions back, their ID cards are redrawn, and the past committee page and its thank-you email are removed.
            {emailsSent > 0 ? ` ${emailsSent} thank-you email(s) were already sent and can't be recalled. Any still waiting are cancelled.` : " Any thank-you emails still waiting are cancelled."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline" disabled={pending}>Cancel</Button></DialogClose>
          <Button onClick={run} loading={pending}>{pending ? "Restoring…" : "Restore committee"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
