import { page, go, shot, ok, done, sql, id, sleep, BASE, MOCK, MODE } from "./lib.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const SECRET = "test-cron-secret-0123456789";
writeFileSync("smtp-out.jsonl", "");
const card = (n) => `li[aria-labelledby="app-${id(n)}"]`;
const clickBtn = async (p, scope, label) => (await p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(l)), scope, label)).click();
let p = await page(2);
await go(p, "/dashboard/approvals");
await clickBtn(p, card(4), "Approve"); await p.waitForSelector("[data-testid=approve-statement]");
await clickBtn(p, "[role=dialog]", "Confirm");
// Sent right away on approve (dev and production alike).
const welcomeRe = /Approved\. Email sent/.source;
await p.waitForFunction((re) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(re).test(t.innerText)), { timeout: 60000 }, welcomeRe).catch(() => {});
const toastTxt = await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "));
ok(`approve toast: ${welcomeRe} (${toastTxt.replace(/\s+/g, " ")})`, new RegExp(welcomeRe).test(toastTxt));
const m = (await sql(`select card_path, card_fingerprint, member_code from members where id=$1`, [id(4)]))[0];
ok(`card stored ${m.card_path}`, m.card_path === `${id(4)}/card.png` && m.card_fingerprint);
const files = await (await fetch(`${MOCK}/__files`)).json();
ok("card in id-cards bucket", files.includes(`id-cards/${id(4)}/card.png`));
const q = (await sql(`select kind, status, attachments from email_queue where to_address='pending@x.test'`));
ok("welcome recorded as sent, with attachment", q.length === 1 && q[0].kind === "welcome" && q[0].status === "sent" && q[0].attachments[0].path === `${id(4)}/card.png`);
const mail = readFileSync("smtp-out.jsonl", "utf8");
ok(`welcome sent with PNG attachment, no cron run needed (${MODE})`, mail.includes(`DSC-ID-${m.member_code}.png`) && mail.includes("image/png"));
// member view
p = await page(4);
await go(p, "/dashboard/id-card");
await p.waitForFunction(() => { const i = document.querySelector("main img"); return i && i.complete && i.naturalWidth > 0; }, { timeout: 60000 });
ok("card image renders 1012px", await p.$eval("main img", (i) => i.naturalWidth === 1012));
await shot(p, "s4-idcard-page");
const png = await p.evaluate(async () => { const r = await fetch("/dashboard/id-card/card.png"); return { s: r.status, t: r.headers.get("content-type"), cc: r.headers.get("cache-control") }; });
ok(`image route ${JSON.stringify(png)}`, png.s === 200 && png.t === "image/png" && png.cc.includes("no-store"));
const dl = await p.evaluate(async () => (await fetch("/dashboard/id-card/card.png?download=1")).headers.get("content-disposition"));
ok("download disposition", /attachment/.test(dl ?? ""));
// save the PNG to look at
const b64 = await p.evaluate(async () => { const r = await fetch("/dashboard/id-card/card.png"); const b = new Uint8Array(await r.arrayBuffer()); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); });
writeFileSync("shots/s4-card.png", Buffer.from(b64, "base64"));
// email again + rate limit
const btn = async () => (await p.evaluateHandle(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Email it to me again")))).click();
await btn(); await sleep(4000);
ok("email again queued", (await sql(`select count(*)::int n from email_queue where kind='card_reissued' and to_address='pending@x.test'`))[0].n === 1);
await btn(); await sleep(2500);
ok("second request rate-limited", (await p.evaluate(() => document.body.innerText)).includes("We just sent it") && (await sql(`select count(*)::int n from email_queue where kind='card_reissued'`))[0].n === 1);
// position change -> regenerated
const fp1 = m.card_fingerprint;
await sql(`insert into committee_terms (member_id, position_id, term_label, start_date) select $1, id, '2026-27', '2026-07-01' from positions where name='Research Secretary'`, [id(4)]);
await go(p, "/dashboard/id-card");
await p.waitForFunction(() => { const i = document.querySelector("main img"); return i && i.complete && i.naturalWidth > 0; }, { timeout: 60000 });
const fp2 = (await sql(`select card_fingerprint from members where id=$1`, [id(4)]))[0].card_fingerprint;
ok("position change regenerates card", fp2 && fp2 !== fp1);
// others can't fetch someone else's card; non-member gets 404
p = await page(3); await go(p, "/dashboard/id-card");
ok(`non-member has no card page (${p.url()})`, new URL(p.url()).pathname === "/");
ok("non-member image route 404", (await p.evaluate(async () => (await fetch("/dashboard/id-card/card.png")).status)) === 404);
ok("signed out image route 401", (await fetch(`${BASE}/dashboard/id-card/card.png`)).status === 401);
p = await page(4, { width: 375, height: 800, scheme: "light" }); await go(p, "/dashboard/id-card");
ok("id-card no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s4-idcard-375-light");
// ---------- Resend welcome email (Admin → Members, members.edit or super admin)
{
  const member = (await sql(`select m.member_code, m.verify_code, p.email from members m join profiles p on p.id=m.id where m.id=$1`, [id(4)]))[0];
  const actionsFor = async (pp, name) => { await pp.click(`button[aria-label="Actions for ${name}"]`); await pp.waitForSelector("[role=menuitem]"); };
  const menuItems = (pp) => pp.evaluate(() => [...document.querySelectorAll("[role=menuitem]")].map((x) => x.textContent.trim()));
  const pick = async (pp, label) => (await pp.evaluateHandle((l) => [...document.querySelectorAll("[role=menuitem]")].find((x) => x.textContent.trim() === l), label)).click();
  const lastToast = (pp, re) => pp.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: 60000 }, re).then(() => true, async () => { console.log("   toasts:", await pp.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; });
  const welcomes = async () => (await sql(`select id, status, attachments, created_at from email_queue where kind='welcome' and to_address=$1 order by id`, [member.email]));
  const name = (await sql(`select full_name from profiles where id=$1`, [id(4)]))[0].full_name;

  let a = await page(2); // General Secretary: members.edit
  await go(a, `/admin/members?q=${encodeURIComponent(member.member_code)}`);
  await actionsFor(a, name);
  ok("resend: menu item for an active member", (await menuItems(a)).includes("Resend welcome email"));
  await pick(a, "Resend welcome email");
  ok("resend: refused within 10 min of the approval welcome", await lastToast(a, "less than 10 minutes ago"));
  const before = (await welcomes()).length;
  // Pretend the approval was 11 minutes ago.
  await sql(`update email_queue set created_at = now() - interval '11 minutes' where kind='welcome' and to_address=$1`, [member.email]);
  writeFileSync("smtp-out.jsonl", "");
  await a.keyboard.press("Escape").catch(() => {});
  await go(a, `/admin/members?q=${encodeURIComponent(member.member_code)}`);
  await actionsFor(a, name); await pick(a, "Resend welcome email");
  const expect = "Email sent";
  ok(`resend: sent right away`, await lastToast(a, `Welcome email for ${member.member_code}: Email sent[.]`));
  const after = await welcomes();
  const newest = after.at(-1);
  ok(`resend: one new welcome row (${before} → ${after.length})`, after.length === before + 1);
  ok("resend: current card attached", newest.attachments?.[0]?.path === `${id(4)}/card.png` && newest.attachments[0].bucket === "id-cards");
  ok(`resend: sent right away (${newest.status})`, newest.status === "sent" && readFileSync("smtp-out.jsonl", "utf8").includes(member.email));
  ok("resend: QR / verify code unchanged", (await sql(`select verify_code from members where id=$1`, [id(4)]))[0].verify_code === member.verify_code);
  const audit = await sql(`select actor_id, target_id, new_data from audit_log where action='members.resend_welcome' order by id desc limit 1`);
  ok("resend: audited (actor, member, address)", audit.length === 1 && audit[0].actor_id === id(2) && audit[0].target_id === id(4) && JSON.stringify(audit[0].new_data).includes(member.email));
  a = await page(2); await go(a, `/admin/members?q=${encodeURIComponent(member.member_code)}`);
  await actionsFor(a, name); await pick(a, "Resend welcome email");
  ok("resend: second try within 10 min refused", await lastToast(a, /Try again in \d+ min/.source));
  ok("resend: no extra row after refusal", (await welcomes()).length === after.length);

  // Super admin can too (after the window).
  await sql(`update email_queue set created_at = now() - interval '11 minutes' where kind='welcome' and to_address=$1`, [member.email]);
  const s = await page(1); await go(s, `/admin/members?q=${encodeURIComponent(member.member_code)}`);
  await actionsFor(s, name); await pick(s, "Resend welcome email");
  ok("resend: super admin allowed", await lastToast(s, expect));

  // Daily limit used up -> stays queued, toast says it will retry; the cron job sends it later.
  await sql(`update email_queue set created_at = now() - interval '11 minutes' where kind='welcome' and to_address=$1`, [member.email]);
  await sql(`insert into email_queue (to_address, subject, html, kind, status, sent_at) select 'filler@x.test', 'filler', '<p>x</p>', 'other', 'sent', now() from generate_series(1, 450)`);
  await go(s, `/admin/members?q=${encodeURIComponent(member.member_code)}`);
  await actionsFor(s, name); await pick(s, "Resend welcome email");
  ok("resend at the daily limit: \"Email will retry automatically\"", await lastToast(s, /Email will retry automatically \(today's sending limit is reached\)/.source));
  const held = (await welcomes()).at(-1);
  ok(`…left pending for the cron job (${held.status})`, held.status === "pending");
  const wa = (await sql(`select new_data from audit_log where action='email.welcome' order by id desc limit 1`))[0].new_data;
  ok(`…audit says queued: daily_limit (${JSON.stringify(wa)})`, wa.result === "queued" && wa.reason === "daily_limit" && wa.via === "resend");
  await sql(`delete from email_queue where to_address='filler@x.test'`);
  const cron = await (await fetch(`${BASE}/api/cron/send-mail`, { headers: { authorization: `Bearer ${SECRET}` } })).json();
  ok(`…next cron run sends it (${JSON.stringify(cron)})`, (await sql(`select status from email_queue where id=$1`, [held.id]))[0].status === "sent");

  // Without members.edit there is no actions menu at all.
  const treasurerEdits = (await sql(`select count(*)::int n from committee_terms t join position_permissions pp on pp.position_id=t.position_id where t.member_id=$1 and pp.permission_key='members.edit'`, [id(11)]))[0].n > 0;
  const t = await page(11); await go(t, `/admin/members?q=${encodeURIComponent(member.member_code)}`);
  ok(`resend: hidden without members.edit (treasurer has it: ${treasurerEdits})`, !treasurerEdits && !(await t.$(`button[aria-label="Actions for ${name}"]`)));
  // Alumni: no resend item.
  const alum = (await sql(`select m.member_code, p.full_name from members m join profiles p on p.id=m.id where m.id=$1`, [id(8)]))[0];
  await go(a, `/admin/members?status=alumni&q=${encodeURIComponent(alum.member_code)}`);
  await actionsFor(a, alum.full_name);
  ok("resend: not offered for alumni", !(await menuItems(a)).includes("Resend welcome email"));
}

await done();
