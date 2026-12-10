import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

let transporter: Transporter | null = null;

function getTransporter() {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT ?? 587);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // implicit TLS on 465, STARTTLS otherwise
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

export type MailInput = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  /** Recipients hidden from each other; use for bulk announcements. */
  bcc?: string | string[];
};

export async function sendMail({ to, subject, html, text, replyTo, bcc }: MailInput) {
  return getTransporter().sendMail({
    from: process.env.MAIL_FROM,
    to,
    bcc,
    subject,
    html,
    text: text ?? html.replace(/<[^>]+>/g, ""),
    replyTo,
  });
}
