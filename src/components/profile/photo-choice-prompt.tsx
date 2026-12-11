"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { choosePhoto } from "@/app/(dashboard)/dashboard/profile/actions";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * One-time choice after an admin linked your name-only committee record to your
 * account and it had a photo while you already had one (migration 023). Shown on
 * every page until answered; "Later" hides it until the next page load.
 */
export function PhotoChoicePrompt({ name, current, club }: { name: string | null; current: string | null; club: string }) {
  const [open, setOpen] = useState(true);
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<"mine" | "club" | null>(null);
  const router = useRouter();
  const pick = (useClub: boolean) => {
    setPicked(useClub ? "club" : "mine");
    start(async () => {
      const r = await choosePhoto(useClub);
      if (r.ok) { toast.success(r.message ?? "Saved"); setOpen(false); router.refresh(); } else toast.error(r.message);
    });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!pending) setOpen(o); }}>
      <DialogContent data-testid="photo-choice">
        <DialogHeader>
          <DialogTitle>Which photo do you want to use?</DialogTitle>
          <DialogDescription>
            The club had a photo of you on the committee page. Pick the one to show on the committee page, your ID card and
            club emails. The other one is deleted.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 py-2">
          <figure className="flex flex-col items-center gap-2">
            <PersonAvatar name={name} src={current} className="size-28 text-3xl" />
            <figcaption className="text-sm text-muted-foreground">Your photo</figcaption>
          </figure>
          <figure className="flex flex-col items-center gap-2">
            <PersonAvatar name={name} src={club} className="size-28 text-3xl" />
            <figcaption className="text-sm text-muted-foreground">The club&apos;s photo</figcaption>
          </figure>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>Later</Button>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={pending} loading={pending && picked === "mine"} onClick={() => pick(false)}>Keep mine</Button>
            <Button type="button" disabled={pending} loading={pending && picked === "club"} onClick={() => pick(true)}>Use the club&apos;s photo</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
