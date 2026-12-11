"use client";

import { useState, useTransition } from "react";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { setSuperAdmin } from "@/app/(admin)/admin/super-admins/actions";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type SuperAdmin = { id: string; full_name: string | null; email: string | null; avatar_url: string | null; position_name: string | null; is_self: boolean };
export type Candidate = { id: string; full_name: string | null; email: string | null; avatar_url: string | null; member_code: string | null; position_name: string | null };

type Pending = { id: string; name: string; grant: boolean; self: boolean };

function Person({ name, email, avatar, extra }: { name: string | null; email: string | null; avatar: string | null; extra?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <PersonAvatar name={name} src={avatar} className="size-9" />
      <div className="min-w-0">
        <p className="truncate font-medium">{name ?? "—"} {extra}</p>
        <p className="truncate text-xs text-muted-foreground">{email}</p>
      </div>
    </div>
  );
}

export function SuperAdminManager({ admins, candidates, query, searchForm }: {
  admins: SuperAdmin[]; candidates: Candidate[]; query: string; searchForm: React.ReactNode;
}) {
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [pending, start] = useTransition();
  const last = admins.length <= 1;

  const run = () => {
    if (!confirm) return;
    const c = confirm;
    start(async () => {
      const r = await setSuperAdmin(c.id, c.grant);
      if (r.ok) { toast.success(r.message); setConfirm(null); } else toast.error(r.message);
    });
  };

  return (
    <>
      <section aria-labelledby="sa-current" className="glass rounded-2xl p-6">
        <h2 id="sa-current" className="text-lg font-semibold">Current super admins ({admins.length})</h2>
        <ul className="mt-4 divide-y divide-border/50">
          {admins.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <Person name={a.full_name} email={a.email} avatar={a.avatar_url}
                extra={<>{a.is_self && <span className="text-muted-foreground">(you)</span>}{a.position_name && <span className="ml-1 text-xs font-normal text-brand-blue">{a.position_name}</span>}</>} />
              <Button size="sm" variant="outline" disabled={pending || last} title={last ? "There must always be at least one super admin" : undefined}
                onClick={() => setConfirm({ id: a.id, name: a.full_name ?? a.email ?? "this person", grant: false, self: a.is_self })}>
                <ShieldOff aria-hidden /> Revoke
              </Button>
            </li>
          ))}
        </ul>
        {last && <p className="mt-2 text-xs text-muted-foreground">You&apos;re the only super admin, so you can&apos;t revoke yourself. Make someone else super admin first.</p>}
      </section>

      <section aria-labelledby="sa-add" className="glass space-y-4 rounded-2xl p-6">
        <div>
          <h2 id="sa-add" className="text-lg font-semibold">Make someone super admin</h2>
          <p className="mt-1 text-sm text-muted-foreground">Search active members (meant for EC members; committee members are listed first).</p>
        </div>
        {searchForm}
        {query.length >= 2 && (
          candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active members match “{query}” (current super admins are not listed).</p>
          ) : (
            <ul className="divide-y divide-border/50">
              {candidates.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Person name={c.full_name} email={c.email} avatar={c.avatar_url}
                    extra={c.position_name ? <Badge variant="outline" className="ml-1 border-brand-blue/40 text-brand-blue">{c.position_name}</Badge> : null} />
                  <Button size="sm" disabled={pending} onClick={() => setConfirm({ id: c.id, name: c.full_name ?? c.email ?? "this member", grant: true, self: false })}>
                    <ShieldCheck aria-hidden /> Make super admin
                  </Button>
                </li>
              ))}
            </ul>
          )
        )}
      </section>

      <Dialog open={!!confirm} onOpenChange={(v) => { if (!v) setConfirm(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirm?.grant ? `Make ${confirm?.name} super admin?` : confirm?.self ? "Revoke your own super admin?" : `Revoke super admin from ${confirm?.name}?`}</DialogTitle>
            <DialogDescription>
              {confirm?.grant
                ? "They will pass every permission check: settings, positions, super admins and all member data. This is logged in the audit log."
                : confirm?.self
                  ? "You'll lose access to Settings and this page straight away. This is logged in the audit log."
                  : "They keep any permissions from their committee position. This is logged in the audit log."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button variant={confirm?.grant ? "default" : "destructive"} disabled={pending} onClick={run}>
              {confirm?.grant ? "Yes, make super admin" : "Yes, revoke"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
