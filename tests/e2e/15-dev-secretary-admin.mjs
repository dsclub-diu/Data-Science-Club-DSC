// Regression: a non-super-admin Development Secretary whose position has every
// permission ticked can open /admin/members and sees Positions in the side nav.
import { page, go, ok, done, sql, id, text } from "./lib.mjs";

const MAHIN = id(7); // active member, not a super admin
await sql(`insert into position_permissions (position_id, permission_key)
           select p.id, k.key from positions p cross join permissions k where p.name = 'Development Secretary'
           on conflict do nothing`);
await sql(`insert into committee_terms (member_id, position_id, term_label, start_date)
           select $1, id, '2026', current_date - 1 from positions where name = 'Development Secretary'`, [MAHIN]);
ok("not a super admin", (await sql(`select is_super_admin from profiles where id=$1`, [MAHIN]))[0].is_super_admin === false);

const p = await page(7);
const status = await go(p, "/admin/members");
const body = await text(p, "body");
ok(`/admin/members opens (${status})`, status === 200 && new URL(p.url()).pathname === "/admin/members" && !body.includes("Something went wrong"));
ok("member list renders", (await p.$$("tbody tr")).length > 0);
const nav = await text(p, 'aside nav[aria-label="Dashboard"]');
ok(`side nav shows Positions (${nav})`, nav.includes("Positions"));
// Since 026 Settings needs settings.manage (not super admin), which this position has ticked; Super admins stays hidden.
ok("side nav shows Settings (settings.manage), not Super admins", nav.includes("Settings") && !nav.includes("Super admins"));
await done();
