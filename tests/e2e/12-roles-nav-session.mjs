import { browser, BASE, MOCK, page, go, shot, text, ok, done, sql, id, sleep, typeIn, errs } from "./lib.mjs";
const toast = async (p, re, ms = 20000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const click = async (p, label, scope = "body") => {
  const h = (await p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button,a")].find((x) => x.textContent.trim().startsWith(l)) ?? null, scope, label)).asElement();
  if (!h) throw new Error("no button " + label); await h.click();
};
// Link labels without the Approvals count badge (029; spec 18 checks the badge itself).
const navLinks = (p) => p.$$eval("header[data-navbar] nav ul a", (as) => as.map((a) => `${(a.textContent.replace(a.querySelector("[data-testid=approvals-badge]")?.textContent ?? "", "")).trim()}=${new URL(a.href).pathname}`));
const sideNav = (p) => p.evaluate(() => {
  const nav = document.querySelector('aside nav[aria-label="Dashboard"]');
  if (!nav) return null;
  return [...nav.querySelectorAll(":scope > div > div")].map((g) => `${g.querySelector("p").textContent}: ${[...g.querySelectorAll("a")].map((a) => a.textContent.replace(a.querySelector("[data-testid=approvals-badge]")?.textContent ?? "", "").trim()).join(", ")}`);
});
const path = (p) => new URL(p.url()).pathname + new URL(p.url()).search;
const close = (p) => p.browserContext().close();

// Same members-only post for the announcement checks.
await sql(`insert into announcements (title, body, audience, created_by) values ('Members pizza night', 'Only for members', 'members', $1)`, [id(2)]);
await sql(`insert into announcements (title, body, audience, created_by) values ('Public workshop Friday', 'All welcome', 'public', $1)`, [id(2)]);

const PUBLIC3 = ["Committee=/committee", "Events=/events", "Gallery=/gallery"];
const ROLES = [
  { who: null, name: "visitor", last: "Join Us=/join", cta: "Join Us", dash: false },
  { who: 3, name: "signed-in, not applied", last: "Join Us=/join", cta: "Join Us", dash: false },
  { who: 6, name: "rejected", last: "Join Us=/join", cta: "Join Us", dash: false },
  { who: 12, name: "suspended", last: "Join Us=/join", cta: "Join Us", dash: false },
  { who: 4, name: "pending", last: "Dashboard=/dashboard", cta: "View application", dash: true,
    side: ["Member: Overview"] },
  { who: 7, name: "member", last: "Dashboard=/dashboard", cta: "Dashboard", dash: true,
    side: ["Member: Overview, ID card, Announcements, Resources, Groups, Profile"] },
  { who: 8, name: "alumni", last: "Dashboard=/dashboard", cta: "Dashboard", dash: true,
    side: ["Member: Overview, ID card, Announcements, Resources, Groups, Profile"] },
  { who: 11, name: "EC treasurer", last: "Dashboard=/dashboard", cta: "Dashboard", dash: true,
    side: ["Member: Overview, ID card, Announcements, Resources, Groups, Profile", "Committee tools: Post announcement, Verify an ID", "Admin: Members, Settings"] },
  { who: 10, name: "EC PR", last: "Dashboard=/dashboard", cta: "Dashboard", dash: true,
    side: ["Member: Overview, ID card, Announcements, Resources, Groups, Profile", "Committee tools: Post announcement, Bulk email", "Admin: Content"] },
  { who: 2, name: "EC GS", last: "Dashboard=/dashboard", cta: "Dashboard", dash: true,
    side: ["Member: Overview, ID card, Announcements, Resources, Groups, Profile", "Committee tools: Approvals, Post announcement, Bulk email, Resource moderation, Verify an ID", "Admin: Members, Committee, Content, Audit log"] },
  { who: 1, name: "super admin (no membership)", last: "Dashboard=/dashboard", cta: "Dashboard", dash: true,
    side: ["Member: Overview, Announcements, Resources, Groups, Profile", "Committee tools: Approvals, Post announcement, Bulk email, Resource moderation, Verify an ID", "Admin: Members, Positions, Committee, Content, Settings, Audit log, Super admins"] },
];

for (const r of ROLES) {
  const p = await page(r.who);
  await go(p, "/");
  const links = await navLinks(p);
  ok(`${r.name}: navbar = public 3 + ${r.last}`, JSON.stringify(links) === JSON.stringify([...PUBLIC3, r.last]));
  const hero = await p.$eval("main section a", (a) => [a.textContent.trim(), new URL(a.href).pathname]);
  ok(`${r.name}: home hero CTA "${hero[0]}"`, hero[0].startsWith(r.cta) && hero[1] === (r.dash ? "/dashboard" : "/join"));
  const joinCta = await p.$eval("#join-h", (h) => h.parentElement.querySelector("a").textContent.trim());
  ok(`${r.name}: home join section "${joinCta}"`, joinCta === r.cta);
  ok(`${r.name}: no side nav on public pages`, !(await p.$("aside nav")) && (await go(p, "/events"), !(await p.$("aside nav"))));
  if (r.who) {
    await p.click('button[aria-label="Account menu"]'); await sleep(300);
    const menu = await p.$$eval("[role=menuitem]", (els) => els.map((e) => e.textContent.trim()));
    ok(`${r.name}: avatar menu ${r.dash ? "has Dashboard" : "has Join, no Dashboard"}`, r.dash ? menu.includes("Dashboard") : menu.includes("Join Us") && !menu.includes("Dashboard"));
    await p.keyboard.press("Escape");
  }
  await go(p, "/dashboard");
  if (!r.dash) {
    // Never auto-redirected to /join: visitors get home + sign-in prompt (next kept), signed-in non-members home.
    ok(`${r.name}: /dashboard -> home${r.who ? "" : " + sign in"} (${path(p)})`, r.who ? path(p) === "/" : path(p) === `/?next=${encodeURIComponent("/dashboard")}`);
  } else {
    const sn = await sideNav(p);
    ok(`${r.name}: side nav ${JSON.stringify(sn)}`, JSON.stringify(sn) === JSON.stringify(r.side));
  }
  await close(p);
}

// ---------- server-side guards (direct URLs)
const guard = async (who, url, want, label) => { const p = await page(who); await go(p, url); const got = path(p); ok(`${label}: ${url} -> ${got}`, got.startsWith(want)); await close(p); };
await guard(4, "/dashboard/resources", "/dashboard?denied=1", "pending");
await guard(4, "/dashboard/id-card", "/dashboard?denied=1", "pending");
await guard(4, "/admin/members", "/dashboard?denied=1", "pending");
await guard(7, "/dashboard/approvals", "/dashboard?denied=1", "member");
await guard(7, "/admin", "/dashboard?denied=1", "member");
await guard(7, "/admin/settings", "/dashboard?denied=1", "member");
await guard(11, "/dashboard/email", "/dashboard?denied=1", "treasurer");
await guard(2, "/admin/super-admins", "/dashboard?denied=1", "GS");
await guard(2, "/admin/settings", "/dashboard?denied=1", "GS");
await guard(1, "/dashboard/id-card", "/dashboard?denied=1", "super admin without card");
{ // non-members are never auto-redirected to /join
  const exact = async (who, url, want, label) => { const q = await page(who); await go(q, url); ok(`${label}: ${url} -> ${path(q)}`, path(q) === want); await close(q); };
  await exact(3, "/admin/members", "/", "not applied");
  await exact(null, "/admin/members", `/?next=${encodeURIComponent("/admin/members")}`, "visitor");
}
// Active page: navbar (nested routes too) and side nav set aria-current="page"
{
  const q = await page(7);
  await go(q, "/committee");
  ok("navbar: /committee link is current", (await q.$$eval('header[data-navbar] a[aria-current="page"]', (as) => as.map((a) => new URL(a.href).pathname))).join() === "/committee");
  await go(q, "/events");
  const slug = "nav-active-check";
  await sql(`insert into events (slug, title, starts_at, ends_at, status) values ($1, 'Nav check', now() + interval '1 day', now() + interval '2 days', 'published')`, [slug]);
  { await go(q, `/events/${slug}`); ok("navbar: nested /events/<slug> keeps Events current", (await q.$$eval('header[data-navbar] a[aria-current="page"]', (as) => as.map((a) => new URL(a.href).pathname))).join() === "/events"); }
  await go(q, "/dashboard/profile");
  ok("side nav: Profile is current", (await q.$$eval('aside nav a[aria-current="page"]', (as) => as.map((a) => a.textContent.trim()))).join() === "Profile");
  await close(q);
}
await guard(7, "/dashboard/groups", "/dashboard/groups", "member allowed");
await guard(1, "/admin/super-admins", "/admin/super-admins", "super admin allowed");
// old URLs
await guard(7, "/id-card", "/dashboard/id-card", "old /id-card");
await guard(7, "/groups", "/dashboard/groups", "old /groups");
await guard(7, "/profile", "/dashboard/profile", "old /profile");
await guard(2, "/ec/approvals", "/dashboard/approvals", "old /ec/approvals");
await guard(2, "/ec/resources", "/dashboard/moderation", "old /ec/resources");
const code = (await sql(`select verify_code from members where id=$1`, [id(7)]))[0].verify_code;
await guard(2, `/ec/verify/${code}`, `/dashboard/verify/${code}`, "printed QR code");
{ const p = await page(2); await go(p, `/dashboard/verify/${code}`); ok("verify page works under /dashboard", (await text(p)).includes("Mahin Hasan")); await close(p); }

// ---------- announcements: public same for all; members-only in dashboard
{
  const m = await page(7); await go(m, "/announcements"); let t = await text(m);
  ok("public /announcements: member sees public only", t.includes("Public workshop Friday") && !t.includes("Members pizza night"));
  await go(m, "/dashboard/announcements"); t = await text(m);
  ok("dashboard announcements: members-only too", t.includes("Members pizza night") && t.includes("Public workshop Friday"));
  await close(m);
}

// ---------- pending overview
{ const p = await page(4); await go(p, "/dashboard"); const t = await text(p); ok("pending overview shows application status", t.includes("Your application status") && /TrxID/.test(t)); await shot(p, "s12-pending-overview", false); await close(p); }

// ---------- mobile menu (navbar hamburger: site links + side nav in /dashboard and /admin)
const BTN = "[data-testid=mobile-menu-button]", MENU = "[data-testid=mobile-menu]";
const menuOpen = (p) => p.$eval(BTN, (b) => b.getAttribute("aria-expanded") === "true");
const openMenu = async (p) => { await p.click(BTN); await p.waitForSelector(`${MENU}[data-state=open]`); await sleep(300); };
const menuGone = (p) => p.waitForFunction((m) => !document.querySelector(m), { timeout: 5000 }, MENU).then(() => true, () => false);
{ // signed out, public page
  const p = await page(null, { width: 375, height: 800 }); await go(p, "/events");
  ok("mobile: desktop links hidden", await p.$eval("header nav ul", (u) => u.offsetParent === null));
  ok("mobile: hamburger visible, collapsed", (await p.$eval(BTN, (b) => b.offsetParent !== null)) && !(await menuOpen(p)));
  await openMenu(p);
  const ctl = await p.$eval(BTN, (b) => b.getAttribute("aria-controls"));
  ok("aria-expanded=true + aria-controls points at the menu", (await menuOpen(p)) && ctl && (await p.$eval(MENU, (m) => m.id)) === ctl);
  const links = await p.$$eval(`${MENU} nav a`, (as) => as.map((a) => ({ t: a.textContent.trim(), h: a.getBoundingClientRect().height, cur: a.getAttribute("aria-current") })));
  ok(`all links, 48px+ tap targets (${links.map((l) => `${l.t}:${Math.round(l.h)}`).join(",")})`, ["Committee", "Events", "Gallery", "Join Us"].every((t) => links.some((l) => l.t === t)) && links.every((l) => l.h >= 48));
  ok("active page highlighted", links.find((l) => l.t === "Events")?.cur === "page" && links.filter((l) => l.cur).length === 1);
  ok("theme toggle + Sign in in the menu", !!(await p.$(`${MENU} button[aria-label="Change theme"]`)) && (await text(p, MENU)).includes("Sign in"));
  ok("body scroll locked while open", await p.evaluate(() => getComputedStyle(document.body).overflow === "hidden" || document.body.hasAttribute("data-scroll-locked")));
  await shot(p, "s12-mobile-menu-public", false);
  await p.keyboard.press("Escape");
  ok("Esc closes", (await menuGone(p)) && !(await menuOpen(p)));
  ok("scroll unlocked after close", await p.evaluate(() => getComputedStyle(document.body).overflow !== "hidden"));
  await openMenu(p); await p.mouse.click(187, 780);
  ok("outside tap closes", await menuGone(p));
  await openMenu(p); await click(p, "Gallery", MENU);
  await p.waitForFunction(() => location.pathname === "/gallery", { timeout: 20000 });
  ok("link tap navigates and closes", await menuGone(p));
  await close(p);
}
{ // signed in, dashboard: side nav inside the same menu
  const p = await page(2, { width: 375, height: 800 }); await go(p, "/dashboard");
  ok("mobile: no desktop side nav visible", !(await p.$eval("aside", (a) => a.offsetParent !== null)));
  ok("avatar next to the hamburger", !!(await p.$('header button[aria-label="Account menu"]')));
  await openMenu(p);
  await shot(p, "s12-mobile-drawer", false);
  const items = await p.$$eval(`${MENU} nav[aria-label="Dashboard"] a`, (as) => as.map((a) => a.textContent.trim()));
  ok("menu lists GS dashboard items", items.includes("Approvals") && items.includes("Audit log") && !items.includes("Super admins"));
  ok("site links too, with Dashboard instead of Join Us", (await text(p, `${MENU} nav[aria-label="Site"]`)).includes("Dashboard") && !(await text(p, MENU)).includes("Join Us"));
  ok("Sign out in the menu", (await text(p, MENU)).includes("Sign out"));
  await click(p, "Approvals", MENU);
  await p.waitForFunction(() => location.pathname === "/dashboard/approvals", { timeout: 20000 });
  ok("side-nav item navigates and closes", await menuGone(p));
  const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  ok("mobile: no horizontal overflow", !over);
  await close(p);
}
{ // desktop: no hamburger
  const p = await page(2); await go(p, "/dashboard");
  ok("desktop: hamburger hidden, side nav shown", (await p.$eval(BTN, (b) => b.offsetParent === null)) && (await p.$eval("aside", (a) => a.offsetParent !== null)));
  await close(p);
}

// ---------- speed: click feedback, session API, static committee terms
{
  const p = await page(2); await go(p, "/dashboard");
  await p.evaluate(() => { window.__sawBar = false; new MutationObserver(() => { if (document.querySelector("[data-nav-progress][data-active=true]")) window.__sawBar = true; }).observe(document.body, { subtree: true, attributes: true }); });
  await p.click('aside a[href="/dashboard/profile"]');
  await p.waitForFunction(() => location.pathname === "/dashboard/profile", { timeout: 20000 });
  ok("progress bar shows on a page switch", await p.evaluate(() => window.__sawBar));
  await p.waitForFunction(() => document.querySelector("[data-nav-progress]")?.dataset.active === "false", { timeout: 5000 });
  ok("progress bar finishes", true);
  const view = await p.evaluate(() => fetch("/api/session").then(async (r) => ({ cc: r.headers.get("cache-control"), j: await r.json() })));
  ok("session API: signed in, private", view.j.signedIn === true && view.j.cta.kind === "dashboard" && /no-store/.test(view.cc ?? ""));
  ok("session API sets the signed idle-setting cookie", (await p.cookies()).some((c) => c.name === "dsc_idle_setting" && c.httpOnly && /^\d+\./.test(c.value)));
  await close(p);
  const anon = await (await fetch(`${BASE}/api/session`)).json();
  ok("session API: signed out without cookies", anon.signedIn === false);
  const q = await page(null); await go(q, "/committee?term=2025-26");
  ok("/committee?term= still works (served by the static term page)", q.url().endsWith("/committee?term=2025-26") && (await text(q)).includes("The 2025-26 committee"));
  await close(q);
}

// ---------- settings: fee/bKash -> join page; idle minutes saved
{
  const s = await page(1); await go(s, "/admin/settings");
  await typeIn(s, "#s-fee", "250"); await typeIn(s, "#s-num", "01811223344"); await typeIn(s, "#s-name", "DSC Treasury");
  await click(s, "Save"); ok("settings saved", await toast(s, /Settings saved/));
  const j = await page(3); await go(j, "/join"); const t = await text(j);
  ok("join page shows new fee + bKash", t.includes("৳250") && t.includes("01811223344") && t.includes("DSC Treasury"));
  await close(j);
  await typeIn(s, "#s-idle", "3");
  ok("idle < 5 refused (field min=5)", await s.$eval("#s-idle", (i) => i.validity.rangeUnderflow));
  await typeIn(s, "#s-idle", "30");
  await click(s, "Save", "form:has(#s-idle)"); ok("idle minutes saved", await toast(s, /Idle sign-out set to 30 minutes/));
  await shot(s, "s12-settings", true);
  await close(s);
}

// ---------- super admins page
{
  const s = await page(1); await go(s, "/admin/super-admins"); let t = await text(s);
  ok("list: only Samira, revoke disabled (last one)", t.includes("Current super admins (1)") && await s.$eval("section button", (b) => b.disabled));
  await go(s, "/admin/super-admins?q=Mahin");
  await click(s, "Make super admin"); await s.waitForSelector("[role=dialog]");
  ok("grant asks for confirmation", (await text(s, "[role=dialog]")).includes("Make Mahin Hasan super admin?"));
  await click(s, "Yes, make super admin", "[role=dialog]"); ok("granted", await toast(s, /Super admin granted/));
  ok("audit: grant", (await sql(`select actor_id, target_id from audit_log where action='super_admin.grant' order by id desc limit 1`))[0]?.target_id === id(7));
  await go(s, "/admin/super-admins"); t = await text(s); ok("list now 2", t.includes("Current super admins (2)"));
  await shot(s, "s12-super-admins", true);
  // Mahin now sees Super admins in his side nav
  const m = await page(7); await go(m, "/dashboard"); ok("new super admin gets admin group", JSON.stringify(await sideNav(m)).includes("Super admins")); await close(m);
  // revoke Mahin
  const btn = (await s.evaluateHandle(() => [...document.querySelectorAll("li")].find((li) => li.innerText.includes("Mahin Hasan"))?.querySelector("button"))).asElement();
  await btn.click(); await s.waitForSelector("[role=dialog]");
  ok("revoke asks for confirmation", (await text(s, "[role=dialog]")).includes("Revoke super admin from Mahin Hasan?"));
  await click(s, "Yes, revoke", "[role=dialog]"); ok("revoked", await toast(s, /Super admin revoked/));
  ok("audit: revoke", (await sql(`select count(*)::int n from audit_log where action='super_admin.revoke'`))[0].n === 1);
  await close(s);
}

// ---------- idle timeout (client), cross-tab, admin 15 min, server check, absolute 7 days
const setLast = (p, msAgo) => p.evaluate((ago) => { document.cookie = `dsc_last_active=${Date.now() - ago}; path=/`; }, msAgo);
{
  const ctx = await browser.createBrowserContext();
  const sess = await (await fetch(`${MOCK}/__session?uid=${id(7)}`)).json();
  await ctx.setCookie({ name: "sb-127-auth-token", value: "base64-" + Buffer.from(JSON.stringify(sess)).toString("base64url"), domain: "localhost", path: "/" });
  const a = await ctx.newPage(), b = await ctx.newPage();
  a.on("pageerror", (e) => errs.push(e.message)); b.on("pageerror", (e) => errs.push(e.message));
  await a.goto(BASE + "/dashboard", { waitUntil: "networkidle2" }); await b.goto(BASE + "/dashboard/resources", { waitUntil: "networkidle2" });
  ok("activity cookie set on load", (await a.evaluate(() => document.cookie)).includes("dsc_last_active="));
  await setLast(a, 30 * 60_000 - 40_000); // 40 s left
  await a.waitForSelector("[data-testid=idle-warning]", { timeout: 5000 });
  ok("warning dialog in tab A", (await text(a, "[data-testid=idle-warning]")).match(/signed out in \d+ seconds/));
  await b.waitForSelector("[data-testid=idle-warning]", { timeout: 5000 });
  ok("warning in tab B too (shared)", true);
  await shot(a, "s12-idle-warning", false);
  await click(b, "Stay signed in", "[data-testid=idle-warning]");
  await a.waitForFunction(() => !document.querySelector("[data-testid=idle-warning][data-state=open]"), { timeout: 5000 }); // hidden tab: close animation waits until visible
  ok("Stay signed in in tab B closes tab A's warning", true);
  await a.bringToFront();
  // activity (not the button) in tab A while no warning keeps it alive
  await setLast(a, 30 * 60_000 - 70_000); await a.mouse.move(10, 10); await a.mouse.move(200, 200); await sleep(1500);
  ok("mouse activity resets the clock", !(await a.$("[data-testid=idle-warning][data-state=open]")));
  // expire: both tabs go home with the notice
  await setLast(a, 30 * 60_000 + 2_000);
  await a.waitForFunction(() => location.pathname === "/" , { timeout: 20000 });
  await b.waitForFunction(() => location.pathname === "/" , { timeout: 20000 });
  ok("tab A signed out -> home", true);
  ok("notice shown", await toast(a, /Signed out for inactivity/));
  ok("tab B followed", (await b.evaluate(() => location.pathname)) === "/");
  await sleep(1000);
  const cookieNames = (await a.cookies()).map((c) => c.name);
  const nav = await a.$eval("header[data-navbar]", (h) => h.textContent.replace(/\s+/g, " ").trim());
  ok(`really signed out (cookies: ${cookieNames.join(",")}; navbar: ${nav})`, !cookieNames.some((n) => n.startsWith("sb-")) && nav.includes("Sign in"));
  await shot(a, "s12-signed-out-notice", false);
  await ctx.close();
}
{ // admin pages: 15 minutes even though the setting is 30
  const p = await page(1); await go(p, "/admin/members");
  await setLast(p, 15 * 60_000 - 30_000);
  await p.waitForSelector("[data-testid=idle-warning]", { timeout: 5000 }); ok("admin page warns at 15 min", true);
  await click(p, "Stay signed in", "[data-testid=idle-warning]");
  await go(p, "/dashboard"); await setLast(p, 15 * 60_000 - 30_000); await sleep(2500);
  ok("dashboard page: no warning at 15 min (setting 30)", !(await p.$("[data-testid=idle-warning][data-state=open]")));
  await close(p);
}
{ // server-side idle check: stale cookie, request arrives (laptop slept, JS never ran)
  const p = await page(7); await go(p, "/");
  await setLast(p, 31 * 60_000);
  await p.goto(BASE + "/dashboard", { waitUntil: "networkidle2" });
  ok(`server idle check -> home (${path(p)})`, new URL(p.url()).pathname === "/");
  ok("server idle: notice", await toast(p, /Signed out for inactivity/));
  await close(p);
}
{ // absolute 7 days, even when active
  const ctx = await browser.createBrowserContext();
  const sess = await (await fetch(`${MOCK}/__session?uid=${id(7)}&auth_at=${Math.floor(Date.now() / 1000) - 8 * 86400}`)).json();
  await ctx.setCookie({ name: "sb-127-auth-token", value: "base64-" + Buffer.from(JSON.stringify(sess)).toString("base64url"), domain: "localhost", path: "/" },
    { name: "dsc_last_active", value: String(Date.now()), domain: "localhost", path: "/" });
  const p = await ctx.newPage(); await p.goto(BASE + "/dashboard", { waitUntil: "networkidle2" });
  ok(`8-day-old sign-in -> home (${new URL(p.url()).pathname})`, new URL(p.url()).pathname === "/");
  ok("expired notice", await toast(p, /expired after 7 days/));
  const fresh = await (await fetch(`${MOCK}/__session?uid=${id(7)}&auth_at=${Math.floor(Date.now() / 1000) - 6 * 86400}`)).json();
  await ctx.setCookie({ name: "sb-127-auth-token", value: "base64-" + Buffer.from(JSON.stringify(fresh)).toString("base64url"), domain: "localhost", path: "/" });
  await p.goto(BASE + "/dashboard", { waitUntil: "networkidle2" });
  ok("6-day-old sign-in still fine", new URL(p.url()).pathname === "/dashboard");
  await ctx.close();
}

// ---------- 375 px sweep of the new pages, both themes
const SWEEP = [[null, "/"], [4, "/dashboard"], [7, "/dashboard"], [7, "/dashboard/announcements"], [7, "/dashboard/groups"], [7, "/dashboard/id-card"],
  [7, "/dashboard/profile"], [2, "/dashboard/approvals"], [2, "/dashboard/moderation"], [1, "/admin/super-admins"], [1, "/admin/settings"], [1, "/admin/members"]];
for (const scheme of ["dark", "light"]) for (const [who, u] of SWEEP) {
  const p = await page(who, { width: 375, height: 800, scheme }); const s = await go(p, u);
  const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  ok(`${scheme} 375 ${u} as ${who ?? "anon"}: ${s}${over ? " OVERFLOW" : ""}`, s === 200 && !over && path(p).startsWith(u));
  await close(p);
}
{ const p = await page(2); await go(p, "/dashboard/approvals"); await shot(p, "s12-desktop-gs-dark", false); await close(p); }
{ const p = await page(1, { scheme: "light" }); await go(p, "/admin/members"); await shot(p, "s12-desktop-admin-light", false); await close(p); }
// Sign out from the avatar menu: home page, signed-out navbar, no auth cookie.
{
  const p = await page(7); await go(p, "/dashboard");
  await p.click('button[aria-label="Account menu"]');
  await p.waitForSelector("[role=menuitem]");
  const item = await p.evaluateHandle(() => [...document.querySelectorAll("[role=menuitem]")].find((x) => x.textContent.trim() === "Sign out"));
  await Promise.all([p.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }).catch(() => null), item.click()]);
  await p.waitForFunction(() => location.pathname === "/", { timeout: 20000 }).catch(() => null);
  await sleep(1000);
  const nav = await p.$eval("header[data-navbar]", (h) => h.textContent.replace(/\s+/g, " ").trim());
  const cookies = (await p.cookies()).map((c) => c.name);
  ok(`menu sign out -> home, signed-out navbar (${nav})`, new URL(p.url()).pathname === "/" && nav.includes("Sign in") && !nav.includes("Dashboard") && !cookies.some((n) => n.startsWith("sb-")));
  await close(p);
}
await done();
