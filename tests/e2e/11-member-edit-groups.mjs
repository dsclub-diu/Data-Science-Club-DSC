import { page, go, shot, text, ok, done, sql, id, sleep, typeIn } from "./lib.mjs";
const toast = async (p, re, ms = 20000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const click = async (p, label, scope = "body") => {
  const h = (await p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(l)) ?? null, scope, label)).asElement();
  if (!h) throw new Error("no button " + label); await h.click();
};
const hasBtn = (p, label) => p.evaluate((l) => [...document.querySelectorAll("button")].some((b) => b.textContent.trim().startsWith(l)), label);

// ---------- Step 1: admin edits details (GS = members.edit)
let p = await page(2); await go(p, "/admin/members?q=Mahin");
await p.click('button[aria-label="Actions for Mahin Hasan"]'); await sleep(300);
const item = (await p.evaluateHandle(() => [...document.querySelectorAll("[role=menuitem]")].find((x) => x.textContent.includes("Edit details")))).asElement();
await item.click(); await p.waitForSelector("#ed-sid");
ok("dialog prefilled", (await p.$eval("#ed-sid", (e) => e.value)) === "221-15-0007" && (await p.$eval("#ed-grad", (e) => e.value)).length === 7);
await typeIn(p, "#ed-batch", "62"); await typeIn(p, "#ed-dept", "Software Engineering");
await shot(p, "s11-edit-details-dark", false);
await click(p, "Save", "[role=dialog]"); ok("details saved toast", await toast(p, /Details saved \(status: active\)/));
const m7 = (await sql(`select batch, department from members where id=$1`, [id(7)]))[0];
ok("db updated", m7.batch === "62" && m7.department === "Software Engineering");
ok("audit entry by GS", (await sql(`select actor_id, new_data from audit_log where action='members.edit_details' order by id desc limit 1`))[0]?.actor_id === id(2));
await go(p, "/admin/members?q=Mahin"); ok("table shows new batch", (await text(p)).includes("Software Engineering · 62"));
// duplicate student id
await p.click('button[aria-label="Actions for Mahin Hasan"]'); await sleep(300);
await (await p.evaluateHandle(() => [...document.querySelectorAll("[role=menuitem]")].find((x) => x.textContent.includes("Edit details")))).asElement().click();
await p.waitForSelector("#ed-sid"); await typeIn(p, "#ed-sid", "221-15-0004");
await click(p, "Save", "[role=dialog]"); ok("duplicate student id refused", await toast(p, /belongs to another member/));
// own record
await go(p, "/admin/members?q=Rakib");
await p.click('button[aria-label="Actions for Rakib Hasan"]'); await sleep(300);
await (await p.evaluateHandle(() => [...document.querySelectorAll("[role=menuitem]")].find((x) => x.textContent.includes("Edit details")))).asElement().click();
await p.waitForSelector("#ed-batch"); await typeIn(p, "#ed-batch", "70");
await click(p, "Save", "[role=dialog]"); ok("own record refused", await toast(p, /your own membership record/));
// Treasurer (no members.edit) gets no actions column
let tr = await page(11); await go(tr, "/admin/members");
ok("treasurer has no Edit details", !(await tr.$('button[aria-label^="Actions for"]')));
await tr.browserContext().close();

// ---------- Step 2: groups
let m = await page(7); await go(m, "/dashboard/groups");
ok("empty state", (await text(m)).includes("No groups yet"));
await click(m, "Start a group");
await m.type("#g-code", "cse 311"); await m.type("#g-title", "Database Systems weekly sessions");
await m.type("#g-desc", "Saturdays 4 pm, room 701.\nWe go through past papers.");
await m.type("#g-discord", "https://evil.test/x");
await click(m, "Create group"); ok("bad discord rejected client-side", await toast(m, /Discord invite link/));
await typeIn(m, "#g-discord", "https://discord.gg/dsc311");
await click(m, "Create group"); ok("created", await toast(m, /Group created/));
await m.waitForFunction(() => /\/groups\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 20000 });
const gid = m.url().split("/").pop();
await sleep(500); let t = await text(m);
ok("detail: code + creator in roster + Discord", t.includes("CSE 311") && t.includes("Mahin Hasan (you)") && t.includes("Creator") && t.includes("Open Discord"));
ok("discord href", (await m.$eval('a[href^="https://discord.gg"]', (a) => a.href)) === "https://discord.gg/dsc311");
await shot(m, "s11-group-detail-dark");

let tre = await page(11, { scheme: "light" }); await go(tre, "/dashboard/groups");
t = await text(tre); ok("list card: count + creator", t.includes("1 member") && t.includes("started by Mahin Hasan"));
ok("active member (treasurer) can start a group", await hasBtn(tre, "Start a group"));
await click(tre, "Join"); ok("joined from list", await toast(tre, /Joined/));
await go(tre, `/dashboard/groups/${gid}`); t = await text(tre);
ok("member sees Discord + roster of 2", t.includes("Open Discord") && t.includes("Sadia Rahman (you)") && t.includes("2 members"));
ok("non-creator: no edit/delete", !(await hasBtn(tre, "Edit group")) && !(await hasBtn(tre, "Delete group")));
await shot(tre, "s11-group-detail-light");

let al = await page(8); await go(al, `/dashboard/groups/${gid}`); t = await text(al);
ok("alumni sees group, no join, no Discord", t.includes("Database Systems") && !(await hasBtn(al, "Join group")) && !t.includes("Open Discord") && t.includes("Only active members can join"));
let nm = await page(3); await go(nm, "/dashboard/groups");
ok(`non-member: no groups page (${nm.url()})`, new URL(nm.url()).pathname === "/");
const nf = async (pp, path) => { await go(pp, path); return (await text(pp, "body")).includes("Page not found"); }; // streamed (loading.tsx) -> not-found UI, 200 + noindex
await go(nm, `/dashboard/groups/${gid}`); ok(`non-member: no group detail (${nm.url()})`, new URL(nm.url()).pathname === "/");

// search + my groups
await go(tre, "/dashboard/groups?q=CSE+311"); ok("search by code", (await text(tre)).includes("Database Systems"));
await go(tre, "/dashboard/groups?q=STA"); ok("search miss", (await text(tre)).includes("No matches"));
await go(al, "/dashboard/groups?mine=1"); ok("alumni my-groups empty", (await text(al)).includes("No matches"));

// creator edits
await go(m, `/dashboard/groups/${gid}`); await click(m, "Edit group");
await typeIn(m, "#g-title", "Database Systems: past papers");
await click(m, "Save"); ok("creator edit saved", await toast(m, /Saved/));
await go(m, `/dashboard/groups/${gid}`); ok("title updated", (await text(m)).includes("Database Systems: past papers"));

// moderator hides; member loses it; unhide
let gs = await page(2); await go(gs, `/dashboard/groups/${gid}`);
await click(gs, "Hide"); ok("moderator hid", await toast(gs, /Hidden/));
ok("hidden -> not found for member", await nf(tre, `/dashboard/groups/${gid}`));
await go(m, `/dashboard/groups/${gid}`); ok("creator still sees hidden", (await text(m)).includes("Hidden by a moderator"));
await go(gs, `/dashboard/groups/${gid}`); await click(gs, "Unhide"); ok("unhidden", await toast(gs, /Visible to members again/));

// creator removes Sadia; Sadia rejoins then leaves
await go(m, `/dashboard/groups/${gid}`);
const removeBtn = async (pp) => (await pp.evaluateHandle(() => [...document.querySelectorAll("li")].find((li) => li.innerText.includes("Sadia Rahman"))?.querySelector("button") ?? null)).asElement();
await (await removeBtn(m)).click(); await sleep(200); await (await removeBtn(m)).click();
ok("creator removed member", await toast(m, /Removed from the group/));
ok("removal audited", (await sql(`select actor_id from audit_log where target_table='study_group_members' order by id desc limit 1`))[0]?.actor_id === id(7));
await go(tre, `/dashboard/groups/${gid}`); await click(tre, "Join group"); ok("rejoined", await toast(tre, /Joined/));
await go(tre, `/dashboard/groups/${gid}`); await click(tre, "Leave group"); await sleep(200); await click(tre, "Confirm leave");
ok("left", await toast(tre, /You left/));

// account menu links
await go(m, "/dashboard"); await m.click('button[aria-label="Account menu"]'); await sleep(300);
const items = await m.evaluate(() => [...document.querySelectorAll("[role=menuitem]")].map((x) => x.textContent.trim()).join("|"));
ok(`account menu links (${items})`, items.includes("Dashboard") && items.includes("Sign out") && !items.includes("Study groups"));

// creator deletes
await go(m, `/dashboard/groups/${gid}`); await click(m, "Delete group"); await sleep(200); await click(m, "Confirm delete group");
await m.waitForFunction(() => location.pathname === "/dashboard/groups", { timeout: 20000 });
// The URL changes before the list (behind its loading.tsx) has rendered: wait for it.
await m.waitForFunction(() => document.querySelector("main")?.innerText.includes("No groups yet"), { timeout: 15000 }).catch(() => {});
{ const t = await text(m); ok(`deleted -> back to list (${t.slice(0, 80)})`, t.includes("No groups yet")); }

// 375px both themes
for (const scheme of ["dark", "light"]) {
  await sql(`insert into study_groups (id, course_code, title, description, created_by) values ('11111111-1111-1111-1111-111111111111','MAT 211','Linear algebra for machine learning, a very long title that wraps','Long description '||repeat('words ', 60), $1) on conflict do nothing`, [id(7)]);
  for (const path of ["/dashboard/groups", "/dashboard/groups/11111111-1111-1111-1111-111111111111"]) {
    const pp = await page(7, { width: 375, height: 800, scheme });
    const s = await go(pp, path);
    const over = await pp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    ok(`${scheme} 375 ${path}: ${s}${over ? " OVERFLOW" : ""}`, s === 200 && !over);
    await shot(pp, `s11-375-${scheme}-${path.length > 8 ? "detail" : "list"}`);
    await pp.browserContext().close();
  }
}
await done();
