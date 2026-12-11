// settings.manage (migration 026): the Treasurer (seeded with it, not a super admin)
// sees the Settings tab, opens /admin/settings and saves; the General Secretary
// (no settings.manage) gets no tab and is turned away cleanly (no error page).
import { page, go, ok, done, sql, id, sleep, text } from "./lib.mjs";
const toast = async (p, re, ms = 20000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { return false; } };
const sideNav = (p) => p.$eval('aside nav[aria-label="Dashboard"]', (n) => n.innerText).catch(() => "");

const SADIA = id(11), RAKIB = id(2);
ok("Treasurer is not a super admin", (await sql(`select is_super_admin from profiles where id=$1`, [SADIA]))[0].is_super_admin === false);

// ---- with settings.manage
let p = await page(11);
await go(p, "/admin/members"); // any admin page: Treasurer has members.view
ok("Treasurer sees the Settings tab", (await sideNav(p)).includes("Settings"));
const st = await go(p, "/admin/settings");
ok(`Treasurer opens /admin/settings (${st})`, st === 200 && new URL(p.url()).pathname === "/admin/settings" && (await text(p)).includes("Email delivery"));
await p.$eval("#s-fee", (e) => (e.value = ""));
await p.type("#s-fee", "250");
await (await p.evaluateHandle(() => document.querySelector("#s-fee").closest("form").querySelector("button[type=submit]"))).click();
ok("save toast", await toast(p, /Settings saved/));
ok("fee saved in the DB", (await sql(`select membership_fee from site_settings`))[0].membership_fee === 250);
await (await p.evaluateHandle(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Send queued mail now")))).click();
await p.waitForFunction(() => document.querySelector("[data-testid=mail-result]")?.innerText.trim(), { timeout: 30000 }).catch(() => {});
ok("Send queued mail now works", /Sent \d+/.test(await p.$eval("[data-testid=mail-result]", (e) => e.innerText).catch(() => "")));

// ---- without settings.manage
p = await page(2);
await go(p, "/admin/members");
ok("GS has no Settings tab", !(await sideNav(p)).includes("Settings"));
const st2 = await go(p, "/admin/settings");
const url = new URL(p.url());
const body = await p.evaluate(() => document.body.innerText);
ok(`GS turned away cleanly (${st2} ${url.pathname}${url.search})`, url.pathname !== "/admin/settings" && !body.includes("Something went wrong") && !body.includes("Email delivery"));
await sleep(300);
ok("fee unchanged by GS", (await sql(`select membership_fee from site_settings`))[0].membership_fee === 250);
await done();
