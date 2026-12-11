import { page, go, shot, text, ok, done, sql, id, sleep, MODE } from "./lib.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const clickBtn = async (p, scope, label) => {
  const h = await p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(l)), scope, label);
  await h.click();
};
const card = (n) => `li[aria-labelledby="app-${id(n)}"]`;
/** Wait (up to 20 s) until the page text matches, instead of a fixed sleep. */
const until = (p, fn, arg) => p.waitForFunction(fn, { timeout: 20000 }, arg).then(() => true, () => false);
let p = await page(11); // treasurer: no members.approve
await go(p, "/dashboard/approvals");
ok(`treasurer bounced from approvals (${p.url()})`, p.url().includes("/dashboard?denied=1"));
p = await page(2);
await go(p, "/dashboard/approvals");
ok("GS sees 2 pending", (await text(p)).includes("2 pending"));
ok("dup + short flags shown on Dina", (await text(p, card(5))).includes("TrxID also used") && (await text(p, card(5))).includes("Short payment"));
ok("Pavel has no flags", !(await text(p, card(4))).includes("TrxID also used"));
ok("only Approve + Reject buttons", JSON.stringify(await p.$eval(card(4), (c) => [...c.querySelectorAll("button")].map((b) => b.textContent.trim()))) === JSON.stringify(["Approve", "Reject"]));
ok("no verify button / unlock note", !(await text(p)).includes("Mark payment verified") && !(await text(p)).includes("Approve unlocks"));
await shot(p, "s2-approvals-dark");
// Approve -> confirmation naming the payment; Cancel changes nothing.
const pay4 = (await sql(`select bkash_trxid, bkash_number, fee_amount from members where id=$1`, [id(4)]))[0];
await clickBtn(p, card(4), "Approve");
await p.waitForSelector("[data-testid=approve-statement]");
const stmt = (await p.$eval("[data-testid=approve-statement]", (e) => e.textContent)).replace(/\s+/g, " ").trim();
ok(`confirmation text (${stmt})`, stmt === `I checked TrxID ${pay4.bkash_trxid} from ${pay4.bkash_number} for ৳${pay4.fee_amount} on the club's bKash statement.`);
await clickBtn(p, "[role=dialog]", "Cancel"); await sleep(500);
ok("cancel: still pending, not verified", (await sql(`select status, payment_verified_at from members where id=$1`, [id(4)]))[0].payment_verified_at === null);
// Stale page: the applicant changes the TrxID after the reviewer loaded it -> refused.
await sql(`update members set bkash_trxid='CHANGED999' where id=$1`, [id(4)]);
await clickBtn(p, card(4), "Approve"); await p.waitForSelector("[data-testid=approve-statement]");
await clickBtn(p, "[role=dialog]", "Confirm");
await p.waitForFunction(() => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => /payment details changed/.test(t.innerText)), { timeout: 20000 }).catch(() => {});
ok("changed TrxID refused", (await sql(`select status from members where id=$1`, [id(4)]))[0].status === "pending"
  && (await p.evaluate(() => document.body.innerText)).includes("payment details changed"));
await sql(`update members set bkash_trxid=$2 where id=$1`, [id(4), pay4.bkash_trxid]);
await go(p, "/dashboard/approvals");
writeFileSync("smtp-out.jsonl", "");
await clickBtn(p, card(4), "Approve"); await p.waitForSelector("[data-testid=approve-statement]");
await clickBtn(p, "[role=dialog]", "Confirm");
await until(p, (sel) => !document.querySelector(sel), card(4));
const approvedToast = await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "));
ok(`toast: "Approved. Email sent" (${approvedToast.replace(/\s+/g, " ")})`, /Approved\. Email sent\. Member code DSC-/.test(approvedToast));
const v4 = (await sql(`select status, payment_verified_by = $2 as by_me, approved_by = $2 as appr_me from members where id=$1`, [id(4), id(2)]))[0];
ok(`one click: verified + approved by the reviewer ${JSON.stringify(v4)}`, v4.status === "active" && v4.by_me && v4.appr_me);
// Sent right away by the server (no cron run, approver has no mail permission), recorded in the queue as sent.
const welcome = (await sql(`select q.id, q.status, q.to_address, q.attempts from email_queue q join profiles p on p.email = q.to_address where q.kind='welcome' and p.id=$1`, [id(4)]))[0];
const sinkHasWelcome = !!welcome && existsSync("smtp-out.jsonl") && readFileSync("smtp-out.jsonl", "utf8").includes(welcome.to_address);
ok(`${MODE}: welcome email sent immediately on approve (${welcome?.status})`, welcome?.status === "sent" && welcome.attempts === 1 && sinkHasWelcome);
const wa = (await sql(`select actor_id, new_data from audit_log where action='email.welcome' and target_id=$1`, [id(4)]))[0];
ok(`send result audit-logged ${JSON.stringify(wa?.new_data)}`, wa?.actor_id === id(2) && wa.new_data.result === "sent" && wa.new_data.queue_id === welcome.id && wa.new_data.via === "approve");
const m4 = (await sql(`select status, member_code from members where id=$1`, [id(4)]))[0];
ok(`approved ${JSON.stringify(m4)}`, m4.status === "active" && m4.member_code === `DSC-${new Date().getFullYear()}-0031`);
ok("approved card removed", !(await p.$(card(4))));
// reject with reason
await clickBtn(p, card(5), "Reject"); await sleep(500);
ok("reject button disabled without reason", await p.$eval("[role=dialog] button[type=submit]", (b) => b.disabled));
await p.type("[role=dialog] textarea", "Short payment and TrxID reused.");
await shot(p, "s2-reject-dialog", false);
await p.click("[role=dialog] button[type=submit]");
await until(p, () => document.body.innerText.includes("All caught up"));
const m5 = (await sql(`select status, rejection_reason from members where id=$1`, [id(5)]))[0];
ok(`rejected ${JSON.stringify(m5)}`, m5.status === "rejected" && m5.rejection_reason.startsWith("Short payment"));
ok("empty state", (await text(p)).includes("All caught up"));
ok("audit logged", (await sql(`select count(*)::int n from audit_log where action in ('members.verify_payment','members.approve','members.reject')`))[0].n === 3);
// verify page
const code7 = (await sql(`select verify_code from members where id=$1`, [id(7)]))[0].verify_code;
p = await page(11, { scheme: "light" }); // treasurer has members.view
await go(p, "/dashboard/verify");
await p.type("#verify-code", code7.toLowerCase());
await p.click("form[role=search] button");
// Streamed page (loading.tsx): the redirect to /dashboard/verify/<code> lands client-side.
await until(p, (c) => location.pathname.endsWith(`/dashboard/verify/${c}`) && document.body.innerText.includes("Mahin"), code7);
ok(`form redirects to /dashboard/verify/<code> (${p.url()})`, p.url().endsWith(`/dashboard/verify/${code7}`));
ok("active badge + card", (await text(p)).includes("Active") && (await text(p)).includes("DSC-2026-0001") && (await text(p)).includes("Mahin Hasan"));
ok("no private fields", !(await text(p)).includes("221-15-0007") && !(await text(p)).includes("01811111111"));
await shot(p, "s2-verify-active-light");
const code12 = (await sql(`select verify_code from members where id=$1`, [id(12)]))[0].verify_code;
await go(p, `/dashboard/verify/${code12}`); ok("suspended badge", (await text(p)).includes("Suspended"));
const code8 = (await sql(`select verify_code from members where id=$1`, [id(8)]))[0].verify_code;
await go(p, `/dashboard/verify/${code8}`); ok("alumni badge", (await text(p)).includes("Alumni"));
await go(p, `/dashboard/verify/NOTAREALCODE1234`); ok("not found", (await text(p)).includes("Not found"));
const code5 = (await sql(`select verify_code from members where id=$1`, [id(5)]))[0].verify_code;
await go(p, `/dashboard/verify/${code5}`); ok("rejected code -> not found", (await text(p)).includes("Not found"));
p = await page(7); await go(p, `/dashboard/verify/${code7}`);
ok(`plain member can't verify (${p.url()})`, p.url().includes("denied=1"));
p = await page(null); await go(p, `/dashboard/verify/${code7}`);
ok(`signed out -> home, sign-in keeps next (${p.url()})`, new URL(p.url()).pathname === "/" && p.url().includes(`next=${encodeURIComponent(`/dashboard/verify/${code7}`)}`));
p = await page(2, { width: 375, height: 800 }); await sql(`update members set status='pending', rejection_reason=null, payment_verified_at=null where id=$1`, [id(5)]);
await go(p, "/dashboard/approvals");
ok("approvals no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s2-approvals-375");
await go(p, `/dashboard/verify/${code7}`);
ok("verify no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s2-verify-375");
await done();
