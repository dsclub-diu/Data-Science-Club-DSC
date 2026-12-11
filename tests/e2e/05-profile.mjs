import { page, go, shot, text, ok, done, sql, id, sleep, MOCK, fixture } from "./lib.mjs";
let p = await page(2); // GS, committee member + member row
await go(p, "/dashboard/profile");
await shot(p, "s5-profile-dark");
const [chooser] = await Promise.all([p.waitForFileChooser(), p.click("button:has(svg.lucide-camera)")]);
await chooser.accept([fixture("photo-1200x900.png")]);
await p.waitForFunction(() => document.body.innerText.includes("Photo updated"), { timeout: 30000 });
const prof = (await sql(`select avatar_url from profiles where id=$1`, [id(2)]))[0];
const mem = (await sql(`select photo_url, card_fingerprint from members where id=$1`, [id(2)]))[0];
ok(`avatar url saved to profile + member (${prof.avatar_url})`, prof.avatar_url?.includes(`/avatars/${id(2)}/`) && mem.photo_url === prof.avatar_url);
const dims = await p.evaluate(async (u) => { const b = await (await fetch(u)).blob(); const bm = await createImageBitmap(b); return [bm.width, bm.height, b.type]; }, prof.avatar_url);
ok(`resized to 512 square (${dims})`, dims[0] === 512 && dims[1] === 512 && dims[2] === "image/jpeg");
// second upload removes the first
const [c2] = await Promise.all([p.waitForFileChooser(), p.click("button:has(svg.lucide-camera)")]);
await c2.accept([fixture("photo-1200x900.png")]);
await sleep(4000);
const files = (await (await fetch(`${MOCK}/__files`)).json()).filter((f) => f.startsWith(`avatars/${id(2)}/`));
ok(`old avatar cleaned up (${files.length} file)`, files.length === 1);
ok("card regenerated after photo change", (await sql(`select card_fingerprint from members where id=$1`, [id(2)]))[0].card_fingerprint !== mem.card_fingerprint);
// toggles: show email, hide batch; opt out
const sw = async (label) => (await p.evaluateHandle((l) => { const la = [...document.querySelectorAll("label")].find((x) => x.textContent.includes(l)); return document.getElementById(la.htmlFor); }, label)).click();
await sw("Email address"); await sw("Batch"); await sw("Stop club emails");
await p.click("form button[type=submit]");
await p.waitForFunction(() => document.body.innerText.includes("Profile saved"), { timeout: 20000 });
const pr = (await sql(`select show_email, show_batch, email_opt_out from profiles where id=$1`, [id(2)]))[0];
ok(`toggles saved ${JSON.stringify(pr)}`, pr.show_email && !pr.show_batch && pr.email_opt_out);
const cc = await (await fetch(`${MOCK}/rest/v1/rpc/current_committee`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
const gs = cc.find((r) => r.full_name === "Rakib Hasan");
ok(`public listing respects toggles (email ${gs.email}, batch ${gs.batch})`, gs.email === "gs@x.test" && gs.batch === null && gs.department === "CSE" && gs.phone === null);
// validation
const ph = await p.$('input[type=tel]'); await ph.click({ clickCount: 3 }); await ph.type("123");
await p.click("form button[type=submit]"); await sleep(600);
ok("bad phone blocked client-side", (await text(p)).includes("Bangladeshi mobile number"));
// non-member profile: no interests/link fields
p = await page(3, { scheme: "light" }); await go(p, "/dashboard/profile");
ok("non-member: no interests section", !(await text(p)).includes("Interests"));
await shot(p, "s5-profile-light-nonmember");
p = await page(2, { width: 375, height: 800 }); await go(p, "/dashboard/profile");
ok("profile no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s5-profile-375");
await done();
