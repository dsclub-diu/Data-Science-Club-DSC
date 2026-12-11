// Admin → Members roles (Committee tab, Role badges, role sort), profile photo rules,
// admin photo change for a committee member, and linking a name-only person with a photo
// (applied straight away, or offered as a one-time choice at the person's next visit).
import { readFileSync } from "node:fs";
import { page, go, shot, text, ok, done, sql, id, sleep, MOCK, fixture } from "./lib.mjs";

const toast = async (pp, re, ms = 20000) => { try { await pp.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await pp.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const clickText = (pp, label, scope = "body") => pp.evaluate((sc, l) => { const b = [...document.querySelector(sc).querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(l) || x.getAttribute("aria-label") === l); if (!b) return false; b.click(); return true; }, scope, label);
const path = (pp) => { const u = new URL(pp.url()); return u.pathname + u.search; };
const PUB = `${MOCK}/storage/v1/object/public/avatars`;
const files = async () => (await (await fetch(`${MOCK}/__files`)).json()).filter((f) => f.startsWith("avatars/"));
const upload = (name) => fetch(`${MOCK}/storage/v1/object/avatars/${name}`, {
  method: "POST", headers: { authorization: "Bearer test-secret", "content-type": "image/png" }, body: readFileSync(fixture("photo-1200x900.png")),
});

// ---------------------------------------------------------------- roles in /admin/members
await sql(`update profiles set is_super_admin = true where id = $1`, [id(10)]); // PR secretary is also a super admin
let p = await page(2); // General Secretary: members.view + committee.manage
await go(p, "/admin/members");
const roleOf = (pp, name) => pp.evaluate((n) => {
  const tr = [...document.querySelectorAll("tbody tr")].find((r) => r.innerText.includes(n));
  return tr ? { badges: [...tr.querySelectorAll("[data-role]")].map((b) => b.textContent.trim()), committee: tr.hasAttribute("data-committee"),
    accent: getComputedStyle(tr.querySelector("td")).boxShadow } : null;
}, name);
const rakib = await roleOf(p, "Rakib Hasan");
ok(`current EC: "EC · General Secretary" badge, accent border (${JSON.stringify(rakib)})`, rakib?.badges.join() === "EC · General Secretary" && rakib.committee && /inset/.test(rakib.accent));
const tasnim = await roleOf(p, "Tasnim Ferdous");
ok(`super admin gets an extra badge (${tasnim?.badges})`, tasnim?.badges.join() === "EC · Public Relations Secretary,Super admin");
const mahin = await roleOf(p, "Mahin Hasan");
ok(`past term: "Past EC", no accent (${JSON.stringify(mahin)})`, mahin?.badges.join() === "Past EC" && !mahin.committee && !/inset/.test(mahin.accent));
ok("everyone else: Member", (await roleOf(p, "Pavel Roy"))?.badges.join() === "Member");
await shot(p, "s13-members-roles");

const tabs = await p.$$eval('nav[aria-label="Status"] a', (as) => as.map((a) => a.textContent.trim().replace(/\s+/g, " ")));
ok(`Committee tab next to All/Active/Alumni (${tabs.join(" | ")})`, /^All \d+$/.test(tabs[0]) && tabs[1].startsWith("Active") && tabs[2].startsWith("Alumni") && tabs[3] === "Committee 4");
// Tabs and the sort header are plain links (full page loads).
const clientNav = async (pp, sel) => {
  await Promise.all([pp.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }), pp.$eval(sel, (el) => el.click())]);
};
await clientNav(p, 'nav[aria-label="Status"] a[href*="role=committee"]');
const names = await p.$$eval("tbody tr", (rs) => rs.map((r) => [r.hasAttribute("data-committee"), r.querySelector("td:nth-child(2) p")?.textContent.trim()]));
ok(`Committee tab: only current position holders (${path(p)}: ${names.map((n) => n[1]).join(", ")})`, path(p).includes("role=committee") && names.length === 4 && names.every((n) => n[0]));
ok("Committee tab is marked current", await p.$eval('nav[aria-label="Status"] a[aria-current="page"]', (a) => a.textContent.startsWith("Committee")));

await go(p, "/admin/members");
await clientNav(p, "thead a[href*='sort=role']");
const order = await p.$$eval("tbody tr", (rs) => rs.map((r) => r.querySelector("[data-role]")?.textContent.trim()));
const firstNonEc = order.findIndex((b) => !b.startsWith("EC"));
ok(`sort by role: EC first, President on top (${order.slice(0, 6).join(" | ")})`, path(p).includes("sort=role") && order[0] === "EC · President"
  && firstNonEc === 4 && order.slice(firstNonEc).indexOf("Past EC") < order.slice(firstNonEc).indexOf("Member"));
ok("role header shows it's sorted", await p.$eval("thead th[aria-sort]", (th) => th.getAttribute("aria-sort") === "ascending"));

// ---------------------------------------------------------------- photo rules on the profile page
const alum = await page(8); // alumni, past term only: general rules
await go(alum, "/dashboard/profile");
ok("general member: Google photo, no upload button", !!(await alum.$("[data-testid=google-photo]")) && !(await alum.$("button:has(svg.lucide-camera)")));
ok("…and the page says why", (await text(alum)).includes("Your photo comes from your Google account"));
const ec = await page(11); // Treasurer: current committee
await go(ec, "/dashboard/profile");
ok("current committee member: upload button", !!(await ec.$("button:has(svg.lucide-camera)")) && !(await ec.$("[data-testid=google-photo]")));

// ---------------------------------------------------------------- committee.manage changes a committee member's photo
await go(p, "/admin/committee");
const input = await p.evaluateHandle(() => document.getElementById(document.querySelector('label[aria-label="Change Sadia Rahman\'s photo"]').htmlFor));
await input.uploadFile(fixture("photo-1200x900.png"));
ok("admin changed a committee member's photo", await toast(p, /Photo updated/, 40000));
const sadia = (await sql(`select p.avatar_url, m.photo_url from profiles p join members m on m.id = p.id where p.id=$1`, [id(11)]))[0];
ok(`…stored under avatars/committee/ and on the ID card source (${sadia.avatar_url})`, /\/avatars\/committee\/[^/]+$/.test(sadia.avatar_url ?? "") && sadia.photo_url === sadia.avatar_url);
const pa = (await sql(`select actor_id, new_data from audit_log where action='profiles.photo' and target_id=$1`, [id(11)]))[0];
ok("…audit-logged (actor = admin, not self)", pa?.actor_id === id(2) && pa.new_data.by_self === false);

// ---------------------------------------------------------------- linking a name-only person with a photo
for (const f of ["committee/club-bare.png", "committee/club-mahin.png", "committee/club-mahin2.png", "google/mahin.png"]) await upload(f);
// Mahin has a Google photo; Nadia has none.
await sql(`update auth.users set raw_user_meta_data = $2 where id = $1`, [id(7), { full_name: "Mahin Hasan", picture: `${PUB}/google/mahin.png` }]);
ok("Google photo synced from the sign-in data", (await sql(`select avatar_url from profiles where id=$1`, [id(7)]))[0].avatar_url === `${PUB}/google/mahin.png`);
const person = async (n, name, photo) => {
  await sql(`insert into committee_people (id, full_name, photo_url) values ($1, $2, $3)`, [id(n), name, photo]);
  await sql(`insert into committee_terms (committee_person_id, position_id, term_label, start_date, end_date) select $1, id, '2024-25', '2024-07-01', '2025-06-30' from positions where name='Joint Secretary'`, [id(n)]);
};
await person(310, "Club Bare", `${PUB}/committee/club-bare.png`);
await person(311, "Club Mahin", `${PUB}/committee/club-mahin.png`);
const linkTo = async (pp, who, search) => {
  await go(pp, "/admin/committee");
  await pp.click(`button[aria-label="Link ${who} to an account"]`);
  await pp.waitForSelector("[role=dialog] input[role=combobox]", { timeout: 10000 });
  await pp.type("[role=dialog] input[role=combobox]", search);
  await pp.waitForSelector("[role=dialog] [role=listbox] button", { timeout: 15000 });
  await pp.click("[role=dialog] [role=listbox] button");
  await clickText(pp, "Link and move terms", "[role=dialog]");
};
await linkTo(p, "Club Bare", "Nadia");
ok("account without a photo: club photo applied", await toast(p, /Their club photo is now their profile photo/));
ok("…Nadia's avatar is the club photo, name-only record gone",
  (await sql(`select avatar_url from profiles where id=$1`, [id(3)]))[0].avatar_url === `${PUB}/committee/club-bare.png`
  && (await sql(`select count(*)::int n from committee_people where id=$1`, [id(310)]))[0].n === 0);
await linkTo(p, "Club Mahin", "Mahin");
ok("account with a photo: they'll be asked", await toast(p, /asked which one to keep the next time they sign in/));
const mp = (await sql(`select avatar_url, pending_avatar_url from profiles where id=$1`, [id(7)]))[0];
ok(`…photo kept, club photo pending (${JSON.stringify(mp)})`, mp.avatar_url === `${PUB}/google/mahin.png` && mp.pending_avatar_url === `${PUB}/committee/club-mahin.png`);
ok("…audit records the photo outcome", (await sql(`select new_data from audit_log where action='committee_people.link' and target_id=$1`, [id(311)]))[0].new_data.photo === "pending");

// Mahin's next visit: one-time prompt
let m = await page(7);
await go(m, "/");
await m.waitForSelector("[data-testid=photo-choice]", { timeout: 15000 });
ok("prompt: 'Which photo do you want to use?' with both photos", (await text(m, "[data-testid=photo-choice]")).includes("Which photo do you want to use?")
  && await m.waitForFunction(() => document.querySelectorAll("[data-testid=photo-choice] img").length === 2, { timeout: 15000 }).then(() => true, () => false));
await shot(m, "s13-photo-choice", false);
await clickText(m, "Use the club's photo", "[data-testid=photo-choice]");
ok("chose the club photo", await toast(m, /Now using the club's photo/));
const mm = (await sql(`select p.avatar_url, p.pending_avatar_url, m.photo_url from profiles p join members m on m.id = p.id where p.id=$1`, [id(7)]))[0];
ok(`…avatar + ID card source updated, nothing pending (${JSON.stringify(mm)})`, mm.avatar_url === `${PUB}/committee/club-mahin.png` && mm.photo_url === mm.avatar_url && mm.pending_avatar_url === null);
ok("…choice audit-logged", (await sql(`select new_data from audit_log where action='profiles.photo_choice' and target_id=$1`, [id(7)]))[0]?.new_data.choice === "club");
await go(m, "/");
await sleep(800);
ok("one-time: no prompt after choosing", !(await m.$("[data-testid=photo-choice]")));

// Keep mine -> the club photo is deleted from storage
await person(312, "Club Mahin Two", `${PUB}/committee/club-mahin2.png`);
await linkTo(p, "Club Mahin Two", "Mahin");
await toast(p, /asked which one to keep/);
await go(m, "/");
await m.waitForSelector("[data-testid=photo-choice]", { timeout: 15000 });
await clickText(m, "Keep mine", "[data-testid=photo-choice]");
ok("kept their photo", await toast(m, /Kept your photo/));
ok("…unused club photo deleted from storage", !(await files()).includes("avatars/committee/club-mahin2.png") && (await files()).includes("avatars/committee/club-mahin.png"));
ok("…avatar unchanged", (await sql(`select avatar_url from profiles where id=$1`, [id(7)]))[0].avatar_url === `${PUB}/committee/club-mahin.png`);

await done();
