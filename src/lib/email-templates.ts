import "server-only";
import { EMAIL_LOGO_CID, EMAIL_LOGO_SIZE } from "@/lib/email-logo";
import { emailSiteUrl } from "@/lib/site-url";

/**
 * Branded, email-client-safe HTML (tables + inline styles, no web fonts).
 * Every interpolated value is escaped. Each template returns { subject, html, text }.
 */
export type EmailContent = { subject: string; html: string; text: string };

const GREEN = "#6CCB4A";
const BLUE = "#1E6FE8";
const INK = "#0F172A";

export function esc(s: string | number | null | undefined): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const button = (href: string, label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td style="border-radius:10px;background:${GREEN}">
    <a href="${esc(href)}" style="display:inline-block;padding:12px 22px;font-weight:600;color:#07080C;text-decoration:none;border-radius:10px">${esc(label)}</a>
  </td></tr></table>`;

/**
 * The one header every email uses (layout() below): the club logo as an inline
 * CID image (cid:dsc-logo). sendMail() attaches public/DSC.png under that cid
 * to every message that references it, so it shows in every inbox, from
 * localhost or live, without loading remote images. White band, because the
 * logo's lettering is dark blue.
 */
export function emailHeader(site = emailSiteUrl()): string {
  return `<tr><td style="background:#ffffff;padding:20px 28px 16px;border-bottom:1px solid #E5E7EB">
    <a href="${esc(site)}" style="text-decoration:none;display:inline-block">
      <img src="cid:${EMAIL_LOGO_CID}" width="160" height="${Math.round(160 * EMAIL_LOGO_SIZE.height / EMAIL_LOGO_SIZE.width)}" alt="Data Science Club DIU" style="display:block;width:160px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none">
    </a>
    <div style="color:#6B7280;font-size:12px;margin-top:6px">Data Science Club · Daffodil International University</div>
  </td></tr>`;
}

function layout({ preheader, body, footerNote }: { preheader: string; body: string; footerNote?: string }) {
  const site = emailSiteUrl();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DIU Data Science Club</title></head>
<body style="margin:0;padding:0;background:#F5F6F8;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:${INK}">
<span style="display:none!important;opacity:0;color:transparent;height:0;width:0;overflow:hidden">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F6F8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB">
  ${emailHeader(site)}
  <tr><td style="padding:28px;font-size:15px;line-height:1.6">${body}</td></tr>
  <tr><td style="padding:18px 28px;border-top:1px solid #E5E7EB;color:#6B7280;font-size:12px;line-height:1.5">
    ${footerNote ? `${footerNote}<br>` : ""}In data we trust · <a href="${esc(site)}" style="color:${BLUE}">${esc(site.replace(/^https?:\/\//, ""))}</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

const textOf = (lines: (string | null | undefined | false)[]) => lines.filter(Boolean).join("\n") + "\n\nIn data we trust\nDIU Data Science Club\n";
const first = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || "there";

export function welcomeEmail(p: { name: string | null; memberCode: string; status: "active" | "alumni"; hasCard: boolean }): EmailContent {
  const url = `${emailSiteUrl()}/dashboard/id-card`;
  return {
    subject: `Welcome to DIU Data Science Club, your member code is ${p.memberCode}`,
    html: layout({
      preheader: `You're in! Member code ${p.memberCode}.`,
      body: `<h1 style="margin:0 0 12px;font-size:22px">Welcome to the club, ${esc(first(p.name))}!</h1>
        <p>Your membership has been approved${p.status === "alumni" ? " (as alumni)" : ""}. Your member code is</p>
        <p style="font-family:Consolas,Menlo,monospace;font-size:22px;font-weight:700;letter-spacing:1px;margin:8px 0 16px">${esc(p.memberCode)}</p>
        <p>${p.hasCard ? "Your digital ID card is attached. Show its QR code at club events so the committee can verify you." : "Your digital ID card is ready on the website."}</p>
        ${button(url, "Open your ID card")}
        <p style="color:#6B7280;font-size:13px">Keep your profile up to date and choose what others can see from your profile page.</p>`,
    }),
    text: textOf([`Welcome to the club, ${first(p.name)}!`, `Your membership has been approved. Member code: ${p.memberCode}.`, p.hasCard && "Your digital ID card is attached.", `ID card: ${url}`]),
  };
}

export function rejectionEmail(p: { name: string | null; reason: string }): EmailContent {
  const url = `${emailSiteUrl()}/join`;
  return {
    subject: "About your DIU Data Science Club membership application",
    html: layout({
      preheader: "Your application needs a change before we can approve it.",
      body: `<h1 style="margin:0 0 12px;font-size:22px">Hi ${esc(first(p.name))},</h1>
        <p>We couldn't approve your membership application yet. The committee left this note:</p>
        <blockquote style="margin:16px 0;padding:12px 16px;border-left:4px solid #EF4444;background:#FEF2F2;border-radius:6px">${esc(p.reason)}</blockquote>
        <p>You can fix the details and apply again. Your previous answers are kept.</p>
        ${button(url, "Apply again")}`,
    }),
    text: textOf([`Hi ${first(p.name)},`, "We couldn't approve your membership application yet.", `Reason: ${p.reason}`, `Apply again: ${url}`]),
  };
}

export function cardReissuedEmail(p: { name: string | null; memberCode: string; reason: string }): EmailContent {
  const url = `${emailSiteUrl()}/dashboard/id-card`;
  return {
    subject: `Your DIU Data Science Club ID card (${p.memberCode})`,
    html: layout({
      preheader: "Your updated ID card is attached.",
      body: `<h1 style="margin:0 0 12px;font-size:22px">Here's your ID card, ${esc(first(p.name))}</h1>
        <p>${esc(p.reason)} Your card is attached. Any older copy with a different QR code no longer verifies.</p>
        ${button(url, "View it online")}`,
    }),
    text: textOf([`Here's your ID card, ${first(p.name)}.`, p.reason, `View it online: ${url}`]),
  };
}

export type DigestRow = { name: string | null; studentId: string; trxid: string; amount: number; flagged: boolean; submittedAt: string };
export function pendingDigestEmail(p: { rows: DigestRow[]; fee: number }): EmailContent {
  const url = `${emailSiteUrl()}/dashboard/approvals`;
  const flagged = p.rows.filter((r) => r.flagged).length;
  const list = p.rows.slice(0, 25).map((r) =>
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #E5E7EB">${esc(r.name ?? "Unnamed")}<br><span style="color:#6B7280;font-size:12px">${esc(r.studentId)}</span></td>
     <td style="padding:6px 8px;border-bottom:1px solid #E5E7EB;font-family:Consolas,Menlo,monospace">${esc(r.trxid)}</td>
     <td style="padding:6px 8px;border-bottom:1px solid #E5E7EB;${r.amount < p.fee ? "color:#DC2626;font-weight:600" : ""}">৳${esc(r.amount)}</td>
     <td style="padding:6px 8px;border-bottom:1px solid #E5E7EB;color:#DC2626">${r.flagged ? "⚠" : ""}</td></tr>`).join("");
  return {
    subject: `${p.rows.length} membership application${p.rows.length === 1 ? "" : "s"} waiting${flagged ? ` (${flagged} flagged)` : ""}`,
    html: layout({
      preheader: `${p.rows.length} pending, ${flagged} flagged.`,
      body: `<h1 style="margin:0 0 12px;font-size:20px">Pending applications</h1>
        <p>${p.rows.length} application${p.rows.length === 1 ? " is" : "s are"} waiting for payment verification or approval.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;margin-top:12px">
          <tr style="text-align:left;color:#6B7280"><th style="padding:6px 8px">Applicant</th><th style="padding:6px 8px">TrxID</th><th style="padding:6px 8px">Amount</th><th></th></tr>${list}</table>
        ${p.rows.length > 25 ? `<p style="color:#6B7280;font-size:13px">…and ${p.rows.length - 25} more.</p>` : ""}
        ${button(url, "Review applications")}`,
      footerNote: "You get this daily because your committee position can approve members.",
    }),
    text: textOf([`${p.rows.length} applications are waiting.`, ...p.rows.slice(0, 25).map((r) => `- ${r.name ?? "Unnamed"} (${r.studentId}) TrxID ${r.trxid} ৳${r.amount}${r.flagged ? " FLAGGED" : ""}`), `Review: ${url}`]),
  };
}

/** Announcement or bulk message. bodyHtml must already be sanitised (renderMarkdown). */
export function announcementEmail(p: { title: string; bodyHtml: string; bodyText: string; link?: string }): EmailContent {
  const url = p.link ?? `${emailSiteUrl()}/announcements`;
  return {
    subject: p.title,
    html: layout({
      preheader: p.bodyText.slice(0, 120),
      body: `<h1 style="margin:0 0 12px;font-size:22px">${esc(p.title)}</h1><div>${p.bodyHtml}</div>${button(url, "Open on the website")}`,
      footerNote: `You're receiving this as a member of DIU Data Science Club. Turn off club emails on <a href="${esc(emailSiteUrl())}/dashboard/profile" style="color:${BLUE}">your profile</a>.`,
    }),
    text: textOf([p.title, "", p.bodyText, "", url, "", `Turn off club emails: ${emailSiteUrl()}/dashboard/profile`]),
  };
}

export function testEmail(p: { name: string | null }): EmailContent {
  return {
    subject: "DIU Data Science Club test email",
    html: layout({ preheader: "SMTP and the queue work.", body: `<h1 style="margin:0 0 12px;font-size:22px">It works, ${esc(first(p.name))}!</h1><p>This test went through the email queue and SMTP.</p>` }),
    text: textOf([`It works, ${first(p.name)}!`, "This test went through the email queue and SMTP."]),
  };
}
