"use client";

import { useState, useTransition } from "react";
import { KeyRound, X } from "lucide-react";
import { toast } from "sonner";
import { setPersonPermission } from "@/app/(admin)/admin/positions/actions";
import type { Candidate } from "@/components/admin/super-admin-manager";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type PersonGrant = {
  profile_id: string; full_name: string | null; email: string | null; member_code: string | null; position_name: string | null;
  permission_key: string; granted_at: string; granted_by_name: string | null; active: boolean;
};
const field = "rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

/** Super admins: give one person a permission on top of their position (e.g. members.approve to one EC member). */
export function PersonPermissions({ grants, candidates, permissions, query, searchForm }: {
  grants: PersonGrant[]; candidates: Candidate[]; permissions: { key: string; description: string }[]; query: string; searchForm: React.ReactNode;
}) {
  const [pending, start] = useTransition();
  const run = (id: string, key: string, grant: boolean) => start(async () => {
    const r = await setPersonPermission(id, key, grant);
    if (r.ok) toast.success(r.message); else toast.error(r.message);
  });

  return (
    <section aria-labelledby="pp-h" className="glass space-y-5 rounded-2xl p-6" data-testid="person-permissions">
      <div>
        <h2 id="pp-h" className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="size-5 text-brand-blue" aria-hidden /> Individual permissions</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Give one person a permission on top of their position, e.g. <code>members.approve</code> to an EC member. It counts while they are an active member. Every change is in the audit log.
        </p>
      </div>

      {grants.length === 0 ? (
        <p className="text-sm text-muted-foreground">No individual grants.</p>
      ) : (
        <ul className="divide-y divide-border/50">
          {grants.map((g) => (
            <li key={`${g.profile_id}:${g.permission_key}`} className="flex flex-wrap items-center gap-3 py-3">
              <PersonAvatar name={g.full_name} src={null} className="size-9" />
              <div className="min-w-48 flex-1">
                <p className="font-medium">{g.full_name ?? g.email} {g.position_name && <span className="text-xs font-normal text-brand-blue">{g.position_name}</span>}</p>
                <p className="text-xs text-muted-foreground">
                  {g.email}{g.granted_by_name && ` · granted by ${g.granted_by_name}`}{!g.active && " · not an active member: inactive"}
                </p>
              </div>
              <Badge variant="outline" className="font-mono">{g.permission_key}</Badge>
              <Button size="sm" variant="ghost" disabled={pending} aria-label={`Revoke ${g.permission_key} from ${g.full_name ?? g.email}`}
                onClick={() => run(g.profile_id, g.permission_key, false)}><X aria-hidden /> Revoke</Button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-3 border-t border-border/60 pt-4">
        <h3 className="font-medium">Grant a permission</h3>
        {searchForm}
        {query.length >= 2 && (candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active members match “{query}” (super admins already have every permission).</p>
        ) : (
          <ul className="divide-y divide-border/50">
            {candidates.map((c) => <CandidateRow key={c.id} c={c} permissions={permissions} pending={pending} onGrant={(key) => run(c.id, key, true)} />)}
          </ul>
        ))}
      </div>
    </section>
  );
}

function CandidateRow({ c, permissions, pending, onGrant }: { c: Candidate; permissions: { key: string; description: string }[]; pending: boolean; onGrant: (key: string) => void }) {
  const [key, setKey] = useState("members.approve");
  return (
    <li className="flex flex-wrap items-center gap-3 py-3" data-testid="pp-candidate">
      <PersonAvatar name={c.full_name} src={c.avatar_url} className="size-9" />
      <div className="min-w-40 flex-1">
        <p className="font-medium">{c.full_name ?? c.email} {c.position_name && <span className="text-xs font-normal text-brand-blue">{c.position_name}</span>}</p>
        <p className="text-xs text-muted-foreground">{c.email}</p>
      </div>
      <label className="sr-only" htmlFor={`pp-${c.id}`}>Permission for {c.full_name ?? c.email}</label>
      <select id={`pp-${c.id}`} className={field} value={key} onChange={(e) => setKey(e.target.value)}>
        {permissions.map((p) => <option key={p.key} value={p.key}>{p.key}</option>)}
      </select>
      <Button size="sm" disabled={pending} onClick={() => onGrant(key)}><KeyRound aria-hidden /> Grant</Button>
    </li>
  );
}
