import "server-only";
import { EMAIL_LOGO_CID, EMAIL_LOGO_PNG } from "@/lib/email-logo";
import nodemailer, { type Transporter } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";

let transporter: Transporter | null = null;
let onceTransporter: Transporter | null = null;

const OAUTH_VARS = ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"] as const;
const has = (k: string) => !!process.env[k]?.trim();

/**
 * How we log in to SMTP:
 * - "oauth2": Gmail OAuth2 (GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET + GMAIL_REFRESH_TOKEN),
 *   used when all three are set. Needed when the Workspace blocks app passwords.
 * - "password": SMTP_PASS (app password), the fallback when the OAuth values are empty.
 * - null: neither is configured.
 */
export function mailAuthMethod(): "oauth2" | "password" | null {
  if (OAUTH_VARS.every(has)) return "oauth2";
  if (has("SMTP_PASS")) return "password";
  return null;
}

/** Which of the OAuth values are set (names only), for setup hints. */
export function oauthVarsSet(): string[] {
  return OAUTH_VARS.filter(has);
}
export const OAUTH_ENV = OAUTH_VARS;

/** SMTP options from the environment: smtp.gmail.com:465 (SSL) unless SMTP_HOST/SMTP_PORT say otherwise. */
function smtpOptions(): SMTPTransport.Options {
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim();
  const auth: SMTPTransport.Options["auth"] =
    mailAuthMethod() === "oauth2"
      ? {
          type: "OAuth2",
          user,
          clientId: process.env.GMAIL_CLIENT_ID!.trim(),
          clientSecret: process.env.GMAIL_CLIENT_SECRET!.trim(),
          refreshToken: process.env.GMAIL_REFRESH_TOKEN!.trim(),
          // Google's token endpoint. Overridable only for the local test stand-in.
          ...(testTokenUrl() ? { accessUrl: testTokenUrl()! } : {}),
        }
      : { user, pass: process.env.SMTP_PASS };
  return {
    host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
    port,
    secure: port === 465, // 465 = SSL from the start; anything else (587) = STARTTLS
    auth,
  };
}

/** GMAIL_TOKEN_URL lets the e2e tests use a fake token endpoint. Only loopback URLs are accepted. */
function testTokenUrl(): string | null {
  const v = process.env.GMAIL_TOKEN_URL?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost") ? v : null;
  } catch {
    return null;
  }
}

function getTransporter() {
  if (transporter) return transporter;
  // Pooled; with OAuth2, nodemailer fetches and refreshes the access token itself.
  transporter = nodemailer.createTransport({ ...smtpOptions(), pool: true, maxConnections: 2 });
  return transporter;
}

/**
 * Like getTransporter(), but a message whose connection closes is reported as
 * failed. By default nodemailer's pool quietly sends it again (up to 5 times),
 * which can deliver a second copy.
 */
function getOnceTransporter() {
  onceTransporter ??= nodemailer.createTransport({ ...smtpOptions(), pool: true, maxConnections: 1, maxRequeues: 0 });
  return onceTransporter;
}

/**
 * Connect and log in without sending anything (with OAuth2 this also gets a
 * fresh access token from Google). Throws the SMTP/OAuth error if that fails.
 */
export async function verifySmtp(): Promise<{ method: "oauth2" | "password" | null }> {
  // A fresh, unpooled connection so the result reflects the current settings.
  const t = nodemailer.createTransport({ ...smtpOptions(), connectionTimeout: 15_000 });
  try {
    await t.verify();
    return { method: mailAuthMethod() };
  } finally {
    t.close();
  }
}

export type MailAttachment = { filename: string; content: Buffer; contentType?: string; cid?: string };

export type MailInput = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  /** Recipients hidden from each other. */
  bcc?: string | string[];
  attachments?: MailAttachment[];
  /** Never re-send inside the transport: for mail that must not arrive twice. */
  once?: boolean;
};

/**
 * Send immediately. Prefer enqueueEmail() (src/lib/email-queue.ts): the queue
 * respects the daily SMTP limit and retries failures.
 */
export async function sendMail({ to, subject, html, text, replyTo, bcc, attachments, once }: MailInput) {
  // The shared email header shows the club logo as cid:dsc-logo: attach it inline.
  if (html.includes(`cid:${EMAIL_LOGO_CID}`) && !attachments?.some((a) => a.cid === EMAIL_LOGO_CID)) {
    attachments = [...(attachments ?? []), { filename: "dsc-logo.png", content: EMAIL_LOGO_PNG, contentType: "image/png", cid: EMAIL_LOGO_CID }];
  }
  return (once ? getOnceTransporter() : getTransporter()).sendMail({
    from: process.env.MAIL_FROM,
    to,
    bcc,
    subject,
    html,
    text: text ?? html.replace(/<[^>]+>/g, ""),
    replyTo,
    attachments,
  });
}
