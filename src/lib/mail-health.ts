import "server-only";
import { createAdminClient } from "@/lib/supabase/server";

import { OAUTH_ENV, mailAuthMethod, oauthVarsSet } from "@/lib/mailer";

/**
 * Mail settings that are missing, by name only (never values). SMTP_HOST and
 * SMTP_PORT default to smtp.gmail.com:465. Login needs either all three
 * GMAIL_* OAuth values or SMTP_PASS.
 */
export function missingMailEnv(): string[] {
  const missing: string[] = (["SMTP_USER", "MAIL_FROM"] as const).filter((k) => !process.env[k]?.trim());
  if (!mailAuthMethod()) {
    const partial = oauthVarsSet();
    // Halfway through the OAuth setup: name what's left. Otherwise offer both ways.
    if (partial.length) missing.push(...OAUTH_ENV.filter((k) => !partial.includes(k)));
    else missing.push(`${OAUTH_ENV.join(" + ")} (or SMTP_PASS)`);
  }
  return missing;
}

/** Human description of the login method in use. */
export function mailAuthLabel(): string {
  const m = mailAuthMethod();
  return m === "oauth2" ? "Gmail OAuth2" : m === "password" ? "SMTP password" : "not configured";
}

type SmtpLikeError = { code?: string; responseCode?: number; response?: string; command?: string; message?: string; originalCode?: string; timeoutType?: string };

/**
 * One line with the exact SMTP/OAuth failure (code, server reply) plus a hint
 * for the usual Gmail / Google Workspace causes. Never contains secrets.
 */
export function describeSmtpError(e: unknown): string {
  const err = (e ?? {}) as SmtpLikeError;
  const message = e instanceof Error ? e.message : String(e);
  const parts = [err.code, err.responseCode, err.response && err.response !== message ? err.response : null, message]
    .filter((x) => x !== undefined && x !== null && x !== "");
  const exact = [...new Set(parts.map(String))].join(" · ");
  const hint = smtpHint(err, message);
  return hint ? `${exact} → ${hint}` : exact;
}

/**
 * Did the send fail in a way that leaves open whether the message was accepted?
 * No: the server answered with an error, or we never got past connecting,
 * signing in or addressing. Anything else (a timeout or dropped connection, which
 * nodemailer reports the same way before and after the message was handed over)
 * counts as unknown.
 */
export function smtpOutcomeUnknown(e: unknown): boolean {
  const err = (e ?? {}) as SmtpLikeError;
  if ((err.responseCode ?? 0) >= 400) return false;
  if (["CONNECT_TIMEOUT", "GREETING_TIMEOUT", "UPGRADE_TIMEOUT"].includes(err.timeoutType ?? "")) return false;
  if (["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH"].includes(err.originalCode ?? "")) return false;
  return !["EAUTH", "ENOAUTH", "EOAUTH2", "EENVELOPE", "EDNS", "ETLS"].includes(err.code ?? "");
}

function smtpHint(err: SmtpLikeError, message: string): string | null {
  const text = `${err.response ?? ""} ${message}`;
  const oauth = mailAuthMethod() === "oauth2";
  // Google's token endpoint (nodemailer reports these as EOAUTH2 "<error>: <description>").
  if (/invalid_grant/i.test(text))
    return "Google refused the refresh token: it expired or was revoked (password change, access removed at myaccount.google.com/permissions, or 6 months unused). Run `npm run gmail:token` again and update GMAIL_REFRESH_TOKEN.";
  if (/unauthorized_client/i.test(text))
    return "This refresh token was issued to a different OAuth client: GMAIL_CLIENT_ID/GMAIL_CLIENT_SECRET must be the client you used with `npm run gmail:token`.";
  if (/invalid_client/i.test(text))
    return "Google doesn't recognise the OAuth client: check GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET (no spaces or quotes), and that the client wasn't deleted.";
  if (/admin_policy_enforced|access_denied|org_internal|disabled_client|restricted_client/i.test(text))
    return "The Google Workspace admin is blocking this app: in admin.google.com → Security → API controls → App access control, trust the OAuth client ID (or allow Gmail), and check the consent screen is Internal.";
  if (/Can't create new access token|No access token|Invalid authentication response/i.test(text))
    return "Couldn't get an access token from Google: check the three GMAIL_* values and that the server can reach oauth2.googleapis.com.";
  if (/Missing credentials/i.test(text))
    return "No login configured: set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN (or SMTP_PASS), plus SMTP_USER.";
  // SMTP server replies.
  if (/5\.7\.9|Application-specific password required/i.test(text))
    return oauth ? "Gmail rejected the OAuth login." : "Google wants an app password (or switch to OAuth2: GMAIL_* values, see NOTES-OVERNIGHT.md).";
  if (/5\.7\.8|Username and Password not accepted|BadCredentials/i.test(text))
    return oauth
      ? "Gmail rejected the OAuth login: SMTP_USER must be the account that approved `npm run gmail:token` (dsclub@diu.edu.bd), and the token needs the https://mail.google.com/ scope."
      : "Google rejected the password: check SMTP_USER is the full address and SMTP_PASS a current app password. If the Workspace blocks app passwords, use OAuth2 (GMAIL_* values).";
  if (/5\.7\.0|Authentication Required/i.test(text)) return "The server requires authentication: configure OAuth2 (GMAIL_*) or SMTP_PASS, plus SMTP_USER.";
  if (/5\.4\.5|Daily user sending limit/i.test(text)) return "Gmail's daily sending limit was reached; mail resumes tomorrow.";
  if (/5\.7\.1|not allowed to send|Sender address rejected/i.test(text)) return "MAIL_FROM must be the SMTP_USER address (or an alias verified in that Gmail account).";
  if (err.code === "ETIMEDOUT" || err.code === "ECONNREFUSED" || err.code === "ESOCKET" || err.code === "ECONNECTION")
    return "Couldn't reach the SMTP server: check SMTP_HOST/SMTP_PORT (smtp.gmail.com, 465) and that the network allows outgoing SMTP.";
  if (/wrong version number|ssl3_get_record/i.test(text)) return "TLS mismatch: port 465 uses SSL from the start, port 587 uses STARTTLS. Check SMTP_PORT.";
  return null;
}

export type MailHealth = {
  /** Required SMTP settings that are empty (names only). */
  missingEnv: string[];
  /** "Gmail OAuth2", "SMTP password" or "not configured". */
  method: string;
  /** The queue couldn't be read (e.g. the secret key has no table access). */
  queueError: string | null;
  /** Most recent send error recorded on a queued email. */
  lastError: { message: string; queuedAt: string; nextTry: string | null; subject: string; to: string; status: string; attempts: number } | null;
  /** Mail that gave up after 3 tries. */
  failedCount: number;
};

/** Read with the secret key; callers must be super admins. Never throws. */
export async function mailHealth(): Promise<MailHealth> {
  const missingEnv = missingMailEnv();
  try {
    const admin = createAdminClient();
    const [last, failed] = await Promise.all([
      admin.from("email_queue")
        .select("subject, to_address, last_error, status, attempts, send_after, created_at")
        .not("last_error", "is", null)
        // finish_email() pushes send_after forward on every failure, so this is the latest error.
        .order("send_after", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin.from("email_queue").select("id", { count: "exact", head: true }).eq("status", "failed"),
    ]);
    const error = last.error ?? failed.error;
    if (error) return { missingEnv, method: mailAuthLabel(), queueError: explainDbAccess(error), lastError: null, failedCount: 0 };
    const r = last.data;
    return {
      missingEnv,
      method: mailAuthLabel(),
      queueError: null,
      failedCount: failed.count ?? 0,
      lastError: r
        ? {
            message: r.last_error as string, queuedAt: r.created_at as string,
            nextTry: r.status === "pending" ? (r.send_after as string) : null,
            subject: r.subject as string, to: r.to_address as string, status: r.status as string, attempts: r.attempts as number,
          }
        : null,
    };
  } catch (e) {
    return { missingEnv, method: mailAuthLabel(), queueError: e instanceof Error ? e.message : String(e), lastError: null, failedCount: 0 };
  }
}

/** Database errors from secret-key calls, with the fix for missing grants. */
export function explainDbAccess(error: { code?: string; message: string }): string {
  if (error.code === "42501")
    return `${error.message} → the secret key (service_role) has no access to this table. Apply migration 20261211000019_service_role_grants.sql.`;
  return error.message;
}
