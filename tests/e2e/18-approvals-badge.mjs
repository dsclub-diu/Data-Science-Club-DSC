// Approvals badge + per-person permission (migration 029).
// - approvers (members.approve via position, a per-person grant, or super admin) see a red count next to
//   "Approvals" in the side nav and on the navbar "Dashboard" link; nobody else does
// - opening /dashboard/approvals (here as an EC member granted members.approve individually) clears it for all;
//   a new application brings it back; pending applications stay listed
// - a member without the permission sees no badge and can't open the page (UI + RLS)
// - no "applications waiting" email is queued
import { BASE, MOCK, page, go, shot, text, ok, done, sql, id, sleep } from "./lib.mjs";
const toast = async (p, re, ms = 30000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { return false; } };
const SIDE = 'aside nav[aria-label="Dashboard"]';
const sideBadge = (p) => p.$eval(`${SIDE} a[href="/dashboard/approvals"] [data-testid=approvals-badge]`, (b) => b.innerText.replace(/\D+/g, "")).catch(() => null);
const navBadge = (p) => p.$eval('header [data-testid=approvals-badge]', (b) => b.innerText.replace(/\D+/g, "")).catch(() => null);
const restRpc = async (n, fn) => {
  const s = await (await fetch(`${MOCK}/__session?uid=${id(n)}`)).json();
  const r = await fetch(`${MOCK}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: "test-publishable", Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" }, body: "{}" });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const SA = 1, GS = 2, MEMBER = 7, PR = 10;
// a fresh tab per check: other approvers' actions show on the next page load
const look = async (n, path, opts) => { const p = await page(n, opts); await go(p, path); await sleep(400); return p; };

// ---------- 1. two seeded pending applications: approvers see 2, others nothing
let p = await look(GS, "/dashboard");
ok(`GS (position): side nav Approvals badge = 2 (${await sideBadge(p)})`, (await sideBadge(p)) === "2");
ok(`GS: navbar Dashboard badge = 2 (${await navBadge(p)})`, (await navBadge(p)) === "2");
await shot(p, "s18-badge-gs-dark", false);
p = await look(GS, "/events", { scheme: "light" });
ok("GS on a public page: Dashboard badge via /api/session", (await navBadge(p)) === "2");
await shot(p, "s18-navbar-badge-light", false);
p = await look(SA, "/dashboard");
ok("super admin sees the badge", (await sideBadge(p)) === "2");
p = await look(PR, "/dashboard");
ok("PR (no members.approve yet): no Approvals link, no badge", !(await text(p, SIDE)).includes("Approvals") && (await navBadge(p)) === null);
const mem = await look(MEMBER, "/dashboard");
ok("member: no Approvals link, no badge", !(await text(mem, SIDE)).includes("Approvals") && (await navBadge(mem)) === null && (await sideBadge(mem)) === null);
await go(mem, "/dashboard/approvals");
ok(`member: /dashboard/approvals turned away (${new URL(mem.url()).pathname})`, new URL(mem.url()).pathname !== "/dashboard/approvals" && !(await text(mem, "body")).includes("Pavel Roy"));
let r = await restRpc(MEMBER, "review_queue");
ok(`member: review_queue refused by the database (${r.status})`, r.status >= 400);
r = await restRpc(MEMBER, "mark_approvals_seen");
ok(`member: can't clear the badge (${r.status})`, r.status >= 400);
r = await restRpc(MEMBER, "approvals_badge");
ok(`member: approvals_badge is null (${r.status} ${JSON.stringify(r.body)})`, r.status < 300 && r.body === null);

// ---------- 2. super admin grants members.approve to the PR Secretary individually
p = await look(SA, "/admin/positions?q=Tasnim");
const row = await p.waitForSelector("[data-testid=pp-candidate]", { timeout: 20000 });
ok("candidate found, members.approve preselected", (await row.evaluate((r) => r.innerText)).includes("Tasnim") && (await row.$eval("select", (s) => s.value)) === "members.approve");
await (await row.evaluateHandle((r) => [...r.querySelectorAll("button")].find((b) => b.textContent.includes("Grant")))).asElement().click();
ok("granted", await toast(p, /Granted members\.approve/));
ok("db: person grant + audit", (await sql(`select count(*)::int n from person_permissions where profile_id=$1 and permission_key='members.approve'`, [id(PR)]))[0].n === 1
  && (await sql(`select count(*)::int n from audit_log where action='person_permissions.insert' and actor_id=$1`, [id(SA)]))[0].n === 1);
await p.waitForFunction(() => document.querySelector("[data-testid=person-permissions]")?.innerText.includes("members.approve") && document.querySelector("[data-testid=person-permissions]")?.innerText.includes("Tasnim"), { timeout: 20000 }).catch(() => {});
ok("grant listed under Individual permissions", (await text(p, "[data-testid=person-permissions]")).includes("Tasnim"));
await shot(p, "s18-person-permissions-dark");

// ---------- 3. the granted EC member opens Approvals: cleared for everyone
p = await look(PR, "/dashboard");
ok("PR (granted): Approvals link with badge 2", (await sideBadge(p)) === "2");
await (await p.$(`${SIDE} a[href="/dashboard/approvals"]`)).click();
await p.waitForFunction(() => location.pathname === "/dashboard/approvals", { timeout: 20000 });
await p.waitForFunction(() => document.querySelector("main")?.innerText.includes("Pavel Roy"), { timeout: 20000 });
ok("PR sees the pending list", (await text(p, "main")).includes("Pavel Roy"));
await p.waitForFunction(() => !document.querySelector("[data-testid=approvals-badge]"), { timeout: 10000 }).catch(() => {});
ok("PR: badge gone at once (side nav + navbar)", (await sideBadge(p)) === null && (await navBadge(p)) === null);
await sleep(1000);
ok("db: approvals_seen_at set", (await sql(`select approvals_seen_at from site_settings`))[0].approvals_seen_at !== null);
p = await look(GS, "/dashboard");
ok("GS: badge gone too", (await sideBadge(p)) === null && (await navBadge(p)) === null);
p = await look(SA, "/events");
ok("super admin: badge gone", (await navBadge(p)) === null);
p = await look(GS, "/dashboard/approvals");
{ const t = await text(p, "main"); ok("pending applications stay listed", t.includes("Pavel Roy") && t.includes("Dina Akter")); }

// ---------- 4. a new application brings it back (approvers only)
await sql(`insert into members (id, student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount) values ($1,'221-15-0300','CSE','61','2028-01-01','nadia@x.test','01712345678','NEWAPP0300',205)`, [id(3)]);
p = await look(GS, "/dashboard");
ok(`new application: GS badge 1 (${await sideBadge(p)})`, (await sideBadge(p)) === "1" && (await navBadge(p)) === "1");
p = await look(PR, "/events", { scheme: "light" });
ok("new application: granted PR sees 1 on the navbar", (await navBadge(p)) === "1");
const m2 = await look(MEMBER, "/dashboard");
ok("member still sees no badge", (await navBadge(m2)) === null && (await sideBadge(m2)) === null);
// phones: a dot on the menu button, the count inside the drawer
const ph = await look(GS, "/dashboard", { width: 375, height: 800, scheme: "light" });
ok("phone: red dot on the menu button", !!(await ph.$("[data-testid=menu-badge-dot]")) && /1 new application/.test(await ph.$eval("[data-testid=mobile-menu-button]", (b) => b.getAttribute("aria-label"))));
await ph.click("[data-testid=mobile-menu-button]");
await ph.waitForSelector("[data-testid=mobile-menu]", { timeout: 15000 }); await sleep(500);
const inDrawer = await ph.$$eval("[data-testid=mobile-menu] [data-testid=approvals-badge]", (bs) => bs.map((b) => b.innerText.replace(/\D+/g, "")));
ok(`phone drawer: Dashboard + Approvals badges (${inDrawer})`, inDrawer.length === 2 && inDrawer.every((n) => n === "1"));
ok("phone: no horizontal overflow", await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await shot(ph, "s18-phone-drawer-light", false);

// ---------- 5. no approval email
const cron = await fetch(`${BASE}/api/cron/send-mail`, { headers: { authorization: "Bearer test-cron-secret-0123456789" } });
ok(`cron ran (${cron.status})`, cron.status === 200);
ok("no approval/digest email queued", (await sql(`select count(*)::int n from email_queue where kind='digest' or subject ilike '%application%waiting%'`))[0].n === 0);
ok("nothing queued for approvers", (await sql(`select count(*)::int n from email_queue where to_address in ('gs@x.test','pr@x.test','sam@x.test','pres@x.test')`))[0].n === 0);
await done();
