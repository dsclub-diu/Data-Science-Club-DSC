"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Lock, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  createPosition, movePosition, setPositionActive, setPositionPermission, updatePosition, type PositionInput,
} from "@/app/(admin)/admin/positions/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";

export type PositionRow = {
  id: string; name: string; tier: number; sort_order: number; equal_to_position_id: string | null; max_holders: number | null; active: boolean;
};

const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-60";

export function PositionsManager({ positions, grants, permissions, isSuperAdmin }: {
  positions: PositionRow[]; grants: Record<string, string[]>; permissions: { key: string; description: string }[]; isSuperAdmin: boolean;
}) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<PositionRow | "new" | null>(null);
  const run = (fn: () => Promise<ActionResult>, after?: () => void) => start(async () => {
    const r = await fn();
    if (r.ok) { toast.success(r.message ?? "Saved"); after?.(); } else toast.error(r.message);
  });
  const locked = (p: { tier: number }) => p.tier <= 2 && !isSuperAdmin;
  const nameOf = (id: string | null) => positions.find((p) => p.id === id)?.name;
  const tiers = [...new Set(positions.map((p) => p.tier))].sort((a, b) => a - b);

  return (
    <>
      <section className="glass rounded-2xl p-4 sm:p-6" aria-labelledby="pos-heading">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="pos-heading" className="text-lg font-semibold">All positions</h2>
          <Button onClick={() => setEditing("new")}><Plus aria-hidden /> Add position</Button>
        </div>
        <div className="space-y-6">
          {tiers.map((t) => {
            const rows = positions.filter((p) => p.tier === t);
            return (
              <div key={t}>
                <h3 className="mb-2 font-heading text-xs font-semibold tracking-widest text-muted-foreground uppercase">Tier {t}</h3>
                <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
                  {rows.map((p, i) => (
                    <li key={p.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2.5", !p.active && "opacity-60")}>
                      <div className="flex flex-col">
                        <Button size="icon" variant="ghost" className="size-6" aria-label={`Move ${p.name} up`} disabled={pending || locked(p) || i === 0} onClick={() => run(() => movePosition(p.id, "up"))}><ArrowUp aria-hidden /></Button>
                        <Button size="icon" variant="ghost" className="size-6" aria-label={`Move ${p.name} down`} disabled={pending || locked(p) || i === rows.length - 1} onClick={() => run(() => movePosition(p.id, "down"))}><ArrowDown aria-hidden /></Button>
                      </div>
                      <div className="min-w-40 flex-1">
                        <p className="font-medium">{p.name} {locked(p) && <Lock className="inline size-3.5 text-muted-foreground" aria-label="Super admin only" />}</p>
                        <p className="text-xs text-muted-foreground">
                          {p.max_holders ? `Max ${p.max_holders} holder${p.max_holders === 1 ? "" : "s"}` : "Unlimited holders"}
                          {p.equal_to_position_id && <> · equal to {nameOf(p.equal_to_position_id)}</>}
                        </p>
                      </div>
                      {!p.active && <Badge variant="outline">Retired</Badge>}
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        Active
                        <Switch checked={p.active} disabled={pending || locked(p)} onCheckedChange={(v) => run(() => setPositionActive(p.id, v))} aria-label={`${p.name} active`} />
                      </label>
                      <Button size="sm" variant="outline" disabled={locked(p)} onClick={() => setEditing(p)}><Pencil aria-hidden /> Edit</Button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section className="glass @container rounded-2xl p-4 sm:p-6" aria-labelledby="grid-heading">
        <h2 id="grid-heading" className="text-lg font-semibold">Permissions</h2>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">
          {isSuperAdmin ? "Tick a box to grant a permission to everyone currently holding that position." : "Read only. Only super admins can change permissions."}
        </p>
        <div className="overflow-hidden rounded-xl border border-border/60">
          {/* Grid from 48rem of space; below that each position is a card with a list of ticks. */}
          <table className="block w-full text-xs @3xl:table @3xl:table-fixed">
            <thead className="hidden @3xl:table-header-group">
              <tr className="border-b border-border/60">
                <th className="px-3 py-2 text-left align-bottom font-medium">Position</th>
                {permissions.map((perm) => (
                  <th key={perm.key} className="h-44 w-[3.7%] p-0 pb-2 align-bottom font-medium" title={perm.description}>
                    {/* Upright text, so the last labels don't stick out of the table. */}
                    <span className="mx-auto block rotate-180 whitespace-nowrap [writing-mode:vertical-rl]">{perm.key}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block @3xl:table-row-group">
              {positions.filter((p) => p.active).map((p) => (
                <tr key={p.id} className="grid grid-cols-1 gap-x-4 border-b border-border/40 p-3 last:border-0 hover:bg-accent/40 @sm:grid-cols-2 @3xl:table-row">
                  <th scope="row" className="col-span-full pb-1 text-left text-sm font-medium break-words @3xl:px-3 @3xl:py-1.5 @3xl:text-xs @3xl:font-normal">{p.name}</th>
                  {permissions.map((perm) => {
                    const on = grants[p.id]?.includes(perm.key) ?? false;
                    return (
                      <td key={perm.key} className="flex items-center gap-2 py-1.5 @3xl:table-cell @3xl:px-0 @3xl:text-center">
                        <Checkbox checked={on} disabled={!isSuperAdmin || pending} aria-label={`${p.name}: ${perm.key}`}
                          onCheckedChange={(v) => run(() => setPositionPermission(p.id, perm.key, !!v))} />
                        <span className="min-w-0 break-words text-muted-foreground @3xl:hidden" title={perm.description}>{perm.key}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <PositionDialog
        key={editing === "new" ? "new" : editing?.id ?? "none"}
        open={editing !== null}
        position={editing === "new" ? null : editing}
        positions={positions}
        isSuperAdmin={isSuperAdmin}
        pending={pending}
        onClose={() => setEditing(null)}
        onSave={(id, input) => run(() => (id ? updatePosition(id, input) : createPosition(input)), () => setEditing(null))}
      />
    </>
  );
}

function PositionDialog({ open, position, positions, isSuperAdmin, pending, onClose, onSave }: {
  open: boolean; position: PositionRow | null; positions: PositionRow[]; isSuperAdmin: boolean; pending: boolean;
  onClose: () => void; onSave: (id: string | null, input: PositionInput) => void;
}) {
  const [name, setName] = useState(position?.name ?? "");
  const [tier, setTier] = useState(String(position?.tier ?? 6));
  const [equal, setEqual] = useState(position?.equal_to_position_id ?? "");
  const [max, setMax] = useState(position?.max_holders ? String(position.max_holders) : "");
  const president = position?.name === "President";
  const minTier = isSuperAdmin ? 1 : 3;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{position ? `Edit ${position.name}` : "Add a position"}</DialogTitle>
          <DialogDescription>Renaming keeps existing terms. Retire a position instead of deleting it.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          onSave(position?.id ?? null, { name, tier: Number(tier), equal_to_position_id: equal || null, max_holders: president ? 1 : max ? Number(max) : null });
        }}>
          <div className="space-y-1.5">
            <label htmlFor="pos-name" className="text-sm font-medium">Name</label>
            <input id="pos-name" className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="pos-tier" className="text-sm font-medium">Tier</label>
              <select id="pos-tier" className={field} value={tier} onChange={(e) => setTier(e.target.value)}>
                {Array.from({ length: 9 }, (_, i) => i + 1).filter((t) => t >= minTier || String(t) === tier).map((t) => (
                  <option key={t} value={t} disabled={t < minTier}>Tier {t}{t <= 2 ? " (super admin)" : ""}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pos-max" className="text-sm font-medium">Max holders</label>
              <input id="pos-max" type="number" min={1} max={500} className={field} value={president ? "1" : max} disabled={president}
                placeholder="Unlimited" onChange={(e) => setMax(e.target.value)} />
              {president && <p className="text-xs text-muted-foreground">Locked: there is only ever one President.</p>}
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pos-equal" className="text-sm font-medium">Equal to</label>
            <select id="pos-equal" className={field} value={equal} onChange={(e) => setEqual(e.target.value)}>
              <option value="">— none —</option>
              {positions.filter((p) => p.id !== position?.id && p.active).map((p) => <option key={p.id} value={p.id}>{p.name} (tier {p.tier})</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Shown beside that position on the committee tree.</p>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={pending || name.trim().length < 2}>{position ? "Save" : "Add position"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
