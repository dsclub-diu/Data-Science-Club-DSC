"use client";

import { useEffect, useId, useState } from "react";
import { Users } from "lucide-react";
import { previewRecipients, type Preview } from "@/app/(dashboard)/dashboard/email/actions";
import type { Audience } from "@/lib/bulk-email-types";

export type Segment = { department: string; batch: string; n: number };
const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

/** All members (messages.send_all) or a department/batch segment, with a live recipient count and today's quota. */
export function AudiencePicker({ canAll, segments, value, onChange }: {
  canAll: boolean; segments: Segment[]; value: Audience; onChange: (a: Audience) => void;
}) {
  const uid = useId();
  const [preview, setPreview] = useState<Preview | null>(null);
  const departments = [...new Set(segments.map((s) => s.department).filter(Boolean))].sort();
  const dept = value.scope === "segment" ? value.department ?? "" : "";
  const batches = [...new Set(segments.filter((s) => !dept || s.department === dept).map((s) => s.batch).filter(Boolean))]
    .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const key = JSON.stringify(value);

  useEffect(() => {
    let live = true;
    setPreview(null);
    const t = setTimeout(async () => {
      const r = await previewRecipients(JSON.parse(key) as Audience);
      if (live) setPreview(r);
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [key]);

  return (
    <fieldset className="space-y-3 rounded-xl border border-border/60 p-4">
      <legend className="px-1 text-sm font-medium">Recipients</legend>
      <div className="flex flex-wrap gap-4 text-sm">
        {canAll && (
          <label className="flex items-center gap-2">
            <input type="radio" name={`${uid}-scope`} checked={value.scope === "all"} onChange={() => onChange({ scope: "all", includeAlumni: value.includeAlumni })} className="accent-brand-green" />
            All active members
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="radio" name={`${uid}-scope`} checked={value.scope === "segment"} onChange={() => onChange({ scope: "segment", department: "", batch: "", includeAlumni: value.includeAlumni })} className="accent-brand-green" />
          A department or batch
        </label>
      </div>
      {value.scope === "segment" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor={`${uid}-dept`} className="text-xs font-medium">Department</label>
            <select id={`${uid}-dept`} className={field} value={dept} onChange={(e) => onChange({ ...value, department: e.target.value, batch: "" })}>
              <option value="">Any department</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${uid}-batch`} className="text-xs font-medium">Batch</label>
            <select id={`${uid}-batch`} className={field} value={value.batch ?? ""} onChange={(e) => onChange({ ...value, batch: e.target.value })}>
              <option value="">Any batch</option>
              {batches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={value.includeAlumni ?? false} onChange={(e) => onChange({ ...value, includeAlumni: e.target.checked })} className="accent-brand-green" />
        Include alumni
      </label>
      <p className="flex items-start gap-2 text-sm" aria-live="polite" data-testid="recipient-preview">
        <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        {!preview ? <span className="text-muted-foreground">Counting…</span>
          : !preview.ok ? <span className="text-destructive">{preview.message}</span>
          : <span>
              <strong>{preview.count}</strong> recipient{preview.count === 1 ? "" : "s"} (members who turned off club emails are skipped).{" "}
              <span className="text-muted-foreground">{preview.remaining} of {preview.limit} sends left today{preview.queued ? `, ${preview.queued} already waiting` : ""}.</span>
              {preview.count > preview.remaining && <span className="block text-amber-600 dark:text-amber-400">Over today&apos;s limit: the rest go out automatically over the next {Math.ceil((preview.count + preview.queued - preview.remaining) / preview.limit)} day(s).</span>}
            </span>}
      </p>
    </fieldset>
  );
}
