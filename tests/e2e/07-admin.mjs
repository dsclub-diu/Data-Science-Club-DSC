import { page, go, shot, text, ok, done, sql, id, sleep, BASE, MOCK } from "./lib.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const toast = async (p, re, ms = 20000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const btn = (p, label, scope = "body") => p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button, [role=menuitem]")].find((b) => b.textContent.trim().startsWith(l)), scope, label);
const click = async (p, label, scope) => (await btn(p, label, scope)).click();

// ---------- members (GS: view/edit/export)
let p = await page(2);
await go(p, "/admin/members");
ok("side nav shows admin pages", (await text(p, 'aside nav[aria-label="Dashboard"]')).includes("Members") && (await text(p, 'aside nav[aria-label="Dashboard"]')).includes("Audit log"));
ok("tabs with counts", /Active\s*\d+/.test(await text(p, 'nav[aria-label="Status"]')));
await shot(p, "s7-members-dark");
await go(p, "/admin/members?q=DSC-2026-0001");
ok("search by code", (await p.$$("tbody tr")).length === 1 && (await text(p, "tbody")).includes("Mahin Hasan"));
await click(p, "", 'tbody tr'); // open dropdown: the only button in row
await (await p.$('button[aria-label^="Actions for Mahin"]')).click(); await sleep(400);
await click(p, "Suspend…", "body"); await sleep(400);
await p.type("#suspend-reason", "Repeated no-shows at events");
await (await btn(p, "Suspend", "[role=dialog] form")).click();
ok("suspend toast", await toast(p, /Suspended 1 member/));
ok("suspended in DB", (await sql(`select status from members where id=$1`, [id(7)]))[0].status === "suspended");
await go(p, "/admin/members?status=suspended");
await (await p.$('button[aria-label^="Actions for Mahin"]')).click(); await sleep(400);
await click(p, "Unsuspend"); ok("unsuspend toast", await toast(p, /Membership restored \(active\)/));
await go(p, "/admin/members?status=active");
await (await p.$('button[aria-label^="Actions for Mahin"]')).click(); await sleep(400);
const code0 = (await sql(`select verify_code from members where id=$1`, [id(7)]))[0].verify_code;
await click(p, "New QR code"); ok("new QR toast", await toast(p, /New QR code issued/, 40000));
ok("verify code rotated + card emailed", (await sql(`select verify_code from members where id=$1`, [id(7)]))[0].verify_code !== code0 && (await sql(`select count(*)::int n from email_queue where kind='card_reissued' and to_address='member@x.test'`))[0].n === 1);
// bulk select + regenerate
await p.click('button[aria-label="Select all on this page"]'); await sleep(300);
ok("bulk bar shows count", /\d+ selected/.test(await text(p, "section")));
await click(p, "Regenerate cards"); ok("bulk regenerate toast", await toast(p, /Regenerated \d+ cards/, 60000));
// CSV export
const csv = await p.evaluate(async () => { const r = await fetch("/admin/members/export?status=active"); return { s: r.status, cd: r.headers.get("content-disposition"), body: await r.text() }; });
ok(`CSV export ${csv.s} ${csv.cd}`, csv.s === 200 && /dsc-members-active-/.test(csv.cd) && csv.body.split("\r\n")[0].includes("member_code,full_name") && csv.body.includes("DSC-2026-0001"));
ok("export audited with actor", (await sql(`select actor_id from audit_log where action='members.export' order by id desc limit 1`))[0]?.actor_id === id(2));
p = await page(7); ok("plain member export 403", (await p.goto(`${BASE}/admin/members/export`)).status() === 403 || (await p.evaluate(() => document.body.innerText)).includes("forbidden") || p.url().includes("denied"));

// ---------- positions
p = await page(2); await go(p, "/admin/positions");
ok(`GS (no positions.manage) bounced (${p.url()})`, p.url().includes("denied=1"));
p = await page(1); await go(p, "/admin/positions");
await shot(p, "s7-positions-dark");
await click(p, "Add position"); await sleep(400);
await p.type("#pos-name", "Event Volunteer Lead"); await p.select("#pos-tier", "6"); await p.type("#pos-max", "3");
await (await btn(p, "Add position", "[role=dialog] form")).click();
ok("position added", await toast(p, /Added “Event Volunteer Lead”/));
const np = (await sql(`select id, tier, max_holders, sort_order from positions where name='Event Volunteer Lead'`))[0];
ok("stored tier 6 max 3", np?.tier === 6 && np.max_holders === 3);
await go(p, "/admin/positions");
await (await p.$('button[aria-label="Move Event Volunteer Lead up"]')).click();
ok("moved up", await toast(p, /Order updated/));
ok("sort order changed", (await sql(`select sort_order from positions where id=$1`, [np.id]))[0].sort_order < np.sort_order);
await (await p.$('button[role=switch][aria-label="Event Volunteer Lead active"]')).click();
ok("retired", await toast(p, /retired/));
// President max holders locked in dialog
await go(p, "/admin/positions");
const presRow = await p.evaluateHandle(() => [...document.querySelectorAll("li")].find((li) => li.querySelector("p")?.textContent.trim().startsWith("President")));
await (await presRow.evaluateHandle((li) => [...li.querySelectorAll("button")].find((b) => b.textContent.includes("Edit")))).click(); await sleep(400);
ok("President max holders locked", await p.$eval("#pos-max", (i) => i.disabled && i.value === "1"));
await p.keyboard.press("Escape"); await sleep(300);
// permission grid
const cb = await p.$('button[role=checkbox][aria-label="Sports Secretary: audit.view"]');
await cb.click(); ok("grant via grid", await toast(p, /Granted audit.view/));
ok("grant stored", (await sql(`select count(*)::int n from position_permissions pp join positions p on p.id=pp.position_id where p.name='Sports Secretary' and permission_key='audit.view'`))[0].n === 1);

// ---------- committee
p = await page(2); await go(p, "/admin/committee");
await shot(p, "s7-committee-dark");
await p.type('input[role=combobox]', "Nadia");
await p.waitForSelector('[role=listbox] button', { timeout: 15000 });
await p.click('[role=listbox] button');
const posSel = await p.$("select[id$='-pos']");
ok("President option disabled for GS", await p.$eval("select[id$='-pos']", (s) => [...s.options].find((o) => o.text.startsWith("President")).disabled));
const research = await p.$eval("select[id$='-pos']", (s) => [...s.options].find((o) => o.text.startsWith("Research Secretary")).value);
await posSel.select(research);
await click(p, "Assign", "form");
ok("assigned", await toast(p, /Term added/));
ok("term row present", (await sql(`select count(*)::int n from committee_terms t join positions p on p.id=t.position_id where member_id=$1 and p.name='Research Secretary'`, [id(3)]))[0].n === 1);
// holder limit via super admin: second President overlapping
p = await page(1); await go(p, "/admin/committee");
await p.type('input[role=combobox]', "Mahin"); await p.waitForSelector('[role=listbox] button', { timeout: 15000 }); await p.click('[role=listbox] button');
const presId = await p.$eval("select[id$='-pos']", (s) => [...s.options].find((o) => o.text.startsWith("President")).value);
await (await p.$("select[id$='-pos']")).select(presId);
await click(p, "Assign", "form");
ok("holder limit -> friendly error", await toast(p, /already has 1 active holder/));
// GS can't end own term (button disabled)
p = await page(2); await go(p, "/admin/committee");
ok("own term actions disabled", await p.evaluate(() => { const li = [...document.querySelectorAll("li")].find((l) => l.innerText.includes("Rakib Hasan") && l.innerText.includes("General Secretary")); return [...li.querySelectorAll("button")].every((b) => b.disabled); }));
// end + delete Nadia's term
const nadiaLi = async () => p.evaluateHandle(() => [...document.querySelectorAll("li")].find((l) => l.innerText.includes("Nadia Karim")));
await (await (await nadiaLi()).asElement().$("button")).click(); // End today
ok("ended", await toast(p, /Term ended/));
await go(p, "/admin/committee");
await (await (await nadiaLi()).asElement().$('button[aria-label^="Remove"]')).click(); await sleep(200);
await click(p, "Confirm remove"); ok("removed", await toast(p, /Term removed/));

// ---------- audit
await go(p, "/admin/audit?action=members.suspend");
const at = await text(p, "tbody");
ok("audit filter by action shows suspend by GS", at.includes("members.suspend") && at.includes("Rakib Hasan") && !at.includes("members.unsuspend"));
await shot(p, "s7-audit-dark");
await go(p, "/admin/audit?actor=system");
ok("actor=system filter", (await text(p)).includes("System") || (await text(p)).includes("No entries"));

// ---------- settings
p = await page(2); await go(p, "/admin/settings"); ok("GS bounced from settings", p.url().includes("denied=1"));
p = await page(1, { scheme: "light" }); await go(p, "/admin/settings");
await p.$eval("#s-fee", (i) => (i.value = "")); await p.type("#s-fee", "210");
await click(p, "Save", "form"); ok("settings saved", await toast(p, /Settings saved/));
p = await page(3); await go(p, "/join"); ok("join shows new fee", (await text(p)).includes("৳210"));
p = await page(1, { scheme: "light" }); await go(p, "/admin/settings");
writeFileSync("smtp-out.jsonl", "");
// The email buttons stay disabled while an action runs.
const mailButtonsReady = () => p.waitForFunction(() => [...document.querySelectorAll("section[aria-labelledby=test-heading] button")].every((b) => !b.disabled), { timeout: 60000 });
const mailResult = async (re) => { try { await p.waitForFunction((src) => new RegExp(src).test(document.querySelector("[data-testid=mail-result]")?.textContent ?? ""), { timeout: 60000 }, re.source); return true; } catch { console.log("   mail-result:", await p.$eval("[data-testid=mail-result]", (e) => e.textContent).catch(() => "(none)")); return false; } };
ok("email health: configured with Gmail OAuth2, no errors", (await text(p, "[data-testid=mail-health]")).includes("SMTP is configured (Gmail OAuth2)"));
const oauth = (mode) => fetch(`${MOCK}/__oauth/mode`, { method: "POST", body: JSON.stringify({ mode }) });
const tokenCalls = async () => (await (await fetch(`${MOCK}/__oauth/calls`)).json()).calls;
const calls0 = await tokenCalls();
await click(p, "Check SMTP login"); ok("SMTP login check (OAuth2) shown", await mailResult(/Connected to 127\.0\.0\.1:2525 and logged in as dsclub@example\.test \(Gmail OAuth2\)/));
ok("login check fetched an access token from the token endpoint", (await tokenCalls()) > calls0);
// Google refuses the refresh token -> exact error + what to do.
await oauth("invalid_grant");
await mailButtonsReady(); await click(p, "Check SMTP login");
ok("invalid_grant: exact error + re-run hint", await mailResult(/invalid_grant: Token has been expired or revoked\..*npm run gmail:token/));
await oauth("unauthorized_client");
await mailButtonsReady(); await click(p, "Check SMTP login");
ok("unauthorized_client: hint about the OAuth client", await mailResult(/unauthorized_client.*different OAuth client/));
await oauth("ok");
await mailButtonsReady(); await click(p, "Send test email"); ok("test email sent directly, SMTP reply shown", await mailResult(/Sent to sam@x\.test\. SMTP replied: 250/));
ok("test email delivered", readFileSync("smtp-out.jsonl", "utf8").includes("DIU Data Science Club test email"));
{
  const sent = readFileSync("smtp-out.jsonl", "utf8").trim().split(/\r?\n/).filter(Boolean).map(JSON.parse).find((m) => m.data.includes("DIU Data Science Club test email"));
  ok(`sent with XOAUTH2 as SMTP_USER with a bearer token (${JSON.stringify(sent?.auth)})`, sent?.auth?.mech === "XOAUTH2" && sent.auth.user === "dsclub@example.test" && sent.auth.bearer === true);
}
await mailButtonsReady(); await click(p, "Send queued mail now"); ok("queue run result shown", await mailResult(/Sent \d+, failed \d+/));
// A queued email that failed: the page shows its exact SMTP error.
await sql(`insert into email_queue (to_address, subject, html, kind, status, attempts, last_error) values ('m7@x.test','Welcome to DSC','<p>x</p>','welcome','pending',1,'EAUTH · 535 · 535-5.7.8 Username and Password not accepted → Google rejected the login')`);
await go(p, "/admin/settings");
ok("last SMTP error shown", (await text(p, "[data-testid=last-smtp-error]")).includes("535-5.7.8 Username and Password not accepted"));
ok("…with the email it belongs to", (await text(p, "[data-testid=mail-health]")).includes("Welcome to DSC") && (await text(p, "[data-testid=mail-health]")).includes("retrying"));
await sql(`delete from email_queue where subject='Welcome to DSC' and last_error like 'EAUTH%'`);
await shot(p, "s7-settings-light");
for (const path of ["/admin/members", "/admin/positions", "/admin/committee", "/admin/audit", "/admin/settings"]) {
  const m = await page(1, { width: 375, height: 800 }); await go(m, path);
  ok(`${path} no overflow at 375`, !(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  if (path === "/admin/members") await shot(m, "s7-members-375");
}
await done();
