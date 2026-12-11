import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { SettingsForm } from "@/components/admin/settings-form";
import { requireRoute } from "@/lib/auth";
import { quotaToday } from "@/lib/email-queue";
import { formatInstant } from "@/lib/event-format";
import { mailHealth } from "@/lib/mail-health";
import { getSiteSettings } from "@/lib/membership-server";
import { createAdminClient } from "@/lib/supabase/server";

export const metadata = { title: "Settings" };

export default async function Page() {
  const { user } = await requireRoute("/admin/settings"); // super admin or settings.manage
  // Server-only email data, read with the secret key after the permission check above.
  // None of it may break the page: these are exactly the things you come here to diagnose.
  const [settings, quota, health, { data: failures }] = await Promise.all([
    getSiteSettings(),
    quotaToday().catch(() => null),
    mailHealth(),
    Promise.resolve(createAdminClient().from("email_queue").select("id, to_address, subject, last_error, created_at").eq("status", "failed").order("created_at", { ascending: false }).limit(10))
      .then((r) => r, () => ({ data: null })),
  ]);
  const problems = health.missingEnv.length > 0 || health.queueError || health.lastError;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
      <header className="glass rounded-2xl p-6">
        <h1 className="text-3xl font-bold">Settings</h1>
        <p className="mt-1 text-muted-foreground">Membership fee, bKash details, sessions and email. Super admins and positions with settings.manage.</p>
      </header>
      <SettingsForm settings={settings} email={user.email ?? ""} />
      <section className="glass rounded-2xl p-6" aria-labelledby="mail-heading">
        <h2 id="mail-heading" className="text-lg font-semibold">Email delivery</h2>
        <div className="mt-4 space-y-3" data-testid="mail-health">
          {health.missingEnv.length > 0 && (
            <Problem title="SMTP isn't configured">
              <code>{health.missingEnv.join(", ")}</code> {health.missingEnv.length === 1 ? "is" : "are"} empty in the server environment
              (<code>.env.local</code> locally; see NOTES-OVERNIGHT.md for the Gmail OAuth2 setup, Vercel → Settings → Environment Variables in production). Nothing can be sent until {health.missingEnv.length === 1 ? "it's" : "they're"} set; restart the server afterwards.
            </Problem>
          )}
          {health.queueError && (
            <Problem title="The email queue can't be read">
              <span className="break-words font-mono text-xs">{health.queueError}</span>
            </Problem>
          )}
          {health.lastError && (
            <Problem title="Last SMTP error">
              <p className="break-words font-mono text-xs" data-testid="last-smtp-error">{health.lastError.message}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                “{health.lastError.subject}” → {health.lastError.to} · queued {formatInstant(health.lastError.queuedAt)} · {health.lastError.attempts} {health.lastError.attempts === 1 ? "try" : "tries"} ·{" "}
                {health.lastError.status === "failed" ? "gave up" : health.lastError.nextTry ? `retrying ${formatInstant(health.lastError.nextTry)}` : health.lastError.status}
              </p>
            </Problem>
          )}
          {!problems && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-brand-green-ink" aria-hidden /> SMTP is configured ({health.method}) and no queued email has failed.
            </p>
          )}
        </div>
        {quota && (
          <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
            {[["Sent today", quota.sent], ["Waiting", quota.queued], ["Left today", `${quota.remaining} / ${quota.limit}`]].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-border/60 p-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-heading text-2xl font-bold">{v}</dd></div>
            ))}
          </dl>
        )}
        {(failures ?? []).length > 0 && (
          <>
            <h3 className="mt-6 text-sm font-semibold">Recent failures (gave up after 3 tries)</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {(failures ?? []).map((f) => (
                <li key={f.id} className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <p className="font-medium">{f.subject} → {f.to_address}</p>
                  <p className="break-words text-xs text-muted-foreground">{formatInstant(f.created_at)} · {f.last_error}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}

function Problem({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold text-destructive"><AlertTriangle className="size-4" aria-hidden /> {title}</p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}
