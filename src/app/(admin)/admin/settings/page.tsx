import { SettingsForm } from "@/components/admin/settings-form";
import { requireRoute } from "@/lib/auth";
import { quotaToday } from "@/lib/email-queue";
import { formatInstant } from "@/lib/event-format";
import { getSiteSettings } from "@/lib/membership-server";
import { createAdminClient } from "@/lib/supabase/server";

export const metadata = { title: "Settings" };

export default async function Page() {
  const { user } = await requireRoute("/admin/settings"); // super admin only
  const [settings, quota, { data: failures }] = await Promise.all([
    getSiteSettings(),
    quotaToday(),
    // Server-only table: read with the secret key after the super-admin check above.
    createAdminClient().from("email_queue").select("id, to_address, subject, last_error, created_at").eq("status", "failed").order("created_at", { ascending: false }).limit(10),
  ]);

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
      <header className="glass rounded-2xl p-6">
        <h1 className="text-3xl font-bold">Settings</h1>
        <p className="mt-1 text-muted-foreground">Membership fee, bKash details, sessions and email. Super admins only.</p>
      </header>
      <SettingsForm settings={settings} email={user.email ?? ""} />
      <section className="glass rounded-2xl p-6" aria-labelledby="mail-heading">
        <h2 id="mail-heading" className="text-lg font-semibold">Email queue today</h2>
        <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
          {[["Sent today", quota.sent], ["Waiting", quota.queued], ["Left today", `${quota.remaining} / ${quota.limit}`]].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-border/60 p-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-heading text-2xl font-bold">{v}</dd></div>
          ))}
        </dl>
        {(failures ?? []).length > 0 && (
          <>
            <h3 className="mt-6 text-sm font-semibold">Recent failures (gave up after 3 tries)</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {(failures ?? []).map((f) => (
                <li key={f.id} className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <p className="font-medium">{f.subject} → {f.to_address}</p>
                  <p className="text-xs text-muted-foreground">{formatInstant(f.created_at)} · {f.last_error}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}
