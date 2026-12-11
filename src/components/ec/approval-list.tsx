"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Check, ExternalLink, X } from "lucide-react";
import { toast } from "sonner";
import { approveAction, rejectAction } from "@/app/(dashboard)/dashboard/approvals/actions";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import { formatInstant, formatMonthYear } from "@/lib/event-format";
import { interestLabel } from "@/lib/membership-data";

export type PendingApplication = {
  id: string;
  full_name: string | null;
  email: string | null;
  photo_url: string | null;
  student_id: string;
  department: string;
  batch: string;
  expected_graduation: string;
  university_email: string;
  phone: string | null;
  github_linkedin: string | null;
  interests: string[];
  bkash_number: string;
  bkash_trxid: string;
  fee_amount: number;
  expected_fee: number;
  created_at: string;
  payment_verified_at: string | null;
  verified_by_name: string | null;
  duplicate_trxid: boolean;
  short_payment: boolean;
  is_self: boolean;
};

export function ApprovalList({ rows }: { rows: PendingApplication[] }) {
  return (
    <ul className="space-y-4">
      {rows.map((r) => <ApplicationCard key={r.id} row={r} />)}
    </ul>
  );
}

function ApplicationCard({ row: r }: { row: PendingApplication }) {
  const [pending, start] = useTransition();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [reason, setReason] = useState("");
  const run = (fn: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.ok) { toast.success(res.message ?? "Done"); after?.(); } else toast.error(res.message);
    });
  const verified = !!r.payment_verified_at;
  const name = r.full_name ?? r.email ?? "Unnamed applicant";

  return (
    <li className="glass rounded-2xl p-5 md:p-6" aria-labelledby={`app-${r.id}`}>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 gap-4">
          <PersonAvatar name={r.full_name} src={r.photo_url} className="size-14" />
          <div className="min-w-0">
            <h2 id={`app-${r.id}`} className="truncate text-lg font-semibold">{name}</h2>
            <p className="text-sm text-muted-foreground">
              {r.student_id} · {r.department}, batch {r.batch} · graduating {formatMonthYear(r.expected_graduation)}
            </p>
            <p className="truncate text-sm text-muted-foreground">{r.university_email}{r.phone ? ` · ${r.phone}` : ""}</p>
            {r.github_linkedin && (
              <a href={r.github_linkedin} target="_blank" rel="noopener noreferrer nofollow" className="mt-0.5 inline-flex items-center gap-1 text-sm text-brand-blue hover:underline">
                Profile link <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
            {r.interests.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {r.interests.map((i) => <Badge key={i} variant="outline">{interestLabel(i)}</Badge>)}
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">Submitted {formatInstant(r.created_at)}</p>
          </div>
        </div>

        <dl className="grid grid-cols-3 gap-3 rounded-xl border border-border/60 p-4 text-sm lg:w-[22rem]">
          <div className="col-span-3 sm:col-span-1 lg:col-span-3">
            <dt className="text-xs text-muted-foreground">TrxID</dt>
            <dd className="font-mono font-semibold tracking-wide">{r.bkash_trxid}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Sender</dt>
            <dd className="font-mono">{r.bkash_number}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Amount</dt>
            <dd className={r.short_payment ? "font-semibold text-destructive" : "font-semibold"}>৳{r.fee_amount}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Payment</dt>
            <dd className={verified ? "font-medium text-brand-green-ink" : "text-muted-foreground"}>{verified ? "Verified" : "Unverified"}</dd>
          </div>
          {(r.duplicate_trxid || r.short_payment) && (
            <dd className="col-span-3 space-y-1" role="note">
              {r.duplicate_trxid && (
                <p className="flex items-center gap-1.5 font-medium text-destructive"><AlertTriangle className="size-4 shrink-0" aria-hidden /> TrxID also used on another application</p>
              )}
              {r.short_payment && (
                <p className="flex items-center gap-1.5 font-medium text-destructive"><AlertTriangle className="size-4 shrink-0" aria-hidden /> Short payment: fee is ৳{r.expected_fee}</p>
              )}
            </dd>
          )}
          {verified && (
            <dd className="col-span-3 text-xs text-muted-foreground">
              Verified by {r.verified_by_name ?? "a reviewer"} · {formatInstant(r.payment_verified_at!)}
            </dd>
          )}
        </dl>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
        {r.is_self ? (
          <p className="text-sm text-muted-foreground">This is your own application; another reviewer has to handle it.</p>
        ) : (
          <>
            <Button disabled={pending} onClick={() => setApproveOpen(true)}>
              <Check aria-hidden /> Approve
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => setRejectOpen(true)}>
              <X aria-hidden /> Reject
            </Button>
          </>
        )}
      </div>

      <Dialog open={approveOpen} onOpenChange={(o) => { if (!pending) setApproveOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve {name}?</DialogTitle>
            <DialogDescription>
              This marks the payment verified, approves the membership and emails the welcome message with the ID card.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-xl border border-border/60 p-4 text-sm" data-testid="approve-statement">
            I checked TrxID <span className="font-mono font-semibold">{r.bkash_trxid}</span> from{" "}
            <span className="font-mono">{r.bkash_number}</span> for <span className="font-semibold">৳{r.fee_amount}</span> on the club&apos;s bKash statement.
          </p>
          {[r.duplicate_trxid && "This TrxID is also used on another application.", r.short_payment && `Short payment: the fee is ৳${r.expected_fee}.`]
            .filter(Boolean).map((w) => (
              <p key={String(w)} className="flex items-center gap-1.5 text-sm font-medium text-destructive" role="note">
                <AlertTriangle className="size-4 shrink-0" aria-hidden /> {w}
              </p>
            ))}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Cancel</Button></DialogClose>
            <Button loading={pending} onClick={() => run(() => approveAction(r.id, r.bkash_trxid), () => setApproveOpen(false))}>
              <Check aria-hidden /> Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {name}?</DialogTitle>
            <DialogDescription>The applicant sees this reason and can fix their details and apply again.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => rejectAction(r.id, reason), () => { setRejectOpen(false); setReason(""); });
            }}
            className="space-y-4"
          >
            <label htmlFor={`reason-${r.id}`} className="text-sm font-medium">Reason</label>
            <Textarea id={`reason-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} rows={4}
              placeholder="e.g. We couldn't find this TrxID in our bKash statement." />
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
              <Button type="submit" variant="destructive" disabled={pending || reason.trim().length < 3}>Reject application</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </li>
  );
}
