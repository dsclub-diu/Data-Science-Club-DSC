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
ok("approve disabled before verify", await p.$eval(card(4), (c) => [...c.querySelectorAll("button")].find((b) => b.textContent.includes("Approve")).disabled));
await shot(p, "s2-approvals-dark");
await clickBtn(p, card(4), "Mark payment verified");
await until(p, (sel) => document.querySelector(sel)?.innerText.includes("Verified by"), card(4));
ok("toast after verify", (await p.evaluate(() => document.body.innerText)).includes("Payment marked as verified"));
ok("verified by shown", (await text(p, card(4))).includes("Verified by Rakib Hasan"));
writeFileSync("smtp-out.jsonl", "");
await clickBtn(p, card(4), "Approve");
await until(p, (sel) => !document.querySelector(sel), card(4));
// Production: the welcome email waits for the cron job. Dev: it's sent right away.
const welcome = (await sql(`select q.status, q.to_address from email_queue q join profiles p on p.email = q.to_address where q.kind='welcome' and p.id=$1`, [id(4)]))[0];
const sinkHasWelcome = !!welcome && existsSync("smtp-out.jsonl") && readFileSync("smtp-out.jsonl", "utf8").includes(welcome.to_address);
if (MODE === "dev") ok(`dev: welcome email sent right after approve (${welcome?.status})`, welcome?.status === "sent" && sinkHasWelcome);
else ok(`prod: welcome email queued, not sent (${welcome?.status})`, welcome?.status === "pending" && !sinkHasWelcome);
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
ok(`signed out -> join (${p.url()})`, p.url().includes("/join"));
p = await page(2, { width: 375, height: 800 }); await sql(`update members set status='pending', rejection_reason=null, payment_verified_at=null where id=$1`, [id(5)]);
await go(p, "/dashboard/approvals");
ok("approvals no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s2-approvals-375");
await go(p, `/dashboard/verify/${code7}`);
ok("verify no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s2-verify-375");
await done();
