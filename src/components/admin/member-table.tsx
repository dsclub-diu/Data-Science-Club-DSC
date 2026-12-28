"use client";

import { useState, useTransition } from "react";
import { ArrowUpDown, Ban, Download, ExternalLink, IdCard, MailPlus, MoreHorizontal, Pencil, QrCode, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { editMemberDetails, emailUpdatedIdCard, regenerateCards, resendWelcomeEmail, suspendMembers, unsuspendMember } from "@/app/(admin)/admin/members/actions";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import { formatMonthYear } from "@/lib/event-format";
import type { MemberDetailsInput } from "@/lib/membership";
import { dateToMonth, DEPARTMENTS } from "@/lib/membership-data";
import { cn } from "@/lib/utils";

export type DirectoryRow = {
  id: string; full_name: string | null; email: string | null; photo_url: string | null; member_code: string | null;
  student_id: string; department: string; batch: string; expected_graduation: string | null; phone: string | null;
  university_email: string; status: string; suspension_reason: string | null; rejection_reason: string | null;
  fee_amount: number | null; bkash_trxid: string | null; approved_at: string | null; created_at: string; card_generated_at: string | null;
  position_name: string | null; position_tier: number | null; past_ec: boolean; is_super_admin: boolean; total: number;
};

/** Role badges: "EC · <position>" (current committee), "Past EC", or "Member"; plus "Super admin". */
export function RoleBadges({ r }: { r: Pick<DirectoryRow, "position_name" | "past_ec" | "is_super_admin"> }) {
  return (
    <div className="flex min-w-0 flex-wrap justify-end gap-1 @4xl:justify-start">
      {r.position_name ? (
        // Long position names wrap onto more lines instead of widening the table.
        <Badge title={r.position_name} className="h-auto max-w-full shrink justify-start rounded-xl border-transparent bg-brand-blue text-left break-words whitespace-normal text-white dark:bg-brand-blue/90" data-role="ec">EC · {r.position_name}</Badge>
      ) : r.past_ec ? (
        <Badge variant="outline" className="rounded-full border-brand-blue/40 text-brand-blue" data-role="past-ec">Past EC</Badge>
      ) : (
        <Badge variant="outline" className="rounded-full text-muted-foreground" data-role="member">Member</Badge>
      )}
      {r.is_super_admin && <Badge variant="outline" className="rounded-full border-brand-green/50 bg-brand-green/10 text-brand-green-ink" data-role="super-admin">Super admin</Badge>}
    </div>
  );
}

const STATUS_CLS: Record<string, string> = {
  active: "border-brand-green/40 bg-brand-green/10 text-brand-green-ink",
  alumni: "border-brand-blue/40 bg-brand-blue/10 text-brand-blue",
  pending: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  suspended: "border-destructive/40 bg-destructive/10 text-destructive",
  rejected: "border-border bg-muted text-muted-foreground",
};

export function MemberTable({ rows, canEdit, canExport, roleSort }: {
  rows: DirectoryRow[]; canEdit: boolean; canExport: boolean;
  /** Link that toggles sorting by role, and whether it is on. */
  roleSort?: { href: string; active: boolean };
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [suspendIds, setSuspendIds] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState<{ row: DirectoryRow; v: MemberDetailsInput } | null>(null);
  const openEdit = (r: DirectoryRow) => setEditing({ row: r, v: { student_id: r.student_id, department: r.department, batch: r.batch, expected_graduation: dateToMonth(r.expected_graduation) } });
  const setField = (k: keyof MemberDetailsInput, val: string) => setEditing((e) => (e ? { ...e, v: { ...e.v, [k]: val } } : e));
  const [viewing, setViewing] = useState<DirectoryRow | null>(null);
  // Open the card popup from a row click, but never from the checkbox, the actions menu,
  // links, or anything portaled out of the row (menus, dialogs: React events bubble through portals).
  const onRowClick = (e: React.MouseEvent<HTMLTableRowElement>, r: DirectoryRow) => {
    const t = e.target as HTMLElement;
    if (!e.currentTarget.contains(t)) return;
    if (t.closest("button, a, input, label, [role=checkbox], [role=menuitem], [data-no-row-open]")) return;
    if (window.getSelection()?.toString()) return; // selecting text, not clicking
    setViewing(r);
  };
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>, after?: () => void) => start(async () => {
    const r = await fn();
    if (r.ok) { toast.success(r.message ?? "Done"); after?.(); } else toast.error(r.message);
  });
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const sel = [...selected];

  return (
    // Sized by the space it has (@container), not the window: a table from 56rem, stacked cards below. Never scrolls sideways.
    <section className="glass @container overflow-hidden rounded-2xl">
      {(canEdit || canExport) && (
        <div className={cn("flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3 text-sm", !sel.length && "text-muted-foreground")} aria-live="polite">
          <label className="flex items-center gap-2 @4xl:hidden">
            <Checkbox aria-label="Select everyone on this page" checked={allOn} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} /> All
          </label>
          <span className="mr-2">{sel.length ? `${sel.length} selected` : "Select members for bulk actions"}</span>
          {sel.length > 0 && canEdit && (
            <>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => regenerateCards(sel, false), () => setSelected(new Set()))}><IdCard aria-hidden /> Regenerate cards</Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setSuspendIds(sel)}><Ban aria-hidden /> Suspend</Button>
            </>
          )}
          {sel.length > 0 && canExport && (
            <Button size="sm" variant="outline" asChild><a href={`/admin/members/export?ids=${sel.join(",")}`}><Download aria-hidden /> Export selected</a></Button>
          )}
        </div>
      )}
      <div>
        <table className="block w-full text-sm @4xl:table @4xl:table-fixed">
          <thead className="hidden text-left text-xs text-muted-foreground @4xl:table-header-group">
            <tr className="border-b border-border/60">
              {(canEdit || canExport) && (
                <th className="w-11 py-3 pr-2 pl-4"><Checkbox aria-label="Select all on this page" checked={allOn} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
              )}
              <th className="w-[23%] px-2 py-3 font-medium">Member</th>
              <th className="px-2 py-3 font-medium" aria-sort={roleSort?.active ? "ascending" : undefined}>
                {roleSort ? (
                  <a href={roleSort.href} className={cn("inline-flex items-center gap-1 hover:text-brand-blue", roleSort.active && "font-semibold text-foreground")}
                    title={roleSort.active ? "Sorted by role; click for newest first" : "Sort by role"}>
                    Role <ArrowUpDown className="size-3" aria-hidden /><span className="sr-only">{roleSort.active ? " (sorted; click for newest first)" : " (click to sort)"}</span>
                  </a>
                ) : "Role"}
              </th>
              <th className="w-32 px-2 py-3 font-medium">Code / ID</th>
              <th className="w-28 px-2 py-3 font-medium">Dept · batch</th>
              <th className="w-28 px-2 py-3 font-medium">Status</th>
              <th className="w-28 px-2 py-3 font-medium">Graduates</th>
              {canEdit && <th className="w-13 px-2 py-3"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody className="block @4xl:table-row-group">
            {rows.map((r) => (
              <tr key={r.id} data-committee={r.position_name ? "" : undefined} data-member-row={r.id} onClick={(e) => onRowClick(e, r)}
                className={cn("grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-2 border-b border-border/40 p-4 last:border-0 hover:bg-accent/40 @4xl:table-row",
                  r.position_name && "bg-brand-blue/[0.04] shadow-[inset_3px_0_0_var(--color-brand-blue)] @4xl:shadow-none @4xl:[&>td:first-child]:shadow-[inset_3px_0_0_var(--color-brand-blue)]")}>
                {(canEdit || canExport) && (
                  <td className="self-center @4xl:py-3 @4xl:pr-2 @4xl:pl-4" data-no-row-open><Checkbox aria-label={`Select ${r.full_name ?? r.email}`} checked={selected.has(r.id)} onCheckedChange={(v) => toggle(r.id, !!v)} /></td>
                )}
                <td className="col-start-2 row-start-1 min-w-0 @4xl:px-2 @4xl:py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <PersonAvatar name={r.full_name} src={r.photo_url} className="size-9" />
                    <div className="min-w-0">
                      <button type="button" onClick={() => setViewing(r)} title={r.full_name ?? undefined} className="line-clamp-2 max-w-full text-left font-medium break-words hover:text-brand-blue hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                        aria-label={`View ID card of ${r.full_name ?? r.email}`}>{r.full_name ?? "—"}</button>
                      <p className="truncate text-xs text-muted-foreground" title={r.email ?? undefined}>{r.email}</p>
                    </div>
                  </div>
                </td>
                <td className="col-span-3 flex items-start justify-between gap-4 @4xl:table-cell @4xl:px-2 @4xl:py-3"><span className="text-xs text-muted-foreground @4xl:hidden">Role</span><RoleBadges r={r} /></td>
                <td className="col-span-3 flex items-start justify-between gap-4 @4xl:table-cell @4xl:px-2 @4xl:py-3">
                  <span className="text-xs text-muted-foreground @4xl:hidden">Code / ID</span>
                  <div className="text-right @4xl:text-left"><span className="block font-mono text-[0.8rem] whitespace-nowrap">{r.member_code ?? "—"}</span><span className="block truncate text-xs text-muted-foreground" title={r.student_id}>{r.student_id}</span></div>
                </td>
                <td className="col-span-3 flex items-start justify-between gap-4 @4xl:table-cell @4xl:px-2 @4xl:py-3">
                  <span className="text-xs text-muted-foreground @4xl:hidden">Dept · batch</span>
                  <span className="block min-w-0 truncate whitespace-nowrap" title={`${r.department} · ${r.batch}`}>{r.department} · {r.batch}</span>
                </td>
                <td className="col-span-3 flex items-start justify-between gap-4 @4xl:table-cell @4xl:px-2 @4xl:py-3">
                  <span className="text-xs text-muted-foreground @4xl:hidden">Status</span>
                  <div className="min-w-0 text-right @4xl:text-left">
                  <Badge variant="outline" className={cn("capitalize", STATUS_CLS[r.status])}>{r.status}</Badge>
                  {r.status === "suspended" && r.suspension_reason && <p className="mt-1 max-w-full truncate text-xs text-muted-foreground" title={r.suspension_reason}>{r.suspension_reason}</p>}
                  {r.status === "rejected" && r.rejection_reason && <p className="mt-1 max-w-full truncate text-xs text-muted-foreground" title={r.rejection_reason}>{r.rejection_reason}</p>}
                  </div>
                </td>
                <td className="col-span-3 flex items-start justify-between gap-4 @4xl:table-cell @4xl:px-2 @4xl:py-3"><span className="text-xs text-muted-foreground @4xl:hidden">Graduates</span><span>{formatMonthYear(r.expected_graduation)}</span></td>
                {canEdit && (
                  <td className="col-start-3 row-start-1 self-center @4xl:px-2 @4xl:py-3" data-no-row-open>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label={`Actions for ${r.full_name ?? r.email}`} disabled={pending}><MoreHorizontal aria-hidden /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => openEdit(r)}><Pencil aria-hidden /> Edit details…</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {(r.status === "active" || r.status === "alumni") && (
                          <>
                            <DropdownMenuItem onSelect={() => run(() => regenerateCards([r.id], false))}><IdCard aria-hidden /> Regenerate card</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => run(() => regenerateCards([r.id], true))}><QrCode aria-hidden /> New QR code + email card</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => run(() => emailUpdatedIdCard(r.id))}><Send aria-hidden /> Email updated ID card</DropdownMenuItem>
                            {r.status === "active" && <DropdownMenuItem onSelect={() => run(() => resendWelcomeEmail(r.id))}><MailPlus aria-hidden /> Resend welcome email</DropdownMenuItem>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => setSuspendIds([r.id])}><Ban aria-hidden /> Suspend…</DropdownMenuItem>
                          </>
                        )}
                        {r.status === "suspended" && <DropdownMenuItem onSelect={() => run(() => unsuspendMember(r.id))}><RotateCcw aria-hidden /> Unsuspend</DropdownMenuItem>}
                        {(r.status === "pending" || r.status === "rejected") && <DropdownMenuItem disabled>Review in EC → Approvals</DropdownMenuItem>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <MemberCardDialog row={viewing} onClose={() => setViewing(null)} />
      <Dialog open={!!suspendIds} onOpenChange={(v) => { if (!v) { setSuspendIds(null); setReason(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspend {suspendIds?.length === 1 ? "member" : `${suspendIds?.length} members`}?</DialogTitle>
            <DialogDescription>Their ID card stops verifying until you unsuspend them. They can see the reason on their dashboard.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => suspendMembers(suspendIds ?? [], reason), () => { setSuspendIds(null); setReason(""); setSelected(new Set()); }); }}>
            <label htmlFor="suspend-reason" className="text-sm font-medium">Reason</label>
            <Textarea id="suspend-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} required />
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
              <Button type="submit" variant="destructive" disabled={pending || reason.trim().length < 3}>Suspend</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(v) => { if (!v) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit details</DialogTitle>
            <DialogDescription>
              Correct {editing?.row.full_name ?? editing?.row.email}&rsquo;s fixed details. The change is logged in the audit log
              {editing && (editing.row.status === "active" || editing.row.status === "alumni") ? ", their ID card is redrawn, and the graduation month decides active or alumni." : "."}
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => editMemberDetails(editing.row.id, editing.v), () => setEditing(null)); }}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ed-sid">Student ID</Label>
                  <Input id="ed-sid" value={editing.v.student_id} onChange={(e) => setField("student_id", e.target.value)} required maxLength={20} inputMode="numeric" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ed-batch">Batch</Label>
                  <Input id="ed-batch" value={editing.v.batch} onChange={(e) => setField("batch", e.target.value)} required maxLength={3} inputMode="numeric" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ed-dept">Department</Label>
                  <Input id="ed-dept" list="ed-dept-list" value={editing.v.department} onChange={(e) => setField("department", e.target.value)} required maxLength={60} />
                  <datalist id="ed-dept-list">{DEPARTMENTS.map((d) => <option key={d} value={d} />)}</datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ed-grad">Expected graduation</Label>
                  <Input id="ed-grad" type="month" value={editing.v.expected_graduation} onChange={(e) => setField("expected_graduation", e.target.value)} required={!!editing.row.expected_graduation} aria-describedby={editing.row.expected_graduation ? undefined : "ed-grad-hint"} />
                  {!editing.row.expected_graduation && <p id="ed-grad-hint" className="text-xs text-muted-foreground">Not known yet. Once set, active/alumni follows this date.</p>}
                </div>
              </div>
              <DialogFooter>
                <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
                <Button type="submit" disabled={pending}>Save</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Popup from a row: the member's ID card (same PNG as emailed) + code, status, position, graduation. */
function MemberCardDialog({ row: r, onClose }: { row: DirectoryRow | null; onClose: () => void }) {
  const [img, setImg] = useState<"loading" | "ok" | "error">("loading");
  const hasCard = !!r?.member_code && (r.status === "active" || r.status === "alumni");
  const src = r ? `/admin/members/${r.id}/card.png?v=${encodeURIComponent(r.card_generated_at ?? "")}` : "";
  return (
    <Dialog open={!!r} onOpenChange={(v) => { if (!v) { onClose(); setImg("loading"); } }}>
      <DialogContent className="sm:max-w-2xl" data-testid="member-card-dialog">
        {r && (
          <>
            <DialogHeader>
              <DialogTitle>{r.full_name ?? r.email ?? "Member"}</DialogTitle>
              <DialogDescription>{r.email}</DialogDescription>
            </DialogHeader>
            {hasCard ? (
              <div className="relative aspect-[1012/638] w-full overflow-hidden rounded-xl border border-border/60 bg-muted">
                {img === "loading" && <div className="absolute inset-0 animate-pulse bg-muted" aria-hidden />}
                {img === "error" ? (
                  <p className="grid size-full place-items-center p-6 text-center text-sm text-muted-foreground">The card couldn&apos;t be loaded. Try again in a moment.</p>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- private, generated PNG
                  <img key={src} src={src} alt={`ID card of ${r.full_name ?? "member"}`} width={1012} height={638} data-testid="member-card-img"
                    onLoad={() => setImg("ok")} onError={() => setImg("error")} className="size-full object-contain" />
                )}
              </div>
            ) : (
              <p className="rounded-xl border border-border/60 bg-muted/40 p-6 text-center text-sm text-muted-foreground">
                No ID card: only active and alumni members have one ({r.status}).
              </p>
            )}
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">Code</dt><dd className="font-mono font-medium">{r.member_code ?? "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Status</dt><dd><Badge variant="outline" className={cn("capitalize", STATUS_CLS[r.status])}>{r.status}</Badge></dd></div>
              <div><dt className="text-xs text-muted-foreground">Position</dt><dd className="font-medium">{r.position_name ?? (r.status === "alumni" ? "Alumni" : "Member")}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Graduates</dt><dd className="font-medium">{formatMonthYear(r.expected_graduation)}</dd></div>
            </dl>
            <DialogFooter className="gap-2 sm:justify-between">
              {hasCard ? (
                <Button asChild variant="outline"><a href={`/admin/members/${r.id}/card.png?download`} download><Download aria-hidden /> Download card</a></Button>
              ) : <span />}
              <Button asChild><a href={`/admin/members/${r.id}`}><ExternalLink aria-hidden /> Open full profile</a></Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
