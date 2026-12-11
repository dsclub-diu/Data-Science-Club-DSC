// ID card follows committee terms: assign -> card shows the position (redrawn in
// the same action, audit-logged); remove -> back to "Member". Also the "Email
// updated ID card" admin action.
import { page, go, ok, done, sql, id, sleep, text } from "./lib.mjs";
import { writeFileSync } from "node:fs";
const toast = async (p, re, ms = 20000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { return false; } };
const btn = (p, label, scope = "body") => p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button, [role=menuitem]")].find((b) => b.textContent.trim().startsWith(l)), scope, label);
const click = async (p, label, scope) => (await btn(p, label, scope)).click();
const MAHIN = id(7);
const member = async () => (await sql(`select card_fingerprint, member_code, verify_code from members where id=$1`, [MAHIN]))[0];
const pills = async (p) => p.$$eval("[data-testid=card-positions] li", (l) => l.map((x) => x.textContent.trim()));
const regenAudits = async () => (await sql(`select new_data->>'reason' r from audit_log where action='id_card.regenerate' and target_id=$1 order by id`, [MAHIN])).map((r) => r.r);

// before: no current term -> "Member"
let me = await page(7); await go(me, "/dashboard/id-card");
ok(`no term -> Member (${await pills(me)})`, JSON.stringify(await pills(me)) === '["Member"]');
const fp0 = (await member()).card_fingerprint;

// assign Sports Secretary via the admin committee page (super admin)
let p = await page(1); await go(p, "/admin/committee");
await p.type('input[role=combobox]', "Mahin");
await p.waitForSelector('[role=listbox] button', { timeout: 15000 });
await p.click('[role=listbox] button');
const sports = await p.$eval("select[id$='-pos']", (s) => [...s.options].find((o) => o.text.startsWith("Sports Secretary")).value);
await (await p.$("select[id$='-pos']")).select(sports);
await click(p, "Assign", "form");
ok("assigned", await toast(p, /Term added/));
const fp1 = (await member()).card_fingerprint;
ok("card redrawn in the same action (new version)", fp1 && fp1 !== fp0);
ok(`regeneration audit-logged (${await regenAudits()})`, (await regenAudits()).includes("term.assign"));

await go(me, "/dashboard/id-card");
ok(`card shows the position (${await pills(me)})`, JSON.stringify(await pills(me)) === '["Sports Secretary"]');
ok("card image renders", await me.$eval("main img", (i) => i.complete && i.naturalWidth === 1012));
const b64 = await me.evaluate(async () => { const r = await fetch("/dashboard/id-card/card.png"); const b = new Uint8Array(await r.arrayBuffer()); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); });
writeFileSync("shots/s14-card-position.png", Buffer.from(b64, "base64"));
const { verify_code } = await member();
await go(p, `/dashboard/verify/${verify_code}`);
ok("verify page shows the same position", (await text(p)).includes("Sports Secretary"));

// email updated card (admin members)
await go(p, `/admin/members?q=${(await member()).member_code}`);
await (await p.$('button[aria-label^="Actions for Mahin"]')).click(); await sleep(400);
await click(p, "Email updated ID card");
ok("email updated card toast", await toast(p, /ID card for DSC-/));
const q = await sql(`select kind, attachments from email_queue where kind='card_reissued' order by id desc limit 1`);
ok("card email queued/sent with the PNG", q.length === 1 && q[0].attachments?.[0]?.path === `${MAHIN}/card.png`);
ok("no welcome email re-sent", (await sql(`select count(*)::int n from email_queue where kind='welcome'`))[0].n === 0);
ok("email audit-logged", (await sql(`select count(*)::int n from audit_log where action='members.email_card' and target_id=$1`, [MAHIN]))[0].n === 1);

// remove the term -> back to Member
await go(p, "/admin/committee");
const li = await p.evaluateHandle(() => [...document.querySelectorAll("li")].find((l) => l.innerText.includes("Mahin") && l.innerText.includes("Sports Secretary")));
await (await li.asElement().$('button[aria-label^="Remove"]')).click(); await sleep(200);
await click(p, "Confirm remove");
ok("removed", await toast(p, /Term removed/));
const fp2 = (await member()).card_fingerprint;
ok("card redrawn after removal", fp2 && fp2 !== fp1);
ok("removal audit-logged", (await regenAudits()).includes("term.delete"));
await go(me, "/dashboard/id-card");
ok(`back to Member (${await pills(me)})`, JSON.stringify(await pills(me)) === '["Member"]');
await done();
