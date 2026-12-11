import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

let transporter: Transporter | null = null;

/** SMTP over implicit TLS on 465 by default (STARTTLS if SMTP_PORT is something else, e.g. 587). */
function getTransporter() {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT || 465);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    pool: true,
    maxConnections: 2,
  });
  return transporter;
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
};

/**
 * Send immediately. Prefer enqueueEmail() (src/lib/email-queue.ts): the queue
 * respects the daily SMTP limit and retries failures.
 */
export async function sendMail({ to, subject, html, text, replyTo, bcc, attachments }: MailInput) {
  return getTransporter().sendMail({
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
