"use client";

import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { sendBulkEmail } from "@/app/(dashboard)/dashboard/email/actions";
import { AudiencePicker, type Segment } from "@/components/ec/audience-picker";
import { MarkdownField } from "@/components/ec/markdown-field";
import { Button } from "@/components/ui/button";
import type { Audience } from "@/lib/bulk-email-types";

export function EmailComposer({ canAll, segments }: { canAll: boolean; segments: Segment[] }) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>(canAll ? { scope: "all", includeAlumni: false } : { scope: "segment", department: "", batch: "", includeAlumni: false });
  const [armed, setArmed] = useState(false);
  const [pending, start] = useTransition();

  return (
    <form className="glass space-y-5 rounded-2xl p-4 sm:p-6" onSubmit={(e) => {
      e.preventDefault();
      if (!armed) { setArmed(true); return; }
      start(async () => {
        const r = await sendBulkEmail({ subject, body, audience });
        setArmed(false);
        if (r.ok) { toast.success(r.message); setSubject(""); setBody(""); } else toast.error(r.message);
      });
    }}>
      <AudiencePicker canAll={canAll} segments={segments} value={audience} onChange={(a) => { setAudience(a); setArmed(false); }} />
      <div className="space-y-1.5">
        <label htmlFor="mail-subject" className="text-sm font-medium">Subject</label>
        <input id="mail-subject" value={subject} maxLength={150} onChange={(e) => { setSubject(e.target.value); setArmed(false); }} required
          className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
      </div>
      <MarkdownField label="Message" value={body} onChange={(v) => { setBody(v); setArmed(false); }} previewTitle={subject || "Subject"} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={armed ? "destructive" : "default"} disabled={pending || subject.trim().length < 3 || body.trim().length < 10}>
          <Send aria-hidden /> {armed ? "Confirm: queue it now" : "Queue email"}
        </Button>
        {armed && <Button type="button" variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>}
        <p className="text-xs text-muted-foreground">Sent from the club address with an unsubscribe note. Can&apos;t be recalled once sent.</p>
      </div>
    </form>
  );
}
