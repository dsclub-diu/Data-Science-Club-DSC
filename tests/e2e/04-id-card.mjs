import { page, go, shot, ok, done, sql, id, sleep, BASE, MOCK } from "./lib.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const SECRET = "test-cron-secret-0123456789";
writeFileSync("smtp-out.jsonl", "");
const card = (n) => `li[aria-labelledby="app-${id(n)}"]`;
const clickBtn = async (p, scope, label) => (await p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(l)), scope, label)).click();
let p = await page(2);
await go(p, "/dashboard/approvals");
await clickBtn(p, card(4), "Mark payment verified"); await sleep(2500);
await clickBtn(p, card(4), "Approve"); await p.waitForSelector("[data-sonner-toast]", { timeout: 30000 }).catch(() => {}); await sleep(300);
const toastTxt = await p.evaluate(() => document.querySelector("[data-sonner-toast]")?.innerText ?? "");
ok(`approve toast mentions welcome email (${toastTxt.replace(/\s+/g, " ")})`, /Welcome email queued/.test(toastTxt));
const m = (await sql(`select card_path, card_fingerprint, member_code from members where id=$1`, [id(4)]))[0];
ok(`card stored ${m.card_path}`, m.card_path === `${id(4)}/card.png` && m.card_fingerprint);
const files = await (await fetch(`${MOCK}/__files`)).json();
ok("card in id-cards bucket", files.includes(`id-cards/${id(4)}/card.png`));
const q = (await sql(`select kind, attachments from email_queue where to_address='pending@x.test'`));
ok("welcome queued with attachment", q.length === 1 && q[0].kind === "welcome" && q[0].attachments[0].path === `${id(4)}/card.png`);
const r = await (await fetch(`${BASE}/api/cron/send-mail`, { headers: { authorization: `Bearer ${SECRET}` } })).json();
const mail = readFileSync("smtp-out.jsonl", "utf8");
ok(`welcome sent with PNG attachment (${JSON.stringify(r)})`, r.sent >= 1 && mail.includes(`DSC-ID-${m.member_code}.png`) && mail.includes("image/png"));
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
ok(`non-member has no card page (${p.url()})`, p.url().includes("/join"));
ok("non-member image route 404", (await p.evaluate(async () => (await fetch("/dashboard/id-card/card.png")).status)) === 404);
ok("signed out image route 401", (await fetch(`${BASE}/dashboard/id-card/card.png`)).status === 401);
p = await page(4, { width: 375, height: 800, scheme: "light" }); await go(p, "/dashboard/id-card");
ok("id-card no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s4-idcard-375-light");
await done();
