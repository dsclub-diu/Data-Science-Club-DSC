// Event links, event photos, gallery blocks, Featured (migration 028).
// - an event's registration/website link shows as "Register" (upcoming) / "Event website" (past), new tab
// - photos uploaded in the admin event form show on the event page (lightbox) and in the event's /gallery block
// - a draft event's photos stay hidden; /gallery blocks and photos are ordered by date taken, newest first
// - Featured: someone granted the gallery permission (gallery.manage) adds a featured photo; without it,
//   the UI offers nothing and the API (RLS) refuses
import { MOCK, page, go, shot, text, ok, done, sql, id, sleep, ROOT, fixture } from "./lib.mjs";
const toast = async (p, re, ms = 60000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const setVal = (p, h, v) => h.evaluate((el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }, v);
const btnIn = async (scope, label) => (await scope.evaluateHandle((el, l) => [...el.querySelectorAll("button")].find((b) => b.textContent.trim() === l || b.getAttribute("aria-label") === l) ?? null, label)).asElement();
const IMG = ["hero-logo.png", "in-data-we-trust.png", "hero-end-sample.png"].map((f) => `${ROOT}/public/brand/${f}`);
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// ---------- setup: one upcoming + one past published event with links, one draft
await sql(`insert into events (slug, title, starts_at, ends_at, status, registration_url, location) values
  ('photo-day', 'Photo Day', '2027-02-10T04:00:00Z', '2027-02-10T08:00:00Z', 'published', 'https://example.org/register', 'Room 712'),
  ('hack-week', 'Hack Week', '2026-10-05T04:00:00Z', '2026-10-05T10:00:00Z', 'published', 'https://example.org/hack-week', 'DIU Smart City'),
  ('secret-shoot', 'Secret Shoot', '2026-11-20T04:00:00Z', '2026-11-20T06:00:00Z', 'draft', null, null)`);

// ---------- 1. link button
let v = await page(null);
await go(v, "/events/photo-day");
let link = await v.$eval("[data-testid=event-link]", (a) => ({ t: a.innerText.trim(), href: a.href, target: a.target, rel: a.rel })).catch(() => null);
ok(`upcoming: Register button, new tab, noopener (${JSON.stringify(link)})`, link && /^Register/.test(link.t) && link.href === "https://example.org/register" && link.target === "_blank" && link.rel.includes("noopener"));
await go(v, "/events/hack-week");
link = await v.$eval("[data-testid=event-link]", (a) => ({ t: a.innerText.trim(), href: a.href })).catch(() => null);
ok(`past: Event website button (${JSON.stringify(link)})`, link && /Event website/.test(link.t) && link.href === "https://example.org/hack-week");
await go(v, "/events");
ok("cards show a link icon when a link exists", await v.$$eval("[data-testid=card-link]", (s) => s.map((x) => x.closest("li").innerText).join("|")).then((t) => t.includes("Photo Day") && t.includes("Hack Week")));

// ---------- 2. photos from the admin event form (General Secretary: events.manage + gallery.manage)
const gs = await page(2);
const openEvent = async (title) => {
  await go(gs, "/admin/content?tab=events");
  const li = (await gs.evaluateHandle((t) => [...document.querySelectorAll("li")].find((l) => l.innerText.includes(t) && l.querySelector("button")) ?? null, title)).asElement();
  await (await btnIn(li, "Edit")).click();
  await gs.waitForSelector("[role=dialog] [data-testid=photo-input]", { timeout: 20000 });
};
await openEvent("Hack Week");
ok("form has the Registration / website link field", (await text(gs, "[role=dialog]")).includes("Registration / website link"));
await (await gs.$("[role=dialog] [data-testid=photo-input]")).uploadFile(IMG[0], IMG[1]);
ok("event photos uploaded", await toast(gs, /Added 2 photos/));
await gs.waitForFunction(() => document.querySelectorAll("[role=dialog] [data-testid=photo-item]").length === 2, { timeout: 30000 }).catch(() => {});
const hw = (await sql(`select id from events where slug='hack-week'`))[0].id;
const rows = await sql(`select image_url, taken_on::text d, alt from gallery_photos where event_id=$1 order by sort_order`, [hw]);
ok(`stored in the gallery bucket under events/hack-week, dated by the event (${rows.map((r) => r.d)})`, rows.length === 2 && rows.every((r) => /\/storage\/v1\/object\/public\/gallery\/events\/hack-week\//.test(r.image_url) && r.d === "2026-10-05"));
// caption + a later date on the second photo (it should then come first everywhere)
let items = await gs.$$("[role=dialog] [data-testid=photo-item]");
await setVal(gs, await items[1].$('input[aria-label="Caption"]'), "Final demos");
await setVal(gs, await items[1].$('input[aria-label="Taken on"]'), "2026-10-06");
await (await btnIn(items[1], "Save")).click();
ok("caption + date saved", await toast(gs, /Photo saved/));
ok("db: taken_on + caption", (await sql(`select count(*)::int n from gallery_photos where event_id=$1 and taken_on='2026-10-06' and caption='Final demos'`, [hw]))[0].n === 1);
const newest = (await sql(`select alt from gallery_photos where event_id=$1 and taken_on='2026-10-06'`, [hw]))[0].alt;
await shot(gs, "s17-event-form-photos-dark", false);
// a draft event's photo
await openEvent("Secret Shoot");
await (await gs.$("[role=dialog] [data-testid=photo-input]")).uploadFile(IMG[2]);
ok("draft event photo uploaded", await toast(gs, /Added 1 photo/));
// a general photo, newest of all (December): the General block comes first
await sql(`insert into gallery_photos (image_url, alt, taken_on, width, height) select image_url, 'December meetup', '2026-12-05', 1200, 900 from gallery_photos where event_id=$1 limit 1`, [hw]);

// ---------- 3. event page: Photos section + lightbox
for (const [scheme, width] of [["dark", 1440], ["light", 375]]) {
  const e = await page(null, { scheme, width, height: 900 }); const tag = `${scheme}-${width}`;
  await go(e, "/events/hack-week");
  const alts = await e.$$eval("[data-testid=event-photos] [data-testid=photo-grid] img", (is) => is.map((i) => i.alt));
  ok(`${tag} event page: 2 photos, newest date first (${alts.join(" | ")})`, alts.length === 2 && alts[0] === newest);
  ok(`${tag} event page: "View in gallery" -> /gallery/hack-week`, await e.$eval("[data-testid=event-photos]", (s) => [...s.querySelectorAll("a")].some((a) => a.getAttribute("href") === "/gallery/hack-week")));
  ok(`${tag} event page: no horizontal overflow`, await noOverflow(e));
  await e.$eval("[data-testid=event-photos]", (s) => s.scrollIntoView()); await sleep(300);
  await shot(e, `s17-event-photos-${tag}`, false);
  if (width > 640) {
    await (await e.$("[data-testid=event-photos] [data-testid=photo-grid] button")).click();
    await e.waitForSelector("dialog[open]", { timeout: 10000 });
    ok("lightbox opens on photo 1, shows its caption", /1 \/ 2/.test(await text(e, "dialog[open]")) && (await text(e, "dialog[open]")).includes("Final demos"));
    await e.keyboard.press("ArrowRight"); await sleep(200);
    ok("lightbox: next photo", /2 \/ 2/.test(await text(e, "dialog[open]")));
    await e.keyboard.press("Escape"); await sleep(300);
    ok("lightbox: Esc closes", !(await e.$("dialog[open]")));
  }
  await e.browserContext().close();
}
// (a fresh tab for every revisit: re-opening a static page already in a tab's history restores it from
// Chrome's back/forward cache, whose stalled RSC prefetches keep networkidle0 from ever firing)
v = await page(null); await go(v, "/events/photo-day");
ok("event without photos: no Photos section", !(await v.$("[data-testid=event-photos]")));

// ---------- 4. /gallery blocks, date order, draft hidden
for (const [scheme, width] of [["light", 1440], ["dark", 375]]) {
  const g = await page(null, { scheme, width, height: 900 }); const tag = `${scheme}-${width}`;
  await go(g, "/gallery");
  const blocks = await g.$$eval("[data-testid=gallery-block]", (bs) => bs.map((b) => ({ href: b.getAttribute("href"), t: b.innerText.replace(/\s+/g, " ") })));
  ok(`${tag} blocks newest first: General (Dec) then Hack Week (Oct) (${blocks.map((b) => b.href).join(", ")})`,
    blocks[0]?.href === "/gallery/general" && blocks[0].t.includes("December 2026") && blocks.findIndex((b) => b.href === "/gallery/hack-week") === 1);
  const hb = blocks.find((b) => b.href === "/gallery/hack-week");
  ok(`${tag} event block: title, month + year, count (${hb?.t})`, hb && hb.t.includes("Hack Week") && hb.t.includes("October 2026") && hb.t.includes("2 photos"));
  ok(`${tag} draft event's photos hidden`, !blocks.some((b) => b.href === "/gallery/secret-shoot") && !(await text(g, "main")).includes("Secret Shoot"));
  ok(`${tag} /gallery: no horizontal overflow`, await noOverflow(g));
  await shot(g, `s17-gallery-${tag}`);
  await g.browserContext().close();
}
v = await page(null); await go(v, "/gallery/hack-week");
ok("block page: photos newest first", (await v.$$eval("[data-testid=photo-grid] img", (is) => is.map((i) => i.alt)))[0] === newest);
ok("block page: link back to the event", (await v.$eval("[data-testid=block-event-link]", (a) => a.getAttribute("href"))) === "/events/hack-week");
// (status is 200: the route's loading.tsx starts streaming before notFound(); the content is the 404 page)
{ const d = await page(null); const st = await go(d, "/gallery/secret-shoot"); const body = await text(d, "body");
  ok(`draft event block not found (${st}: ${body.slice(0, 80)})`, /Page not found/.test(body) && !body.includes("Secret Shoot")); }
ok("one set of rows: no duplicate uploads", (await sql(`select count(*)::int n from gallery_photos`))[0].n === 4);
// deleting a photo removes it from both places
const extra = (await sql(`select id from gallery_photos where alt='December meetup'`))[0].id;
await sql(`delete from gallery_photos where id=$1`, [extra]);
v = await page(null); await go(v, "/gallery"); ok("deleted photo's block is gone", !(await v.$$eval("[data-testid=gallery-block]", (bs) => bs.map((b) => b.getAttribute("href")))).includes("/gallery/general"));

// ---------- 5. Featured + permission
const PR = 10, MEMBER = 7;
const restAs = async (n, method, path, body) => {
  const s = await (await fetch(`${MOCK}/__session?uid=${id(n)}`)).json();
  const r = await fetch(`${MOCK}/rest/v1/${path}`, { method, headers: { apikey: "test-publishable", Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json", Prefer: "return=representation" }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const pr = await page(PR);
await go(pr, "/admin/content?tab=gallery");
ok("PR (no gallery.manage): no Gallery tab, no uploader", !(await text(pr, "main")).includes("Featured") && !(await pr.$("[data-testid=photo-input]")));
let r = await restAs(PR, "POST", "gallery_photos", { image_url: "https://x.test/a.jpg", alt: "x", featured_order: 1 });
ok(`PR: API insert refused by RLS (${r.status})`, r.status >= 400 && (await sql(`select count(*)::int n from gallery_photos where alt='x'`))[0].n === 0);
r = await restAs(PR, "PATCH", `gallery_photos?id=eq.${(await sql(`select id from gallery_photos limit 1`))[0].id}`, { featured_order: 1 });
ok(`PR: API feature refused (${r.status}, ${JSON.stringify(r.body)?.slice(0, 60)})`, (await sql(`select count(*)::int n from gallery_photos where featured_order is not null`))[0].n === 0);
const mem = await page(MEMBER);
await go(mem, "/admin/content?tab=gallery&view=featured");
ok("member: /admin/content turned away", !mem.url().includes("/admin/content") && !(await mem.$("[data-testid=photo-input]")));
r = await restAs(MEMBER, "POST", "gallery_photos", { image_url: "https://x.test/m.jpg", alt: "m" });
ok(`member: API insert refused by RLS (${r.status})`, r.status >= 400);

// a super admin grants the gallery permission to the PR Secretary position (what /admin/positions does)
await sql(`insert into position_permissions (position_id, permission_key) select id, 'gallery.manage' from positions where name='Public Relations Secretary'`);
await go(pr, "/admin/content?tab=gallery&view=featured");
ok("PR (granted): Featured panel", (await text(pr, "main")).includes("Featured") && !!(await pr.$("[data-testid=photo-input]")));
await (await pr.$("[data-testid=photo-input]")).uploadFile(fixture("photo-1200x900.png"));
ok("PR uploads a featured photo", await toast(pr, /Added 1 photo/));
const fp = (await sql(`select album_id, event_id, featured_order from gallery_photos where featured_order is not null`));
ok("db: featured general photo", fp.length === 1 && fp[0].album_id === null && fp[0].event_id === null);
// feature an existing event photo (star) from the event form
await openEvent("Hack Week");
await (await btnIn(await gs.$("[role=dialog] [data-testid=photo-item]"), "Add to Featured")).click();
ok("event photo added to Featured", await toast(gs, /Added to Featured/));
ok("db: 2 featured, in order", (await sql(`select count(*)::int n from gallery_photos where featured_order is not null`))[0].n === 2);
for (const [scheme, width] of [["dark", 1440], ["light", 375]]) {
  const g = await page(null, { scheme, width, height: 900 });
  await go(g, "/gallery");
  ok(`${scheme}-${width} /gallery Featured section on top with 2 photos`, (await g.$$("[data-testid=featured] img")).length === 2 &&
    await g.evaluate(() => document.querySelector("[data-testid=featured]").compareDocumentPosition(document.querySelector("[data-testid=gallery-block]")) & Node.DOCUMENT_POSITION_FOLLOWING));
  await shot(g, `s17-gallery-featured-${scheme}-${width}`, false);
  await g.browserContext().close();
}
// unfeature
const pr2 = await page(PR); await go(pr2, "/admin/content?tab=gallery&view=featured");
await (await btnIn(await pr2.$("[data-testid=photo-item]"), "Remove from Featured")).click();
ok("unfeatured", await toast(pr2, /Removed from Featured/));
ok("db: 1 featured left", (await sql(`select count(*)::int n from gallery_photos where featured_order is not null`))[0].n === 1);
await done();
