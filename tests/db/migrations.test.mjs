import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
// Usage: node tests/db/migrations.test.mjs [migrations dir]   (npm run test:db)
// Applies every migration to an in-memory PGlite with a stub Supabase auth/storage/vault/pg_net,
// then checks RLS, triggers and functions as different users.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const dir = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations");
const db = new PGlite();
// Minimal Supabase auth stand-in
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Like current Supabase projects: no automatic grants on new public objects. Migrations grant what each role needs (019: service_role).
-- Minimal Supabase storage stand-in
create schema storage; grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid default auth.uid());
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated;
`);
// Minimal Vault + pg_net stand-ins (migration 016)
await db.exec(`
create schema vault; create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema net; create table net.calls (id bigserial primary key, url text, body jsonb, headers jsonb, timeout_milliseconds int);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.calls (url, body, headers, timeout_milliseconds) values (url, body, headers, timeout_milliseconds) returning id $$;
`);
// Migrations that drop old tables are applied last, after the tests that cover those tables.
const LATE = /drop_membership_applications/;
for (const f of readdirSync(dir).sort().filter((f) => !LATE.test(f))) { await db.exec(readFileSync(`${dir}/${f}`, "utf8")); console.log("applied", f); }

const q = async (sql, params) => (await db.query(sql, params)).rows;
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) pass++; else fail++; console.log(cond ? "PASS" : "FAIL", name); };
const throws = async (name, fn, re) => { try { await fn(); ok(name + " (expected error)", false); } catch (e) { ok(`${name} -> ${e.message}`, !re || re.test(e.message)); } };
const as = async (uid, fn) => {
  await db.exec(`set role ${uid ? "authenticated" : "anon"}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
  try { return await fn(); } finally { await db.exec("reset role"); await db.query(`select set_config('request.jwt.claim.sub','',false)`); }
};

const users = {};
for (const n of ["alice","bob","carol","dave","erin","sam"])
  users[n] = (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [`${n}@x.test`, { full_name: n }]))[0].id;
const { alice: a, bob: b, carol: c, dave: d, erin: e, sam } = users;
const pos = Object.fromEntries((await q(`select name, id from positions`)).map(r => [r.name, r.id]));
const term = (m, p, extra = "") => q(`insert into committee_terms (member_id, position_id, term_label${extra ? ", start_date, end_date" : ""}) values ($1,$2,'2026-27'${extra}) returning id`, [m, pos[p]]);
const permsOf = async (name) => (await q(`select array_agg(permission_key order by permission_key) k from position_permissions pp join positions p on p.id=pp.position_id where p.name=$1`, [name]))[0].k ?? [];

// --- Seed shape
const expected = {
  1: ["President"], 2: ["Vice President"], 3: ["General Secretary","Treasurer"], 4: ["Joint Secretary"],
  5: ["International Relations Secretary","Student Welfare Secretary","Women Student Welfare Secretary","Office & Organization Secretary","AI & Automation Secretary","Public Relations Secretary","Cultural Secretary"],
  6: ["Development Secretary","Program & Organizing Secretary","HR Secretary","Creative Designer Secretary","Research Secretary","Industrial Secretary","Media & Press Secretary","Sports Secretary"],
};
const rows = await q(`select name, tier, max_holders from positions order by sort_order`);
ok("exactly 20 positions", rows.length === 20);
ok("names + tiers match spec", Object.entries(expected).every(([t, names]) => names.every(n => rows.find(r => r.name === n)?.tier === +t)));
ok("max_holders: President=1, all others NULL", rows.every(r => r.name === "President" ? r.max_holders === 1 : r.max_holders === null));
ok("Treasurer equal_to General Secretary", (await q(`select e.name from positions p join positions e on e.id=p.equal_to_position_id where p.name='Treasurer'`))[0]?.name === "General Secretary");
ok("only Treasurer has equal_to", (await q(`select count(*)::int n from positions where equal_to_position_id is not null`))[0].n === 1);
ok("18 permissions (17 + settings.manage, 026)", (await q(`select count(*)::int n from permissions`))[0].n === 18);
const ALL_BUT_PM = ["announcements.moderate","announcements.post","audit.view","committee.manage","events.manage","gallery.manage","groups.create","groups.manage","members.approve","members.edit","members.export","members.view","messages.send_all","messages.send_segment","resources.moderate","resources.post"];
const S = (...k) => k.sort();
const spec = {
  "President": ALL_BUT_PM, "Vice President": ALL_BUT_PM, "General Secretary": ALL_BUT_PM,
  "Joint Secretary": S("members.view","members.approve","announcements.post","messages.send_segment","resources.post","events.manage","gallery.manage"),
  "Office & Organization Secretary": S("members.view","members.approve","announcements.post","messages.send_segment","resources.post","events.manage","gallery.manage"),
  "HR Secretary": S("members.view","members.approve","announcements.post","messages.send_segment","resources.post","events.manage","gallery.manage"),
  "Treasurer": S("members.view","members.export","announcements.post","resources.post","settings.manage"),
  "Public Relations Secretary": S("announcements.post","announcements.moderate","messages.send_segment","resources.post"),
  "Media & Press Secretary": S("announcements.post","announcements.moderate","messages.send_segment","resources.post","gallery.manage"),
  "Development Secretary": S("resources.post","resources.moderate","groups.create","groups.manage","announcements.post"),
  "AI & Automation Secretary": S("resources.post","resources.moderate","groups.create","groups.manage","announcements.post"),
  "Research Secretary": S("resources.post","resources.moderate","groups.create","groups.manage","announcements.post"),
  "Program & Organizing Secretary": S("announcements.post","events.manage","gallery.manage","messages.send_segment","resources.post"),
  "Cultural Secretary": S("announcements.post","events.manage","gallery.manage","messages.send_segment","resources.post"),
  "Sports Secretary": S("announcements.post","events.manage","gallery.manage","messages.send_segment","resources.post"),
  "International Relations Secretary": S("announcements.post","resources.post","messages.send_segment"),
  "Industrial Secretary": S("announcements.post","resources.post","messages.send_segment"),
  "Student Welfare Secretary": S("members.view","announcements.post","messages.send_segment","resources.post"),
  "Women Student Welfare Secretary": S("members.view","announcements.post","messages.send_segment","resources.post"),
  "Creative Designer Secretary": S("announcements.post","gallery.manage","resources.post"),
};
for (const [name, keys] of Object.entries(spec)) {
  const got = await permsOf(name);
  ok(`perms: ${name} (${got.length})`, JSON.stringify(got) === JSON.stringify(keys));
}
ok("nobody seeded with positions.manage", (await q(`select count(*)::int n from position_permissions where permission_key='positions.manage'`))[0].n === 0);
ok("profile auto-created w/ name", (await q(`select full_name from profiles where id=$1`, [a]))[0].full_name === "alice");
ok("role column dropped", (await q(`select 1 from information_schema.columns where table_name='profiles' and column_name='role'`)).length === 0);

// --- Holder limits (as service role / superuser)
await term(a, "President");
await throws("second active President blocked", () => term(b, "President"), /already has 1/);
await term(b, "President", ",'2024-01-01','2024-12-31'");
ok("past (non-overlapping) President term allowed", true);
await throws("future overlapping President blocked", () => term(c, "President", ",'2027-06-01',null"), /already has/);
await throws("President max_holders can't be raised", () => q(`update positions set max_holders=2 where name='President'`), /president_single_holder/);
await term(c, "General Secretary"); await term(sam, "General Secretary");
ok("two General Secretaries allowed (unlimited)", true);

// --- has_permission
const has = (u, k) => as(u, async () => (await q(`select has_permission($1) v`, [k]))[0].v);
ok("President has committee.manage", await has(a, "committee.manage"));
ok("President lacks positions.manage", !(await has(a, "positions.manage")));
ok("past President has nothing", !(await has(b, "members.view")));
ok("anon has nothing", !(await has(null, "members.view")));
ok("my_access for President lists 16", (await as(a, async () => (await q(`select my_access() v`))[0].v)).permissions.length === 16);

// --- Profiles RLS
ok("bob sees only own profile", await as(b, async () => (await q(`select id from profiles`)).length === 1));
ok("alice (members.view) sees all", await as(a, async () => (await q(`select id from profiles`)).length === 6));
await throws("bob can't make himself super admin", () => as(b, () => q(`update profiles set is_super_admin=true where id=$1`, [b])), /permission denied/);
ok("bob can edit own name", await as(b, async () => (await q(`update profiles set full_name='Bobby' where id=$1 returning id`, [b])).length === 1));
ok("bob can't edit carol", await as(b, async () => (await q(`update profiles set full_name='x' where id=$1 returning id`, [c])).length === 0));

// --- Anti-escalation: carol = General Secretary (committee.manage)
const asC = (sql, p) => as(c, () => q(sql, p));
ok("GS can assign Treasurer to dave", (await asC(`insert into committee_terms (member_id, position_id, term_label) values ($1,$2,'2026-27') returning id`, [d, pos.Treasurer])).length === 1);
await throws("GS can't assign herself", () => asC(`insert into committee_terms (member_id, position_id, term_label) values ($1,$2,'x')`, [c, pos["Sports Secretary"]]), /row-level security/);
await throws("GS can't assign Vice President (tier 2)", () => asC(`insert into committee_terms (member_id, position_id, term_label) values ($1,$2,'x')`, [e, pos["Vice President"]]), /row-level security/);
await throws("GS can't assign President (tier 1)", () => asC(`insert into committee_terms (member_id, position_id, term_label, start_date, end_date) values ($1,$2,'x','2020-01-01','2020-12-31')`, [e, pos.President]), /row-level security/);
ok("GS can't edit her own term", (await asC(`update committee_terms set end_date=null, term_label='mine' where member_id=$1 returning id`, [c])).length === 0);
ok("GS can't end/edit President's term", (await asC(`update committee_terms set end_date=current_date where position_id=$1 returning id`, [pos.President])).length === 0);
ok("GS can't delete President's term", (await asC(`delete from committee_terms where position_id=$1 returning id`, [pos.President])).length === 0);
await throws("GS can't move dave's term onto herself", () => asC(`update committee_terms set member_id=$1 where member_id=$2`, [c, d]), /row-level security/);
await throws("GS can't promote dave's term to VP", () => asC(`update committee_terms set position_id=$1 where member_id=$2`, [pos["Vice President"], d]), /row-level security/);
ok("GS can edit dave's Treasurer term", (await asC(`update committee_terms set term_label='2026-27b' where member_id=$1 returning id`, [d])).length === 1);
await throws("GS can't grant permissions to positions", () => asC(`insert into position_permissions values ($1,'positions.manage')`, [pos["General Secretary"]]), /row-level security/);
await throws("dave (Treasurer) can't assign terms", () => as(d, () => q(`insert into committee_terms (member_id, position_id, term_label) values ($1,$2,'x')`, [e, pos["Sports Secretary"]])), /row-level security/);

// --- Super admin (sam is also GS)
await q(`update profiles set is_super_admin=true where id=$1`, [sam]);
const asS = (sql, p) => as(sam, () => q(sql, p));
ok("SA can assign VP", (await asS(`insert into committee_terms (member_id, position_id, term_label) values ($1,$2,'2026-27') returning id`, [e, pos["Vice President"]])).length === 1);
ok("SA can assign self", (await asS(`insert into committee_terms (member_id, position_id, term_label) values ($1,$2,'2026-27') returning id`, [sam, pos["Sports Secretary"]])).length === 1);
ok("SA can edit position_permissions", (await asS(`insert into position_permissions values ($1,'positions.manage') returning position_id`, [pos["Vice President"]])).length === 1);
ok("SA can delete position_permissions", (await asS(`delete from position_permissions where position_id=$1 and permission_key='positions.manage' returning position_id`, [pos["Vice President"]])).length === 1);

// positions.manage holder (non-SA) can't touch tier 1-2 positions
await q(`insert into position_permissions values ($1,'positions.manage')`, [pos.Treasurer]);
ok("positions.manage can edit tier-6 position", (await as(d, () => q(`update positions set sort_order=201 where name='Sports Secretary' returning id`))).length === 1);
ok("positions.manage can't edit President", (await as(d, () => q(`update positions set active=false where name='President' returning id`))).length === 0);
await throws("positions.manage can't promote a position to tier 2", () => as(d, () => q(`update positions set tier=2 where name='Treasurer'`)), /row-level security/);
await throws("positions.manage can't edit position_permissions", () => as(d, () => q(`insert into position_permissions values ($1,'audit.view')`, [pos.Treasurer])), /row-level security/);
await q(`delete from position_permissions where position_id=$1 and permission_key='positions.manage'`, [pos.Treasurer]);

// --- Public reads
ok("anon sees 20 active positions", await as(null, async () => (await q(`select id from positions`)).length === 20));
ok("anon sees only current terms", await as(null, async () => (await q(`select id from committee_terms where end_date is not null and end_date < current_date`)).length === 0));
await throws("anon can't read profiles", () => as(null, () => q(`select * from profiles`)), /permission denied/);

// --- Audit log
const logs = await asS(`select action from audit_log`);
ok(`audit captured changes (${logs.length})`, logs.some(l => l.action === "committee_terms.insert") && logs.some(l => l.action === "profiles.update") && logs.some(l => l.action === "position_permissions.delete"));
ok("bob can't read audit log", await as(b, async () => (await q(`select * from audit_log`)).length === 0));
await throws("audit_log update blocked (even superuser)", () => q(`update audit_log set action='x'`), /append-only/);
await throws("audit_log delete blocked (even superuser)", () => q(`delete from audit_log`), /append-only/);
await throws("audit_log direct insert blocked for users", () => asS(`insert into audit_log (action) values ('fake')`), /permission denied/);
await throws("log_audit not callable by users", () => asS(`select log_audit('fake')`), /permission denied/);

// --- current_committee() (migration 003)
await q(`update profiles set department='CSE', batch='61', phone='01700000000', student_id='S-1' where id=$1`, [a]);
const cc = await as(null, () => q(`select * from current_committee()`));
ok(`anon can call current_committee (${cc.length} rows)`, cc.length > 0);
ok("current President listed with dept/batch", cc.some(r => r.position_name === "President" && r.full_name === "alice" && r.department === "CSE" && r.batch === "61"));
ok("past President (bob) not listed", !cc.some(r => r.position_name === "President" && r.full_name === "Bobby"));
ok("no private data exposed by default (email/phone null unless opted in; no student_id/member_id/super-admin)", cc.every(r => r.email === null && r.phone === null && r.linkedin === null && !("student_id" in r) && !("member_id" in r) && !("is_super_admin" in r)));
ok("ordered by tier then sort_order", cc.every((r, i) => i === 0 || cc[i-1].tier < r.tier || (cc[i-1].tier === r.tier && cc[i-1].sort_order <= r.sort_order)));
ok("signed-in non-member sees same list", (await as(b, () => q(`select count(*)::int n from current_committee()`)))[0].n === cc.length);
await q(`update positions set active=false where name='Sports Secretary'`);
ok("inactive position hidden from committee", !(await as(null, () => q(`select position_name from current_committee()`))).some(r => r.position_name === "Sports Secretary"));
await q(`update positions set active=true where name='Sports Secretary'`);

// --- events (migration 004); alice = President (has events.manage), bob = no position
const ev = (slug, status, startOffsetDays, extra = {}) => ({
  slug, title: `Event ${slug}`, status,
  starts_at: new Date(Date.now() + startOffsetDays * 864e5).toISOString(),
  ends_at: new Date(Date.now() + startOffsetDays * 864e5 + 2 * 36e5).toISOString(), ...extra });
const insEv = (u, e) => as(u, () => q(`insert into events (slug,title,status,starts_at,ends_at,registration_url) values ($1,$2,$3,$4,$5,$6) returning id, created_by`,
  [e.slug, e.title, e.status, e.starts_at, e.ends_at, e.registration_url ?? null]));
const created = await insEv(a, ev("intro-to-pandas", "published", 3));
ok("manager can create event; created_by = auth.uid()", created.length === 1 && created[0].created_by === a);
await insEv(a, ev("kaggle-night", "draft", 5));
await insEv(a, ev("old-meetup", "published", -30));
await insEv(a, ev("rained-out", "cancelled", 1));
await throws("non-manager can't create event", () => insEv(b, ev("hack", "published", 1)), /row-level security/);
await throws("bad slug rejected", () => insEv(a, ev("Bad Slug!", "draft", 1)), /check/);
await throws("javascript: URL rejected", () => insEv(a, ev("x-url", "draft", 1, { registration_url: "javascript:alert(1)" })), /check/);
await throws("ends before start rejected", () => as(a, () => q(`insert into events (slug,title,starts_at,ends_at) values ('backwards','B',now(),now()-interval '1 hour')`)), /check/);
await throws("created_by not client-writable", () => as(a, () => q(`insert into events (slug,title,starts_at,ends_at,created_by) values ('spoof','S',now(),now(),$1)`, [b])), /permission denied/);
const anonEv = (await as(null, () => q(`select slug from events order by slug`))).map(r => r.slug);
ok(`anon sees published + cancelled, not drafts (${anonEv})`, anonEv.join() === "intro-to-pandas,old-meetup,rained-out");
ok("non-manager sees no drafts either", !(await as(b, () => q(`select slug from events`))).some(r => r.slug === "kaggle-night"));
ok("manager sees drafts", (await as(a, () => q(`select slug from events`))).some(r => r.slug === "kaggle-night"));
ok("non-manager can't update", (await as(b, () => q(`update events set title='x' returning id`))).length === 0);
ok("non-manager can't delete", (await as(b, () => q(`delete from events returning id`))).length === 0);
ok("manager can publish draft", (await as(a, () => q(`update events set status='published' where slug='kaggle-night' returning id`))).length === 1);
ok("event changes audited", (await q(`select count(*)::int n from audit_log where action like 'events.%'`))[0].n >= 5);

// --- gallery (migration 005); alice = President (gallery.manage), bob = none, erin = Media & Press
await term(e, "Media & Press Secretary");
ok("Media & Press has gallery.manage", await has(e, "gallery.manage"));
ok("Treasurer lacks gallery.manage", !(await has(d, "gallery.manage")));
const insAlbum = (u, slug, status, eventSlug = null) => as(u, () => q(
  `insert into gallery_albums (slug, title, status, taken_on, event_id) values ($1, $2, $3, '2026-11-01', (select id from events where slug=$4)) returning id, created_by`,
  [slug, `Album ${slug}`, status, eventSlug]));
const pub = await insAlbum(e, "orientation", "published", "old-meetup");
ok("Media & Press can create album; created_by = auth.uid()", pub[0].created_by === e);
const draftAlbum = (await insAlbum(a, "secret-draft", "draft"))[0].id;
const linkedToDraftEvent = (await insAlbum(a, "linked-draft-event", "published"))[0].id;
await q(`update gallery_albums set event_id=(select id from events where slug='kaggle-night') where id=$1`, [linkedToDraftEvent]);
await q(`update events set status='draft' where slug='kaggle-night'`);
await throws("non-manager can't create album", () => insAlbum(b, "nope", "published"), /row-level security/);
await throws("album bad slug rejected", () => insAlbum(a, "Bad Slug", "draft"), /check/);
const insPhoto = (u, album, url, extra = {}) => as(u, () => q(
  `insert into gallery_photos (album_id, image_url, alt, sort_order, width, height) values ($1,$2,$3,$4,$5,$6) returning id`,
  [album, url, extra.alt ?? "Students at a workshop", extra.sort ?? 0, extra.w ?? null, extra.h ?? null]));
await insPhoto(e, pub[0].id, "https://img.test/2.jpg", { sort: 2, w: 800, h: 600 });
await insPhoto(e, pub[0].id, "https://img.test/1.jpg", { sort: 1, w: 600, h: 900 });
await insPhoto(a, draftAlbum, "https://img.test/secret.jpg");
await throws("non-manager can't add photo", () => insPhoto(b, pub[0].id, "https://img.test/x.jpg"), /row-level security/);
await throws("photo javascript: URL rejected", () => insPhoto(a, pub[0].id, "javascript:alert(1)"), /check/);
await throws("photo blank alt rejected", () => insPhoto(a, pub[0].id, "https://img.test/x.jpg", { alt: "  " }), /check/);
await throws("photo width without height rejected", () => as(a, () => q(`insert into gallery_photos (album_id,image_url,alt,width) values ($1,'https://img.test/x.jpg','x',100)`, [pub[0].id])), /check/);
await throws("photo created_by not client-writable", () => as(a, () => q(`insert into gallery_photos (album_id,image_url,alt,created_by) values ($1,'https://img.test/x.jpg','x',$2)`, [pub[0].id, b])), /permission denied/);
const anonAlbums = (await as(null, () => q(`select slug from gallery_albums order by slug`))).map(r => r.slug);
ok(`anon sees only published albums (${anonAlbums})`, anonAlbums.join() === "linked-draft-event,orientation");
ok("anon can't see photos of draft album", (await as(null, () => q(`select image_url from gallery_photos`))).every(r => r.image_url !== "https://img.test/secret.jpg"));
ok("anon sees published album photos", (await as(null, () => q(`select id from gallery_photos`))).length === 2);
ok("manager sees draft album photos", (await as(e, () => q(`select id from gallery_photos`))).length === 3);
const cards = await as(null, () => q(`select * from gallery_album_cards order by slug`));
const oc = cards.find(r => r.slug === "orientation");
ok("cards: cover is lowest sort_order photo", oc?.cover_url === "https://img.test/1.jpg" && oc.cover_width === 600 && oc.cover_height === 900);
ok("cards: photo_count respects RLS", oc?.photo_count === 2);
ok("cards: public event linked", oc?.event_slug === "old-meetup" && oc?.event_title === "Event old-meetup");
ok("cards: draft event not exposed", cards.find(r => r.slug === "linked-draft-event")?.event_slug === null);
ok("cards: draft album hidden from anon (view is security invoker)", !cards.some(r => r.slug === "secret-draft"));
ok("cards: manager sees draft album card", (await as(e, () => q(`select slug from gallery_album_cards`))).some(r => r.slug === "secret-draft"));
ok("non-manager can't update album", (await as(b, () => q(`update gallery_albums set title='x' returning id`))).length === 0);
ok("non-manager can't delete photo", (await as(b, () => q(`delete from gallery_photos returning id`))).length === 0);
ok("gallery changes audited", (await q(`select count(*)::int n from audit_log where action like 'gallery_%'`))[0].n >= 5);
// storage bucket
const bucket = (await q(`select * from storage.buckets where id='gallery'`))[0];
ok("gallery bucket public, 10MB, images only", bucket?.public === true && +bucket.file_size_limit === 10485760 && bucket.allowed_mime_types.includes("image/webp") && !bucket.allowed_mime_types.includes("image/svg+xml"));
ok("manager can upload to gallery bucket", (await as(e, () => q(`insert into storage.objects (bucket_id, name) values ('gallery','a/1.jpg') returning id`))).length === 1);
await throws("non-manager can't upload to gallery bucket", () => as(b, () => q(`insert into storage.objects (bucket_id, name) values ('gallery','a/2.jpg')`)), /row-level security/);
await throws("anon can't upload", () => as(null, () => q(`insert into storage.objects (bucket_id, name) values ('gallery','a/3.jpg')`)), /row-level security/);
ok("non-manager can't delete uploads", (await as(b, () => q(`delete from storage.objects where bucket_id='gallery' returning id`))).length === 0);
await q(`delete from gallery_albums where slug='orientation'`);
ok("deleting album cascades photos", (await q(`select count(*)::int n from gallery_photos where image_url like 'https://img.test/%.jpg' and image_url <> 'https://img.test/secret.jpg'`))[0].n === 0);

// --- membership (migration 006). bob: no position; dave: Treasurer (members.view only);
// carol: General Secretary (members.approve); erin: Media & Press.
const apply = (u, extra = {}) => as(u, () => q(
  `insert into membership_applications (motivation, interests, accepted_rules) values ($1, $2, $3) returning id, member_id, status`,
  [extra.motivation ?? "I want to learn machine learning with friends.", extra.interests ?? ["machine-learning", "nlp"], extra.accepted ?? true]));
const users2 = {};
for (const n of ["fay", "gus", "hal"]) users2[n] = (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [`${n}@x.test`, { full_name: n }]))[0].id;
const { fay, gus, hal } = users2;
const appF = (await apply(fay))[0];
ok("anyone signed in can apply; member_id = self, pending", appF.member_id === fay && appF.status === "pending");
await throws("second open application blocked", () => apply(fay), /duplicate key|one_open/);
await throws("anon can't apply", () => apply(null), /permission denied/);
await throws("can't apply for someone else", () => as(gus, () => q(`insert into membership_applications (member_id, motivation, accepted_rules) values ($1,'hello there friends',true)`, [fay])), /permission denied/);
await throws("can't self-approve on insert (status not writable)", () => as(gus, () => q(`insert into membership_applications (motivation, accepted_rules, status) values ('hello there friends',true,'approved')`)), /permission denied/);
await throws("rules must be accepted", () => apply(gus, { accepted: false }), /check/);
await throws("motivation too short", () => apply(gus, { motivation: "hi" }), /check/);
await throws("unknown interest rejected", () => apply(gus, { interests: ["crypto"] }), /check/);
ok("applicant sees own application", (await as(fay, () => q(`select id from membership_applications`))).length === 1);
ok("others (no permission) see none", (await as(gus, () => q(`select id from membership_applications`))).length === 0);
ok("members.view (Treasurer) can see queue", (await as(d, () => q(`select id from membership_applications`))).length >= 1);
await throws("applicant can't approve own", () => as(fay, () => q(`update membership_applications set status='approved' where member_id=$1`, [fay])), /only withdraw/);
await throws("applicant can't edit motivation", () => as(fay, () => q(`update membership_applications set status='withdrawn', motivation='changed text here ok'`)), /permission denied/);
ok("members.view (no approve) can't review", (await as(d, () => q(`update membership_applications set status='approved' where member_id=$1 returning id`, [fay]))).length === 0);
ok("non-reviewer can't touch others' application", (await as(gus, () => q(`update membership_applications set status='withdrawn' where member_id=$1 returning id`, [fay]))).length === 0);
// carol (GS, members.approve) approves fay
const appr = await as(c, () => q(`update membership_applications set status='approved', review_note='Welcome!' where member_id=$1 returning reviewed_by, reviewed_at`, [fay]));
ok("reviewer approves; reviewed_by/at stamped", appr.length === 1 && appr[0].reviewed_by === c && appr[0].reviewed_at);
ok("approval sets member_since", (await q(`select member_since from profiles where id=$1`, [fay]))[0].member_since !== null);
await throws("approved can't be re-reviewed", () => as(c, () => q(`update membership_applications set status='rejected' where member_id=$1`, [fay])), /Only pending/);
await throws("member can't apply again", () => apply(fay), /row-level security|duplicate key/);
await throws("member_since not client-writable", () => as(gus, () => q(`update profiles set member_since=current_date where id=$1`, [gus])), /permission denied/);
// reviewer can't review own application
await apply(c);
await throws("reviewer self-approval also blocked by trigger", () => as(c, () => q(`update membership_applications set status='approved' where member_id=$1`, [c])), /only withdraw/);
// reject, then re-apply; withdraw, then re-apply
await apply(gus);
await as(c, () => q(`update membership_applications set status='rejected', review_note='Please add your student ID' where member_id=$1`, [gus]));
ok("rejected applicant can re-apply", (await apply(gus)).length === 1);
ok("applicant can withdraw pending", (await as(gus, () => q(`update membership_applications set status='withdrawn' where member_id=$1 and status='pending' returning id`, [gus]))).length === 1);
await throws("withdrawn can't be reopened", () => as(gus, () => q(`update membership_applications set status='pending' where member_id=$1 and status='withdrawn'`, [gus])), /only withdraw/);
ok("withdrawn applicant can re-apply", (await apply(gus)).length === 1);
await throws("reviewer can't approve withdrawn", () => as(c, () => q(`update membership_applications set status='approved' where member_id=$1 and status='withdrawn'`, [gus])), /Only pending/);
ok("no one can delete applications", (await as(c, () => q(`delete from membership_applications returning id`).catch(() => []))).length === 0);
ok("application changes audited", (await q(`select count(*)::int n from audit_log where action like 'membership_applications.%'`))[0].n >= 8);
ok("hal untouched (sanity)", !(await q(`select member_since from profiles where id=$1`, [hal]))[0].member_since);

// --- members (migration 007). carol = GS (approve/edit/view), bob = nobody.
const mk = {};
for (const n of ["m1", "m2", "m3", "m4"]) mk[n] = (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [`${n}@x.test`, { full_name: n }]))[0].id;
const nextMonth = (k) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 10); };
const applyM = (u, o = {}) => as(u, () => q(
  `insert into members (student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount, interests)
   values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id, status, verify_code, member_code`,
  [o.sid ?? `221-15-${Math.floor(1000 + Math.random() * 8999)}`, "CSE", "61", o.grad ?? nextMonth(24), o.email ?? "x@diu.edu.bd",
   o.bkash ?? "01712345678", o.trx ?? "ABC12345XY", o.fee ?? 205, o.interests ?? ["nlp"]]));
const s1 = (await applyM(mk.m1, { trx: "TRX0000001" }))[0];
ok("applicant inserts own row as pending; verify_code generated", s1.id === mk.m1 && s1.status === "pending" && /^[A-Z0-9]{16}$/.test(s1.verify_code) && s1.member_code === null);
await throws("second row for same profile blocked", () => applyM(mk.m1, { sid: "221-15-0101" }), /duplicate key/);
await throws("malformed email rejected (022)", () => applyM(mk.m2, { email: "x@gmail" }), /check/);
await throws("email without @ rejected (022)", () => applyM(mk.m2, { email: "x.gmail.com" }), /check/);
await throws("bad bKash number rejected", () => applyM(mk.m2, { bkash: "0123" }), /check/);
await throws("lowercase/short TrxID rejected", () => applyM(mk.m2, { trx: "abc" }), /check/);
await throws("graduation not first of month rejected", () => applyM(mk.m2, { grad: "2027-05-15" }), /check/);
await throws("can't insert status/member_code", () => as(mk.m2, () => q(`insert into members (student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount, status) values ('221-15-7777','CSE','61','2028-01-01','a@diu.edu.bd','01712345678','ZZZ1234567',205,'active')`)), /permission denied/);
await throws("anon can't apply", () => applyM(null), /permission denied/);
await applyM(mk.m2, { trx: "TRX0000001", fee: 100, email: "M2.Person@Gmail.com" }); // duplicate TrxID + short payment; any email provider (022)
ok("022: non-DIU email accepted", (await q(`select university_email from members where id=$1`, [mk.m2]))[0].university_email === "M2.Person@Gmail.com");
await applyM(mk.m3, { trx: "TRX0000003", grad: nextMonth(-2) }); // already graduated -> alumni on approval
ok("applicant sees only own row", (await as(mk.m1, () => q(`select id from members`))).length === 1);
ok("non-member sees nothing", (await as(b, () => q(`select id from members`))).length === 0);
ok("members.view sees all", (await as(c, () => q(`select id from members`))).length >= 3);
const flags = Object.fromEntries((await as(c, () => q(`select * from member_flags()`))).map(r => [r.id, r]));
ok("flags: duplicate TrxID on both", flags[mk.m1].duplicate_trxid && flags[mk.m2].duplicate_trxid && !flags[mk.m3].duplicate_trxid);
ok("flags: short payment", flags[mk.m2].short_payment && !flags[mk.m1].short_payment);
ok("flags: nothing for non-reviewers", (await as(b, () => q(`select * from member_flags()`))).length === 0);
await throws("can't approve before payment verified", () => as(c, () => q(`select approve_member($1)`, [mk.m1])), /Verify the payment/);
await throws("non-reviewer can't verify", () => as(b, () => q(`select verify_payment($1)`, [mk.m1])), /Not allowed/);
await as(c, () => q(`select verify_payment($1)`, [mk.m1]));
ok("verify_payment records who", (await q(`select payment_verified_by from members where id=$1`, [mk.m1]))[0].payment_verified_by === c);
// applicant changes TrxID after verification -> verification cleared
await as(mk.m1, () => q(`update members set bkash_trxid='TRX0000099' where id=$1`, [mk.m1]));
ok("changing payment details clears verification", (await q(`select payment_verified_at from members where id=$1`, [mk.m1]))[0].payment_verified_at === null);
await as(c, () => q(`select verify_payment($1)`, [mk.m1]));
const code1 = (await as(c, () => q(`select approve_member($1) as c`, [mk.m1])))[0].c;
const yr = new Date().toLocaleString("en-CA", { timeZone: "Asia/Dhaka" }).slice(0, 4);
ok(`approve assigns member code (${code1})`, code1 === `DSC-${yr}-0001`);
const r1 = (await q(`select status, approved_by from members where id=$1`, [mk.m1]))[0];
ok("approved -> active, approved_by stamped", r1.status === "active" && r1.approved_by === c);
ok("approval sets profiles.member_since", (await q(`select member_since from profiles where id=$1`, [mk.m1]))[0].member_since !== null);
await throws("approved member can't edit application fields", () => as(mk.m1, () => q(`update members set department='EEE' where id=$1`, [mk.m1])), /only be changed while/);
ok("approved member can edit phone/interests", (await as(mk.m1, () => q(`update members set phone='01811111111', interests='{research}' where id=$1 returning id`, [mk.m1]))).length === 1);
await throws("member can't edit verify_code/status directly", () => as(mk.m1, () => q(`update members set status='active' where id=$1`, [mk.m1])), /permission denied/);
await as(c, () => q(`select verify_payment($1)`, [mk.m3]));
const code3 = (await as(c, () => q(`select approve_member($1) as c`, [mk.m3])))[0].c;
ok("second code increments; past graduation -> alumni", code3 === `DSC-${yr}-0002` && (await q(`select status from members where id=$1`, [mk.m3]))[0].status === "alumni");
await throws("reject needs a reason", () => as(c, () => q(`select reject_member($1, '')`, [mk.m2])), /reason/);
await as(c, () => q(`select reject_member($1, 'TrxID already used')`, [mk.m2]));
ok("rejected with reason", (await as(mk.m2, () => q(`select status, rejection_reason from members`)))[0].rejection_reason === "TrxID already used");
await as(mk.m2, () => q(`update members set bkash_trxid='TRX0000002', fee_amount=205 where id=$1`, [mk.m2]));
const re2 = (await q(`select status, rejection_reason from members where id=$1`, [mk.m2]))[0];
ok("editing a rejected row re-submits it as pending", re2.status === "pending" && re2.rejection_reason === null);
// self-actions blocked: carol applies herself
await applyM(c, { trx: "TRX00000CC" });
await throws("can't verify own payment", () => as(c, () => q(`select verify_payment($1)`, [c])), /own/);
await throws("can't approve own", () => as(c, () => q(`select approve_member($1)`, [c])), /own/);
// suspend / unsuspend / regenerate (members.edit)
await throws("suspend needs members.edit", () => as(b, () => q(`select suspend_member($1,'spam')`, [mk.m1])), /Not allowed/);
await as(c, () => q(`select suspend_member($1, 'Code of conduct')`, [mk.m1]));
ok("suspended", (await q(`select status, suspension_reason from members where id=$1`, [mk.m1]))[0].status === "suspended");
ok("unsuspend restores active", (await as(c, () => q(`select unsuspend_member($1) s`, [mk.m1])))[0].s === "active");
const oldCode = (await q(`select verify_code from members where id=$1`, [mk.m1]))[0].verify_code;
const newCode = (await as(c, () => q(`select regenerate_verify_code($1) c`, [mk.m1])))[0].c;
ok("regenerate_verify_code changes it", newCode !== oldCode && /^[A-Z0-9]{16}$/.test(newCode));
ok("member functions audited", (await q(`select count(*)::int n from audit_log where action in ('members.approve','members.verify_payment','members.reject','members.suspend','members.unsuspend','members.regenerate_verify_code')`))[0].n >= 7);
// nightly refresh
await q(`update members set expected_graduation=$2 where id=$1`, [mk.m1, nextMonth(-1)]);
await q(`update members set expected_graduation=$2 where id=$1`, [mk.m3, nextMonth(6)]);
ok("refresh_alumni_status flips both ways", (await q(`select refresh_alumni_status() n`))[0].n === 2
  && (await q(`select status from members where id=$1`, [mk.m1]))[0].status === "alumni"
  && (await q(`select status from members where id=$1`, [mk.m3]))[0].status === "active");
ok("auto status changes logged", (await q(`select count(*)::int n from audit_log where action='members.auto_status'`))[0].n === 2);
await throws("clients can't call refresh_alumni_status", () => as(c, () => q(`select refresh_alumni_status()`)), /permission denied/);
// review_queue / verify_member
await throws("review_queue needs members.approve", () => as(b, () => q(`select * from review_queue()`)), /Not allowed/);
const rq = await as(c, () => q(`select * from review_queue()`));
ok("review_queue lists pending with flags + is_self", rq.length >= 2 && rq.some((r) => r.id === c && r.is_self) && rq.every((r) => typeof r.duplicate_trxid === "boolean"));
const vcode = (await q(`select verify_code from members where id=$1`, [mk.m3]))[0].verify_code;
const vm = await as(c, () => q(`select * from verify_member($1)`, [vcode.toLowerCase() + " "]));
ok("verify_member finds by code (case/space-insensitive), public fields only", vm.length === 1 && vm[0].member_code === code3 && !("student_id" in vm[0]) && !("phone" in vm[0]));
const pcode = (await q(`select verify_code from members where id=$1`, [mk.m2]))[0].verify_code;
ok("verify_member: pending codes not found", (await as(c, () => q(`select * from verify_member($1)`, [pcode]))).length === 0);
await throws("verify_member needs members.view", () => as(b, () => q(`select * from verify_member('X')`)), /Not allowed/);
// site_settings
ok("anon reads site_settings", (await as(null, () => q(`select membership_fee, bkash_number from site_settings`)))[0].membership_fee === 205);
ok("non-admin can't update settings", (await as(b, () => q(`update site_settings set membership_fee=1 returning id`))).length === 0);
ok("super admin updates settings", (await as(sam, () => q(`update site_settings set membership_fee=210 returning membership_fee`)))[0].membership_fee === 210);
await q(`update site_settings set membership_fee=205`);

// --- email queue (migration 008)
await throws("clients can't read email_queue", () => as(c, () => q(`select * from email_queue`)), /permission denied/);
await throws("clients can't insert email_queue", () => as(sam, () => q(`insert into email_queue (to_address, subject, html) values ('a@b.co','x','y')`)), /permission denied/);
await throws("clients can't claim", () => as(sam, () => q(`select * from claim_email_batch(10)`)), /permission denied/);
await q(`insert into email_queue (to_address, subject, html, priority) select 'p'||g||'@x.test', 'bulk '||g, '<p>x</p>', 0 from generate_series(1,5) g`);
await q(`insert into email_queue (to_address, subject, html, priority) values ('vip@x.test','welcome','<p>w</p>',10)`);
await q(`insert into email_queue (to_address, subject, html, send_after) values ('later@x.test','later','<p>l</p>', now() + interval '1 hour')`);
let batch = await q(`select * from claim_email_batch(3)`);
ok("claim: priority first, limited by daily limit", batch.length === 3 && batch.some((r) => r.to_address === "vip@x.test") && batch.every((r) => r.status === "sending" && r.attempts === 1));
const batch2 = await q(`select * from claim_email_batch(3)`);
ok("claim: locked rows skipped; future send_after skipped", batch2.length === 3 && batch2.every((r) => !batch.some((x) => x.id === r.id) && r.to_address !== "later@x.test"));
await q(`update email_queue set status='pending', locked_at=null, attempts=0`);
batch = await q(`select * from claim_email_batch(450, 2)`);
await q(`select finish_email($1)`, [batch[0].id]);
await q(`select finish_email($1, 'smtp down')`, [batch[1].id]);
const f1 = (await q(`select status, send_after > now() + interval '4 minutes' as later, last_error from email_queue where id=$1`, [batch[1].id]))[0];
ok("failure -> pending with backoff", f1.status === "pending" && f1.later && f1.last_error === "smtp down");
ok("sent counted for today", (await q(`select email_sent_today() n`))[0].n === 1);
ok("daily limit reached -> empty batch", (await q(`select * from claim_email_batch(1)`)).length === 0);
await q(`update email_queue set attempts=3, status='sending' where id=$1`, [batch[1].id]);
await q(`select finish_email($1, 'still down')`, [batch[1].id]);
ok("third failure is final", (await q(`select status from email_queue where id=$1`, [batch[1].id]))[0].status === "failed");
await q(`update email_queue set status='sending', locked_at=now() - interval '20 minutes' where to_address='p5@x.test'`);
ok("stale sending rows are reclaimed", (await q(`select * from claim_email_batch(450)`)).some((r) => r.to_address === "p5@x.test"));
ok("permission_holder_emails(members.approve) includes GS + super admin, not bob", await (async () => { const e = (await q(`select email from permission_holder_emails('members.approve')`)).map((r) => r.email); return e.includes("carol@x.test") && e.includes("sam@x.test") && !e.includes("bob@x.test"); })());
await q(`delete from email_queue`);
// id-cards bucket policy
await q(`insert into storage.objects (bucket_id, name, owner) values ('id-cards', $1, null), ('id-cards', $2, null)`, [`${mk.m1}/card.png`, `${mk.m3}/card.png`]);
ok("member reads only own card", (await as(mk.m1, () => q(`select name from storage.objects where bucket_id='id-cards'`))).map((r) => r.name).join() === `${mk.m1}/card.png`);
ok("members.view reads all cards", (await as(c, () => q(`select name from storage.objects where bucket_id='id-cards'`))).length === 2);
ok("anon reads no cards", (await as(null, () => q(`select name from storage.objects where bucket_id='id-cards'`))).length === 0);
await throws("member can't upload a card", () => as(mk.m1, () => q(`insert into storage.objects (bucket_id, name) values ('id-cards', $1)`, [`${mk.m1}/x.png`])), /row-level security/);

// --- visibility toggles (migration 009)
{
  const cc = async () => (await as(null, () => q(`select * from current_committee()`)));
  const row = async (uid) => { const n = (await q(`select full_name from profiles where id=$1`, [uid]))[0].full_name; return (await cc()).find((r) => r.full_name === n); };
  // carol is GS (current term) and has a members row (applied earlier)
  await q(`update profiles set department='CSE', batch='60', phone='01711111111' where id=$1`, [c]);
  let r = await row(c);
  ok("defaults: department+batch public, email/linkedin/phone hidden", r && r.department && r.batch && r.email === null && r.linkedin === null && r.phone === null);
  await as(c, () => q(`update profiles set show_department=false, show_email=true, show_phone=true, show_linkedin=true where id=$1`, [c]));
  await as(c, () => q(`update members set github_linkedin='https://github.com/carol' where id=$1`, [c]));
  r = await row(c);
  ok("toggles respected", r.department === null && r.email === "carol@x.test" && r.linkedin === "https://github.com/carol" && r.phone);
  await throws("can't toggle someone else's", async () => { const n = await as(b, () => q(`update profiles set show_email=true where id=$1 returning id`, [c])); if (!n.length) throw new Error("no rows"); }, /no rows/);
  await throws("profile phone must be BD mobile", () => as(c, () => q(`update profiles set phone='12345' where id=$1`, [c])), /check/);
  await throws("can't set email_opt_out for others", async () => { const n = await as(b, () => q(`update profiles set email_opt_out=true where id=$1 returning id`, [c])); if (!n.length) throw new Error("no rows"); }, /no rows/);
  ok("own opt-out", (await as(c, () => q(`update profiles set email_opt_out=true where id=$1 returning email_opt_out`, [c])))[0].email_opt_out === true);
  await q(`update profiles set show_department=true, show_email=false, show_phone=false, show_linkedin=false, email_opt_out=false where id=$1`, [c]);
  // avatars bucket
  ok("committee member uploads own avatar (023)", (await as(c, () => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1) returning name`, [`${c}/a.webp`]))).length === 1);
  await throws("general member can't upload a photo (023)", () => as(b, () => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${b}/a.webp`])), /row-level security/);
  await throws("can't upload into someone else's folder", () => as(b, () => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${c}/b.webp`])), /row-level security/);
  await throws("anon can't upload", () => as(null, () => q(`insert into storage.objects (bucket_id, name) values ('avatars', 'x/a.webp')`)), /row-level security|permission/);
  ok("can't delete someone else's avatar", (await as(b, () => q(`delete from storage.objects where bucket_id='avatars' and name=$1 returning name`, [`${c}/a.webp`]))).length === 0);
}

// --- committee tree (migration 010)
{
  await q(`insert into committee_terms (member_id, position_id, term_label, start_date, end_date) select $1, id, '2024-25', '2024-07-01', '2025-06-30' from positions where name='Research Secretary'`, [d]);
  await q(`insert into committee_terms (member_id, position_id, term_label, start_date, end_date) select $1, id, '2024-25', '2024-07-01', '2025-06-30' from positions where name='Treasurer'`, [e]);
  const past = await as(null, () => q(`select * from past_committee_terms()`));
  ok("past terms list 2024-25 (no current terms in it)", past.some((r) => r.term_label === "2024-25" && r.people === 2) && !past.some((r) => r.term_label === "2026-27"));
  const t = await as(null, () => q(`select * from committee_by_term('2024-25')`));
  ok("committee_by_term returns that term only", t.length === 2 && t.every((r) => r.term_label === "2024-25"));
  ok("Treasurer sits on General Secretary's row (row_tier 3), even though GS is vacant in that term",
     t.find((r) => r.position_name === "Treasurer").row_tier === 3);
  const cur = await as(null, () => q(`select position_name, row_tier, row_order from current_committee()`));
  ok("current committee has row placement", cur.every((r) => r.row_tier != null && r.row_order != null));
  ok("committee_by_term('') -> nothing", (await as(null, () => q(`select * from committee_by_term('')`))).length === 0);
  await throws("committee_rows is internal", () => as(null, () => q(`select * from committee_rows(null)`)), /permission denied/);
  ok("past term rows hide private fields by default", t.every((r) => r.email === null && r.phone === null));
}

// --- admin read models (migration 011)
{
  await throws("member_directory needs members.view", () => as(b, () => q(`select * from member_directory()`)), /Not allowed/);
  const all = await as(c, () => q(`select * from member_directory()`));
  ok("member_directory lists with total + position", all.length >= 3 && Number(all[0].total) === all.length && all.some((r) => r.position_name === "General Secretary"));
  const srch = await as(c, () => q(`select * from member_directory(null, $1)`, [code1]));
  ok("member_directory search by member code", srch.length === 1 && srch[0].member_code === code1);
  ok("member_directory status filter", (await as(c, () => q(`select * from member_directory('alumni')`))).every((r) => r.status === "alumni"));
  ok("status counts", (await as(c, () => q(`select * from member_status_counts()`))).length >= 2);
  await throws("committee_candidates needs committee.manage", () => as(b, () => q(`select * from committee_candidates('bo')`)), /Not allowed/);
  ok("committee_candidates finds by name", (await as(c, () => q(`select * from committee_candidates('dave')`))).some((r) => r.id === d));
  ok("committee_candidates needs 2+ chars", (await as(c, () => q(`select * from committee_candidates('d')`))).length === 0);
  const terms = await as(c, () => q(`select * from committee_terms_admin()`));
  ok("committee_terms_admin: names + can_edit (own term not editable)", terms.length > 0 && terms.some((r) => r.member_id === c && r.can_edit === false) && terms.some((r) => r.can_edit === true));
  await throws("audit_feed needs audit.view", () => as(b, () => q(`select * from audit_feed()`)), /Not allowed/);
  const feed = await as(c, () => q(`select * from audit_feed(null, 'members.approve')`));
  ok("audit_feed filters by action with actor name", feed.length >= 1 && feed.every((r) => r.action === "members.approve") && feed[0].actor_name === "carol");
  ok("audit_feed actor filter 'system'", (await as(c, () => q(`select * from audit_feed('system')`))).every((r) => r.actor_id === null));
  ok("audit_feed date filter (future -> none)", (await as(c, () => q(`select * from audit_feed(null, null, '2999-01-01')`))).length === 0);
  ok("audit_actions", (await as(c, () => q(`select * from audit_actions()`))).some((r) => r.action === "members.approve"));
}

// --- announcements + resources (migration 012)
{
  const m3 = mk.m3; // active member
  ok("d can post (Treasurer), not moderate", (await has(d, "announcements.post")) && !(await has(d, "announcements.moderate")));
  await throws("plain member can't post", () => as(m3, () => q(`insert into announcements (title, body) values ('Hello all','x')`)), /row-level security/);
  const pub = (await as(d, () => q(`insert into announcements (title, body, pinned) values ('Workshop on Friday','**Bring laptops**', true) returning id, created_by, status`)))[0];
  ok("post stamps author + published", pub.created_by === d && pub.status === "published");
  const mem = (await as(d, () => q(`insert into announcements (title, body, audience) values ('Members only meetup','secret','members') returning id`)))[0];
  await throws("non-moderator can't insert hidden", async () => { const r = await as(d, () => q(`insert into announcements (title, body, status) values ('Hidden one','x','hidden') returning status`)); if (r[0].status !== "hidden") throw new Error("forced published"); }, /forced published|permission denied/);
  const anonSees = (await as(null, () => q(`select id from announcements`))).map((r) => r.id);
  ok("anon sees public, not members-only", anonSees.includes(pub.id) && !anonSees.includes(mem.id));
  ok("plain signed-in non-member doesn't see members-only", !(await as(b, () => q(`select id from announcements`))).some((r) => r.id === mem.id));
  ok("active member sees members-only", (await as(m3, () => q(`select id from announcements`))).some((r) => r.id === mem.id));
  ok("feed view shows author name", (await as(null, () => q(`select author_name from announcement_feed where id=$1`, [pub.id])))[0].author_name === "dave");
  ok("author_name null for non-authors", (await as(null, () => q(`select author_name($1) n`, [b])))[0].n === null);
  await throws("poster can't hide", () => as(d, () => q(`update announcements set status='hidden' where id=$1`, [pub.id])), /Only moderators/);
  ok("poster edits own", (await as(d, () => q(`update announcements set title='Workshop on Saturday' where id=$1 returning id`, [pub.id]))).length === 1);
  ok("other poster can't edit", (await as(mk.m3, () => q(`update announcements set title='hacked title' where id=$1 returning id`, [pub.id]))).length === 0);
  ok("moderator hides", (await as(c, () => q(`update announcements set status='hidden' where id=$1 returning created_by`, [pub.id])))[0].created_by === d);
  ok("hidden gone for anon", !(await as(null, () => q(`select id from announcements`))).some((r) => r.id === pub.id));
  await throws("emailed_at not client-writable", () => as(c, () => q(`update announcements set emailed_at=now() where id=$1`, [pub.id])), /permission denied/);
  ok("moderator deletes", (await as(c, () => q(`delete from announcements where id=$1 returning id`, [mem.id]))).length === 1);
  ok("announcement changes audited", (await q(`select count(*)::int n from audit_log where target_table='announcements'`))[0].n >= 4);

  // resources
  const r1 = (await as(d, () => q(`insert into resources (title, url, type, tags) values ('Intro to pandas','https://pandas.pydata.org','article', array[' Python','python','Data ', '']) returning id, status, tags`)))[0];
  ok("non-moderator share is pending, tags normalised", r1.status === "pending" && JSON.stringify([...r1.tags].sort()) === '["data","python"]');
  const r2 = (await as(c, () => q(`insert into resources (title, url, type) values ('fast.ai course','https://course.fast.ai','course') returning id, status, reviewed_by`)))[0];
  ok("moderator share auto-approved", r2.status === "approved" && r2.reviewed_by === c);
  await throws("url must be http(s)", () => as(c, () => q(`insert into resources (title, url) values ('Bad link here','javascript:alert(1)')`)), /check/);
  await throws("member can't share without resources.post", () => as(m3, () => q(`insert into resources (title, url) values ('My link here','https://x.test')`)), /row-level security/);
  ok("active member sees approved only", (await as(m3, () => q(`select id from resources`))).map((r) => r.id).join() === r2.id);
  ok("alumni sees approved", (await as(mk.m1, () => q(`select id from resources`))).some((r) => r.id === r2.id));
  ok("anon sees nothing", (await as(null, () => q(`select id from resources`)).catch(() => [])).length === 0);
  ok("sharer sees own pending", (await as(d, () => q(`select id from resources where id=$1`, [r1.id]))).length === 1);
  await throws("sharer can't approve own", () => as(d, () => q(`update resources set status='approved' where id=$1`, [r1.id])), /Only moderators/);
  const ap = (await as(c, () => q(`update resources set status='approved' where id=$1 returning reviewed_by, reviewed_at`, [r1.id])))[0];
  ok("moderator approves (reviewer stamped)", ap.reviewed_by === c && ap.reviewed_at);
  await throws("sharer can't edit after review", () => as(d, () => q(`update resources set title='Changed title' where id=$1`, [r1.id])), /Reviewed resources/);
  ok("sharer can't delete approved", (await as(d, () => q(`delete from resources where id=$1 returning id`, [r1.id]))).length === 0);
  ok("resource_feed author", (await as(m3, () => q(`select author_name from resource_feed where id=$1`, [r1.id])))[0].author_name === "dave");

  // recipients
  await throws("email_recipients is server-only", () => as(c, () => q(`select * from email_recipients()`)), /permission denied/);
  const all = (await q(`select email from email_recipients()`)).map((r) => r.email);
  ok("recipients = active members only", all.length >= 1 && all.every((e) => e) && !all.includes("bob@x.test"));
  const withAlumni = await q(`select email from email_recipients(null, null, true)`);
  ok("include alumni adds more", withAlumni.length > all.length);
  const mdept = (await q(`select department, batch from members where id=$1`, [m3]))[0];
  ok("segment filter", (await q(`select email from email_recipients($1, $2)`, [mdept.department.toLowerCase(), mdept.batch])).length >= 1 && (await q(`select email from email_recipients('NOPE')`)).length === 0);
  await q(`update profiles set email_opt_out=true where id=$1`, [m3]);
  ok("opt-out excluded", (await q(`select count(*)::int n from email_recipients()`))[0].n === all.length - 1);
  await q(`update profiles set email_opt_out=false where id=$1`, [m3]);
  await throws("member_segments needs messages.*", () => as(m3, () => q(`select * from member_segments()`)), /Not allowed/);
  ok("member_segments for GS", (await as(c, () => q(`select * from member_segments()`))).length >= 1);
}

// --- home content (migration 013)
{
  const blocks = await as(null, () => q(`select id from home_blocks order by id`));
  ok("home blocks seeded + public", blocks.map((r) => r.id).join() === "about,join_cta");
  await throws("anon can't edit blocks", async () => { const r = await as(null, () => q(`update home_blocks set body='x' where id='about' returning id`)); if (!r.length) throw new Error("no rows"); }, /permission denied|no rows/);
  ok("non-manager edit -> 0 rows", (await as(b, () => q(`update home_blocks set body='x' where id='about' returning id`))).length === 0);
  const ed = await as(c, () => q(`update home_blocks set title='About us', body='We **love** data' where id='about' returning updated_by`));
  ok("events.manage edits + stamped", ed.length === 1 && ed[0].updated_by === c);
  await throws("can't add blocks", () => as(c, () => q(`insert into home_blocks (id, title) values ('extra','x')`)), /permission denied/);
  await throws("can't delete blocks", () => as(c, () => q(`delete from home_blocks where id='about'`)), /permission denied/);
  ok("block edit audited", (await q(`select count(*)::int n from audit_log where action='home_blocks.update' and target_id='about' and actor_id=$1`, [c]))[0].n === 1);
  const st = (await as(null, () => q(`select * from site_stats()`)))[0];
  ok("site_stats for anon", st && Number(st.members) >= 1 && Number(st.committee) >= 1 && "photos" in st);
  ok("event cover upload (events.manage)", (await as(c, () => q(`insert into storage.objects (bucket_id, name) values ('event-covers', 'x/cover.jpg') returning name`))).length === 1);
  await throws("event cover upload needs events.manage", () => as(b, () => q(`insert into storage.objects (bucket_id, name) values ('event-covers', 'y/cover.jpg')`)), /row-level security/);
}

// --- admin_update_member (migration 014); carol = GS (members.edit), m3 active, d = Treasurer (no members.edit)
{
  const m3 = mk.m3;
  const before = (await q(`select student_id, department, batch, status from members where id=$1`, [m3]))[0];
  const upd = (u, id, sid, dept, batch, grad) => as(u, () => q(`select admin_update_member($1,$2,$3,$4,$5) s`, [id, sid, dept, batch, grad]));
  await throws("admin_update_member needs members.edit", () => upd(d, m3, "221-15-9999", "SWE", "62", nextMonth(12)), /Not allowed/);
  await throws("anon can't call admin_update_member", () => upd(null, m3, "221-15-9999", "SWE", "62", nextMonth(12)), /permission denied/);
  await throws("can't edit own record", () => upd(c, c, "221-15-9999", "SWE", "62", nextMonth(12)), /your own/);
  await throws("bad student id rejected", () => upd(c, m3, "abc", "SWE", "62", nextMonth(12)), /Invalid student ID/);
  await throws("bad batch rejected", () => upd(c, m3, "221-15-9999", "SWE", "6x", nextMonth(12)), /Batch/);
  const other = (await q(`select student_id from members where id<>$1 limit 1`, [m3]))[0].student_id;
  await throws("duplicate student id rejected", () => upd(c, m3, other, "SWE", "62", nextMonth(12)), /another member/);
  const mid = nextMonth(12).slice(0, 8) + "15";
  const r = await upd(c, m3, " 221-15-9999 ", "  Software   Eng ", "62", mid);
  const after = (await q(`select student_id, department, batch, expected_graduation::text g, status from members where id=$1`, [m3]))[0];
  ok("admin edits details (normalised, month start)", r[0].s === "active" && after.student_id === "221-15-9999" && after.department === "Software Eng" && after.batch === "62" && after.g === nextMonth(12));
  const log = (await q(`select actor_id, new_data details from audit_log where action='members.edit_details' and target_id=$1`, [m3]));
  ok("edit audited with from/to diff", log.length === 1 && log[0].actor_id === c && log[0].details.student_id.from === before.student_id && log[0].details.batch.to === "62");
  ok("no-op edit not logged", (await upd(c, m3, "221-15-9999", "Software Eng", "62", nextMonth(12)))[0].s === "active" && (await q(`select count(*)::int n from audit_log where action='members.edit_details'`))[0].n === 1);
  ok("past graduation makes active -> alumni", (await upd(c, m3, "221-15-9999", "Software Eng", "62", nextMonth(-2)))[0].s === "alumni");
  ok("and back to active", (await upd(c, m3, before.student_id, before.department, before.batch, nextMonth(24)))[0].s === "active");
}

// --- study groups (migration 015). m3 active, m1 alumni, bob non-member, d = Treasurer (no groups.*),
// carol = GS (groups.manage + groups.create).
{
  const m3 = mk.m3, m1 = mk.m1;
  const m2 = mk.m2; const m2Status = (await q(`select status from members where id=$1`, [m2]))[0].status;
  await q(`update members set status='active' where id=$1`, [m2]);
  const mkG = (u, code = "cse 311", extra = {}) => as(u, () => q(
    `insert into study_groups (course_code, title, description, discord_url) values ($1,$2,$3,$4) returning id, course_code, status, created_by`,
    [code, extra.title ?? "Database systems study", extra.desc ?? " Weekly problem sessions ", extra.discord ?? "https://discord.gg/abcDEF12"]));
  const g = (await mkG(m3))[0];
  ok("active member creates group (code normalised, open, creator stamped)", g.course_code === "CSE 311" && g.status === "open" && g.created_by === m3);
  ok("creator auto-joined", (await q(`select member_id from study_group_members where group_id=$1`, [g.id])).map((r) => r.member_id).join() === m3);
  await throws("non-member can't create", () => mkG(b), /row-level security/);
  await throws("alumni can't create", () => mkG(m1), /row-level security/);
  await throws("bad discord link rejected", () => mkG(m3, "CSE 312", { discord: "https://evil.test/x" }), /check/);
  await throws("bad course code rejected", () => mkG(m3, "<script>"), /check/);
  await throws("discord_url not column-readable", () => as(m3, () => q(`select discord_url from study_groups`)), /permission denied/);
  ok("bob (non-member) sees no groups", (await as(b, () => q(`select id from study_groups`))).length === 0);
  ok("alumni sees open group", (await as(m1, () => q(`select id from study_group_cards`))).length === 1);
  ok("m2 joins", (await as(m2, () => q(`insert into study_group_members (group_id) values ($1) returning member_id`, [g.id])))[0].member_id === m2);
  await throws("can't join twice", () => as(m2, () => q(`insert into study_group_members (group_id) values ($1)`, [g.id])), /duplicate key/);
  await throws("can't add someone else", () => as(m2, () => q(`insert into study_group_members (group_id, member_id) values ($1,$2)`, [g.id, mk.m4])), /permission denied/);
  await throws("alumni can't join", () => as(m1, () => q(`insert into study_group_members (group_id) values ($1)`, [g.id])), /row-level security/);
  const card = (await as(m2, () => q(`select member_count, joined, creator_name from study_group_cards where id=$1`, [g.id])))[0];
  ok("cards: count, joined, creator name", card.member_count === 2 && card.joined === true && card.creator_name === "m3");
  ok("invite visible to members", (await as(m2, () => q(`select study_group_invite($1) u`, [g.id])))[0].u === "https://discord.gg/abcDEF12");
  ok("invite hidden from non-joined alumni", (await as(m1, () => q(`select study_group_invite($1) u`, [g.id])))[0].u === null);
  const roster = await as(m1, () => q(`select * from study_group_roster($1)`, [g.id]));
  ok("roster: creator first, names", roster.length === 2 && roster[0].is_creator && roster[0].full_name === "m3" && roster[1].full_name === "m2");
  await q(`update profiles set show_batch=false where id=$1`, [m2]);
  ok("roster respects show_batch", (await as(m1, () => q(`select batch from study_group_roster($1) where member_id=$2`, [g.id, m2])))[0].batch === null);
  await throws("roster hidden from non-members", () => as(b, () => q(`select * from study_group_roster($1)`, [g.id])), /Group not found/);
  ok("non-creator can't edit", (await as(m2, () => q(`update study_groups set title='Hijacked group' where id=$1 returning id`, [g.id]))).length === 0);
  ok("creator edits (description trimmed)", (await as(m3, () => q(`update study_groups set description='  ' where id=$1 returning description`, [g.id])))[0]?.description === null);
  await throws("creator can't hide", () => as(m3, () => q(`update study_groups set status='hidden' where id=$1`, [g.id])), /Only moderators/);
  ok("member can't remove others", (await as(m2, () => q(`delete from study_group_members where group_id=$1 and member_id=$2 returning id`, [g.id, m3]))).length === 0);
  ok("member leaves", (await as(m2, () => q(`delete from study_group_members where group_id=$1 and member_id=$2 returning id`, [g.id, m2]))).length === 1);
  ok("leaving not audited", (await q(`select count(*)::int n from audit_log where target_table='study_group_members'`))[0].n === 0);
  await as(m2, () => q(`insert into study_group_members (group_id) values ($1)`, [g.id]));
  ok("moderator removes member (audited)", (await as(c, () => q(`delete from study_group_members where group_id=$1 and member_id=$2 returning id`, [g.id, m2]))).length === 1
    && (await q(`select actor_id from audit_log where target_table='study_group_members'`))[0]?.actor_id === c);
  ok("moderator hides", (await as(c, () => q(`update study_groups set status='hidden' where id=$1 returning status`, [g.id])))[0].status === "hidden");
  ok("hidden: gone for alumni, creator still sees", (await as(m1, () => q(`select id from study_groups`))).length === 0 && (await as(m3, () => q(`select id from study_groups`))).length === 1);
  await throws("can't join hidden", () => as(m2, () => q(`insert into study_group_members (group_id) values ($1)`, [g.id])), /row-level security/);
  for (let i = 0; i < 5; i++) await mkG(m3, `CSE 40${i}`); // first group is hidden, so 5 open now
  await throws("open-group cap per creator", () => mkG(m3, "CSE 499"), /at most 5/);
  ok("moderator (groups.create, not a member) creates", (await mkG(c, "STA 101"))[0].created_by === c);
  ok("non-creator can't delete", (await as(m2, () => q(`delete from study_groups where id=$1 returning id`, [g.id]))).length === 0);
  ok("creator deletes own (cascade)", (await as(m3, () => q(`delete from study_groups where id=$1 returning id`, [g.id]))).length === 1
    && (await q(`select count(*)::int n from study_group_members where group_id=$1`, [g.id]))[0].n === 0);
  ok("group changes audited", (await q(`select count(*)::int n from audit_log where target_table='study_groups'`))[0].n >= 4);
  await q(`update members set status=$2 where id=$1`, [m2, m2Status]);
}

// --- mail cron via pg_net (migration 016)
{
  ok("call_send_mail: not configured -> null, no call", (await q(`select call_send_mail() r`))[0].r === null && (await q(`select count(*)::int n from net.calls`))[0].n === 0);
  await q(`insert into vault.decrypted_secrets values ('dsc_cron_secret','short'), ('dsc_site_url','https://dsc.example.com/')`);
  ok("short secret refused", (await q(`select call_send_mail() r`))[0].r === null);
  await q(`update vault.decrypted_secrets set decrypted_secret='0123456789abcdef0123' where name='dsc_cron_secret'`);
  const rid = (await q(`select call_send_mail() r`))[0].r;
  const call = (await q(`select * from net.calls`))[0];
  ok("posts to <site>/api/cron/send-mail with bearer from vault", rid !== null && call.url === "https://dsc.example.com/api/cron/send-mail"
    && call.headers.Authorization === "Bearer 0123456789abcdef0123" && call.timeout_milliseconds === 55000);
  await q(`update vault.decrypted_secrets set decrypted_secret='https://dsc.example.com/evil/path' where name='dsc_site_url'`);
  ok("site url must be an origin", (await q(`select call_send_mail() r`))[0].r === null);
  await throws("clients can't call call_send_mail", () => as(c, () => q(`select call_send_mail()`)), /permission denied/);
  await throws("anon can't call call_send_mail", () => as(null, () => q(`select call_send_mail()`)), /permission denied/);
}

// --- super admins + standing + idle setting (migration 018). sam = super admin (only one), m3 active, c = GS
{
  const m3 = mk.m3;
  ok("super admin passes has_permission for every key", (await as(sam, () => q(`select bool_and(has_permission(key)) v from permissions`)))[0].v === true);
  ok("super admin passes even unknown-to-positions key (positions.manage)", await has(sam, "positions.manage"));
  ok("only one super admin to start", (await q(`select count(*)::int n from profiles where is_super_admin`))[0].n === 1);
  await throws("GS (not super admin) can't grant", () => as(c, () => q(`select set_super_admin($1, true)`, [m3])), /Only super admins/);
  await throws("anon can't call set_super_admin", () => as(null, () => q(`select set_super_admin($1, true)`, [m3])), /permission denied/);
  await throws("last super admin can't revoke self", () => as(sam, () => q(`select set_super_admin($1, false)`, [sam])), /last super admin/);
  await throws("only active members can be granted", () => as(sam, () => q(`select set_super_admin($1, true)`, [b])), /active members/);
  const cand = await as(sam, () => q(`select * from super_admin_candidates('m3')`));
  ok("candidates search finds active member", cand.length === 1 && cand[0].id === m3);
  ok("candidates: short query -> none", (await as(sam, () => q(`select * from super_admin_candidates('m')`))).length === 0);
  ok("candidates: LIKE wildcards escaped", (await as(sam, () => q(`select * from super_admin_candidates('%%')`))).length === 0);
  await throws("candidates need super admin", () => as(c, () => q(`select * from super_admin_candidates('m3')`)), /Not allowed/);
  await as(sam, () => q(`select set_super_admin($1, true)`, [m3]));
  ok("granted", (await q(`select is_super_admin from profiles where id=$1`, [m3]))[0].is_super_admin === true);
  await throws("grant twice refused", () => as(sam, () => q(`select set_super_admin($1, true)`, [m3])), /already/);
  const g = (await q(`select actor_id, target_id, new_data from audit_log where action='super_admin.grant'`))[0];
  ok("grant audited (who, target, granted)", g.actor_id === sam && g.target_id === m3 && g.new_data.granted === true);
  ok("list shows both, is_self", (await as(sam, () => q(`select id, is_self from super_admin_list()`))).filter((r) => r.is_self).length === 1);
  ok("not in candidates once granted", (await as(sam, () => q(`select * from super_admin_candidates('m3')`))).length === 0);
  ok("new super admin can revoke the old one", (await as(m3, () => q(`select set_super_admin($1, false)`, [sam]))).length === 1);
  ok("revoke audited", (await q(`select actor_id, new_data from audit_log where action='super_admin.revoke'`))[0]?.new_data.granted === false);
  await throws("now m3 is last: can't revoke self", () => as(m3, () => q(`select set_super_admin($1, false)`, [m3])), /last super admin/);
  await throws("former super admin can't act", () => as(sam, () => q(`select set_super_admin($1, true)`, [sam])), /Only super admins/);
  // restore: m3 grants sam back, sam revokes m3 (self-revoke allowed when not last)
  await q(`insert into members (id, student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount, status) values ($1,'221-15-5555','CSE','61',$2,'s@diu.edu.bd','01712345678','SAMTRX0001',205,'active') on conflict (id) do update set status='active'`, [sam, nextMonth(24)]);
  await as(m3, () => q(`select set_super_admin($1, true)`, [sam]));
  ok("self-revoke allowed when not last", (await as(m3, () => q(`select set_super_admin($1, false)`, [m3]))).length === 1 && (await q(`select count(*)::int n from profiles where is_super_admin`))[0].n === 1);

  const acc = async (u) => (await as(u, () => q(`select my_access() a`)))[0].a;
  const a3 = await acc(m3), ab = await acc(b), ac = await acc(c), am1 = await acc(mk.m1);
  ok("my_access: member_status + on_committee", a3.member_status === "active" && a3.on_committee === false && ab.member_status === null && ab.on_committee === false && ac.on_committee === true && am1.member_status === "alumni");
  ok("my_access still lists permissions", Array.isArray(ac.permissions) && ac.permissions.includes("members.approve"));

  ok("idle timeout default 30, public read", (await as(null, () => q(`select idle_timeout_minutes from site_settings`)))[0].idle_timeout_minutes === 30);
  await throws("idle timeout range checked", () => q(`update site_settings set idle_timeout_minutes=2`), /check/);
  ok("super admin updates idle timeout", (await as(sam, () => q(`update site_settings set idle_timeout_minutes=20 returning idle_timeout_minutes`)))[0].idle_timeout_minutes === 20);
  ok("non-admin can't", (await as(m3, () => q(`update site_settings set idle_timeout_minutes=60 returning id`))).length === 0);
}

// --- drop membership_applications (migration 017), applied last
{
  const before = (await q(`select count(*)::int n from membership_applications`))[0].n;
  for (const f of readdirSync(dir).sort().filter((f) => LATE.test(f))) { await db.exec(readFileSync(`${dir}/${f}`, "utf8")); console.log("applied", f); }
  ok("membership_applications dropped", (await q(`select to_regclass('public.membership_applications') r`))[0].r === null);
  ok("006 trigger functions dropped", (await q(`select count(*)::int n from pg_proc where proname in ('enforce_application_change','apply_membership_decision')`))[0].n === 0);
  const snap = await q(`select new_data from audit_log where action='membership_applications.archived'`);
  ok(`rows archived to audit_log first (${before})`, before > 0 && snap.length === 1 && snap[0].new_data.count === before && snap[0].new_data.rows.length === before);
  ok("member_since kept after drop", (await q(`select member_since from profiles where id=$1`, [fay]))[0].member_since !== null);
  ok("members still work after drop", (await as(c, () => q(`select count(*)::int n from members`)))[0].n >= 1);
  await db.exec(readFileSync(`${dir}/${readdirSync(dir).sort().find((f) => LATE.test(f))}`, "utf8"));
  ok("017 re-run is a no-op", (await q(`select count(*)::int n from audit_log where action='membership_applications.archived'`))[0].n === 1);
}

// --- 019: service_role (secret key) can use every public table, sequence and function
{
  const tables = (await q(`select tablename from pg_tables where schemaname='public' order by 1`)).map((r) => r.tablename);
  const missing = (await q(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='public' and c.relkind in ('r','v','p')
       and not (has_table_privilege('service_role', c.oid, 'select') and (c.relkind='v' or has_table_privilege('service_role', c.oid, 'insert,update,delete')))`)).map((r) => r.relname);
  ok(`019: service_role has table privileges on all ${tables.length} tables + views (missing: ${missing.join(",") || "none"})`, tables.length > 10 && missing.length === 0);
  const noExec = (await q(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public' and not has_function_privilege('service_role', p.oid, 'execute')`)).map((r) => r.proname);
  ok(`019: service_role can execute every public function (missing: ${noExec.join(",") || "none"})`, noExec.length === 0);
  await db.exec("set role service_role");
  try {
    ok("019: service_role reads members + email_queue", Array.isArray(await q(`select id from members limit 1`)) && Array.isArray(await q(`select id from email_queue limit 1`)));
    const qid = (await q(`insert into email_queue (to_address, subject, html, kind) values ('t@x.test','s','<p>h</p>','test') returning id`))[0].id;
    ok("019: service_role queues + updates mail", qid > 0 && (await q(`update email_queue set last_error='x' where id=$1 returning id`, [qid])).length === 1);
    await q(`delete from email_queue where id=$1`, [qid]);
    await q(`select public.current_position_of($1)`, [c]);
    ok("019: service_role calls current_position_of (revoked from public)", true);
    await throws("019: audit_log still append-only for service_role", () => q(`delete from audit_log`), /append-only|not allowed|immutable/i);
  } catch (err) { ok(`019: service_role access -> ${err.message}`, false); }
  finally { await db.exec("reset role"); }
  ok("019: anon still can't read email_queue", !(await q(`select has_table_privilege('anon','public.email_queue','select') x`))[0].x);
  ok("019: authenticated still can't read email_queue", !(await q(`select has_table_privilege('authenticated','public.email_queue','select') x`))[0].x);
  await db.exec(`create table public.zz_future (id int)`);
  ok("019: tables created later are granted to service_role", (await q(`select has_table_privilege('service_role','public.zz_future','select,insert') x`))[0].x);
  await db.exec(`drop table public.zz_future`);
}

// --- 020: committee members without an account (committee_people)
{
  const asC = (s, p) => as(c, () => q(s, p));
  await throws("020: non-manager can't add a name-only person", () => as(b, () => q(`insert into committee_people (full_name) values ('Rahim Uddin')`)), /row-level security/);
  await throws("020: anon can't add a name-only person", () => as(null, () => q(`insert into committee_people (full_name) values ('Rahim Uddin')`)), /permission denied/);
  const rahim = (await asC(`insert into committee_people (full_name, department, batch, email) values ('Rahim Uddin','CSE','55','rahim@old.test') returning id`))[0].id;
  ok("020: manager adds a name-only person (created_by = them)", (await q(`select created_by from committee_people where id=$1`, [rahim]))[0].created_by === c);
  ok("020: insert audit-logged", (await q(`select count(*)::int n from audit_log where action='committee_people.insert' and target_id=$1 and actor_id=$2`, [rahim, c]))[0].n === 1);
  await throws("020: name required", () => asC(`insert into committee_people (full_name) values (' ')`), /check/);
  await throws("020: photo must be http(s)", () => asC(`insert into committee_people (full_name, photo_url) values ('X Y','javascript:alert(1)')`), /check/);
  await throws("020: term needs exactly one holder (none)", () => q(`insert into committee_terms (position_id, term_label) values ($1,'x')`, [pos["HR Secretary"]]), /committee_terms_one_holder/);
  await throws("020: term needs exactly one holder (both)", () => q(`insert into committee_terms (member_id, committee_person_id, position_id, term_label) values ($1,$2,$3,'x')`, [e, rahim, pos["HR Secretary"]]), /committee_terms_one_holder/);
  // past term for rahim (2023-24) via a manager
  ok("020: manager assigns a term to a name-only person", (await asC(`insert into committee_terms (committee_person_id, position_id, term_label, start_date, end_date) values ($1,$2,'2023-24','2023-07-01','2024-06-30') returning id`, [rahim, pos["HR Secretary"]])).length === 1);
  await throws("020: manager can't give a name-only person a tier 1-2 term", () => asC(`insert into committee_terms (committee_person_id, position_id, term_label, start_date, end_date) values ($1,$2,'2019-20','2019-07-01','2020-06-30')`, [rahim, pos["Vice President"]]), /row-level security/);
  await throws("020: President single holder counts name-only people", () => q(`insert into committee_terms (committee_person_id, position_id, term_label) values ($1,$2,'2026-27')`, [rahim, pos.President]), /already has 1/);
  const pres = (await q(`insert into committee_terms (committee_person_id, position_id, term_label, start_date, end_date) values ($1,$2,'2018-19','2018-07-01','2019-06-30') returning id`, [rahim, pos.President]))[0].id;
  await throws("020: ...and a member can't overlap a name-only President", () => q(`insert into committee_terms (member_id, position_id, term_label, start_date, end_date) values ($1,$2,'x','2019-01-01','2019-03-01')`, [e, pos.President]), /already has 1/);
  // create with term in one call
  const kar = (await asC(`select create_committee_person_with_term('Karim Sheikh', 'https://x.test/k.jpg', 'EEE', '52', '', $1, '2023-24', '2023-07-01', '2024-06-30') id`, [pos["Sports Secretary"]]))[0].id;
  ok("020: create_committee_person_with_term adds person + term", (await q(`select count(*)::int n from committee_terms where committee_person_id=$1`, [kar]))[0].n === 1 && (await q(`select email from committee_people where id=$1`, [kar]))[0].email === null);
  await throws("020: create_with_term is atomic (tier 2 refused, no orphan person)", () => asC(`select create_committee_person_with_term('Orphan Person', null, null, null, null, $1, 'x', '2015-01-01', '2015-02-01')`, [pos["Vice President"]]), /row-level security/);
  ok("020: ...no orphan left behind", (await q(`select count(*)::int n from committee_people where full_name='Orphan Person'`))[0].n === 0);
  await throws("020: non-manager can't call create_with_term", () => as(b, () => q(`select create_committee_person_with_term('Z Z', null, null, null, null, $1, 'x', '2015-01-01', null)`, [pos["HR Secretary"]])), /Not allowed/);
  // public reads
  const pub = await as(null, () => q(`select id, full_name, photo_url, department, batch from committee_people`));
  ok("020: public sees term holders only", pub.some((r) => r.id === rahim) && pub.some((r) => r.id === kar));
  await throws("020: public can't read email", () => as(null, () => q(`select email from committee_people`)), /permission denied/);
  const lone = (await asC(`insert into committee_people (full_name) values ('No Term Yet') returning id`))[0].id;
  ok("020: person without a term hidden from public", !(await as(null, () => q(`select id from committee_people`))).some((r) => r.id === lone));
  ok("020: ...but visible to managers", (await asC(`select id from committee_people where id=$1`, [lone])).length === 1);
  const past = await as(null, () => q(`select * from committee_by_term('2023-24')`));
  const rr = past.find((r) => r.full_name === "Rahim Uddin");
  ok("020: past committee tree shows the name-only person", rr && rr.position_name === "HR Secretary" && rr.department === "CSE" && rr.batch === "55" && rr.email === null && rr.phone === null);
  ok("020: photo comes through as avatar_url", past.find((r) => r.full_name === "Karim Sheikh")?.avatar_url === "https://x.test/k.jpg");
  ok("020: past_committee_terms counts them", (await as(null, () => q(`select people from past_committee_terms() where term_label='2023-24'`)))[0]?.people === 2);
  const cur = (await q(`insert into committee_terms (committee_person_id, position_id, term_label) values ($1,$2,'2026-27') returning id`, [lone, pos["Research Secretary"]]))[0].id;
  ok("020: current committee includes a name-only person", (await as(null, () => q(`select full_name from current_committee()`))).some((r) => r.full_name === "No Term Yet"));
  ok("020: site_stats committee counts them", (await q(`select committee from site_stats()`))[0].committee >= 3);
  // admin read models
  const cand = await asC(`select * from committee_candidates('rahim')`);
  ok("020: candidates include name-only people", cand.some((r) => r.id === rahim && r.kind === "person" && r.email === "rahim@old.test"));
  ok("020: candidates still include members", (await asC(`select * from committee_candidates('dave')`)).some((r) => r.id === d && r.kind === "member"));
  const adm = await asC(`select * from committee_terms_admin()`);
  ok("020: committee_terms_admin shows name-only terms", adm.some((r) => r.committee_person_id === rahim && r.full_name === "Rahim Uddin" && r.member_id === null && r.can_edit === true));
  ok("020: ...tier 1 name-only term is super admin only", adm.find((r) => r.id === pres)?.can_edit === false);
  const ppl = await asC(`select * from committee_people_admin()`);
  ok("020: committee_people_admin lists people + term counts", ppl.find((r) => r.id === rahim)?.terms === 2 && ppl.find((r) => r.id === lone)?.terms === 1);
  await throws("020: committee_people_admin needs committee.manage", () => as(b, () => q(`select * from committee_people_admin()`)), /Not allowed/);
  // edit + delete
  ok("020: manager edits a name-only person", (await asC(`update committee_people set batch='56', linkedin_url='https://linkedin.com/in/rahim' where id=$1 returning id`, [rahim])).length === 1);
  ok("020: edit audit-logged", (await q(`select count(*)::int n from audit_log where action='committee_people.update' and target_id=$1`, [rahim]))[0].n === 1);
  ok("020: non-manager can't edit", (await as(b, () => q(`update committee_people set batch='1' where id=$1 returning id`, [rahim]))).length === 0);
  await throws("020: delete blocked while they hold a term", () => asC(`delete from committee_people where id=$1`, [kar]), /still holds 1 committee term/);
  await asC(`delete from committee_terms where committee_person_id=$1`, [kar]);
  ok("020: delete allowed once terms are gone (audited)", (await asC(`delete from committee_people where id=$1 returning id`, [kar])).length === 1
    && (await q(`select count(*)::int n from audit_log where action='committee_people.delete' and target_id=$1`, [kar]))[0].n === 1);
  // storage
  ok("020: manager uploads a committee photo to avatars/committee/", (await asC(`insert into storage.objects (bucket_id, name) values ('avatars','committee/p1.jpg') returning id`)).length === 1);
  await throws("020: non-manager can't upload to avatars/committee/", () => as(b, () => q(`insert into storage.objects (bucket_id, name) values ('avatars','committee/p2.jpg')`)), /row-level security/);
  // linking
  await throws("020: non-manager can't link", () => as(b, () => q(`select link_committee_person($1,$2)`, [rahim, e])), /Not allowed/);
  await throws("020: manager can't link a tier 1 term (super admin only)", () => asC(`select link_committee_person($1,$2)`, [rahim, e]), /Only a super admin/);
  await throws("020: manager can't link onto own account", () => asC(`select link_committee_person($1,$2)`, [lone, c]), /your own account/);
  ok("020: failed link changes nothing", (await q(`select count(*)::int n from committee_terms where committee_person_id=$1`, [rahim]))[0].n === 2);
  ok("020: manager links a non-tier-1/2 person", (await asC(`select link_committee_person($1,$2) n`, [lone, e]))[0].n.terms_moved === 1);
  ok("020: ...terms moved, person removed", (await q(`select count(*)::int n from committee_terms where id=$1 and member_id=$2 and committee_person_id is null`, [cur, e]))[0].n === 1
    && (await q(`select count(*)::int n from committee_people where id=$1`, [lone]))[0].n === 0);
  const lk = await q(`select actor_id, new_data from audit_log where action='committee_people.link' and target_id=$1`, [lone]);
  ok("020: link audit-logged with the person snapshot", lk.length === 1 && lk[0].actor_id === c && lk[0].new_data.profile_id === e && lk[0].new_data.terms_moved === 1 && lk[0].new_data.person.full_name === "No Term Yet");
  ok("020: super admin links the President", (await as(sam, () => q(`select link_committee_person($1,$2) n`, [rahim, e])))[0].n.terms_moved === 2);
  ok("020: past tree now shows the account's name", (await as(null, () => q(`select full_name from committee_by_term('2023-24')`))).some((r) => r.full_name === "erin"));
  await q(`delete from committee_terms where id in ($1,$2)`, [pres, cur]);
  await q(`delete from committee_terms where member_id=$1 and term_label='2023-24'`, [e]);
}

// --- 022: one-click approval (verify + approve in one transaction)
{
  const u = {};
  for (const n of ["oc1", "oc2", "oc3"]) u[n] = (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [`${n}@x.test`, { full_name: n }]))[0].id;
  await applyM(u.oc1, { trx: "ONECLICK01", email: "oc1@outlook.com" });
  await applyM(u.oc2, { trx: "ONECLICK02" });
  await applyM(u.oc3, { trx: "ONECLICK03" });
  const audits = async (id, action) => (await q(`select count(*)::int n from audit_log where action=$2 and target_id=$1`, [id, action]))[0].n;
  await throws("022: non-reviewer can't one-click approve", () => as(b, () => q(`select verify_and_approve_member($1, 'ONECLICK01')`, [u.oc1])), /Not allowed/);
  await throws("022: anon can't call it", () => as(null, () => q(`select verify_and_approve_member($1, 'ONECLICK01')`, [u.oc1])), /permission denied/);
  await throws("022: can't approve own application", () => as(c, () => q(`select verify_and_approve_member($1, 'TRX00000CC')`, [c])), /own/);
  await throws("022: TrxID changed since the reviewer looked -> refused", () => as(c, () => q(`select verify_and_approve_member($1, 'ONECLICK99')`, [u.oc1])), /payment details changed/);
  ok("022: refused call left it unverified + pending", (await q(`select status, payment_verified_at from members where id=$1`, [u.oc1]))[0].payment_verified_at === null);
  const code = (await as(c, () => q(`select verify_and_approve_member($1, ' oneclick01 ') as c`, [u.oc1])))[0].c;
  const r = (await q(`select status, member_code, payment_verified_by, payment_verified_at, approved_by from members where id=$1`, [u.oc1]))[0];
  ok(`022: one call verifies + approves (${code})`, /^DSC-\d{4}-\d{4}$/.test(code) && r.member_code === code && r.status === "active"
    && r.payment_verified_by === c && r.payment_verified_at !== null && r.approved_by === c);
  ok("022: both actions audited", (await audits(u.oc1, "members.verify_payment")) === 1 && (await audits(u.oc1, "members.approve")) === 1);
  await throws("022: not pending any more", () => as(c, () => q(`select verify_and_approve_member($1, 'ONECLICK01')`, [u.oc1])), /Only pending/);
  // Already verified the old way: approve doesn't verify (or audit) it twice.
  await as(c, () => q(`select verify_payment($1)`, [u.oc2]));
  await as(c, () => q(`select verify_and_approve_member($1, 'ONECLICK02')`, [u.oc2]));
  ok("022: previously verified -> approved, verification not repeated", (await audits(u.oc2, "members.verify_payment")) === 1
    && (await audits(u.oc2, "members.approve")) === 1 && (await q(`select status from members where id=$1`, [u.oc2]))[0].status === "active");
  // Old two-step path still works.
  await as(c, () => q(`select verify_payment($1)`, [u.oc3]));
  ok("022: old verify_payment + approve_member still work", /^DSC-/.test((await as(c, () => q(`select approve_member($1) as c`, [u.oc3])))[0].c));
}

// --- 023: photo rules, roles in the member directory, linking with photos
{
  const SB = "https://proj.supabase.co/storage/v1/object/public/avatars";
  const G = (n) => `https://lh3.googleusercontent.com/a/${n}`;
  const mkUser = async (n, pic) => (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [`${n}@x.test`, pic ? { full_name: n, picture: pic } : { full_name: n }]))[0].id;
  const prof = async (id) => (await q(`select avatar_url, google_avatar_url, custom_avatar_url, pending_avatar_url from profiles where id=$1`, [id]))[0];
  const memberPhoto = async (id) => (await q(`select photo_url from members where id=$1`, [id]))[0].photo_url;
  const audits = async (id, action) => (await q(`select count(*)::int n from audit_log where action=$2 and target_id=$1`, [id, action]))[0].n;

  // General member: always the Google photo
  const gen = await mkUser("ph_gen", G("gen"));
  ok("023: new account uses its Google photo", (await prof(gen)).avatar_url === G("gen") && (await prof(gen)).google_avatar_url === G("gen"));
  await applyM(gen, { trx: "PHOTO00001" });
  ok("023: membership photo = Google photo", (await memberPhoto(gen)) === G("gen"));
  await q(`update auth.users set raw_user_meta_data = $2 where id=$1`, [gen, { full_name: "ph_gen", picture: G("gen2") }]);
  ok("023: a new Google photo at sign-in flows to profile + membership", (await prof(gen)).avatar_url === G("gen2") && (await memberPhoto(gen)) === G("gen2"));
  await throws("023: general member can't set a photo", () => as(gen, () => q(`select set_profile_photo($1, $2)`, [gen, `${SB}/${gen}/me.jpg`])), /Only current committee members/);
  await throws("023: avatar_url can't be written directly", () => as(gen, () => q(`update profiles set avatar_url=$2 where id=$1`, [gen, `${SB}/${gen}/me.jpg`])), /permission denied/);
  await throws("023: members.photo_url can't override it", async () => {
    await as(gen, () => q(`update members set photo_url=$2 where id=$1`, [gen, "https://example.com/x.jpg"]));
    if ((await memberPhoto(gen)) !== G("gen2")) return; throw new Error("ignored (photo stays the Google one)");
  }, /ignored/);

  // Current committee member: may upload and change their own
  const ec = await mkUser("ph_ec", G("ec"));
  await applyM(ec, { trx: "PHOTO00002" });
  await term(ec, "Joint Secretary");
  ok("023: committee member uploads to own folder", (await as(ec, () => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1) returning name`, [`${ec}/me.jpg`]))).length === 1);
  ok("023: sets own photo (nothing replaced)", (await as(ec, () => q(`select set_profile_photo($1, $2) r`, [ec, `${SB}/${ec}/me.jpg`])))[0].r === null);
  ok("023: custom photo on profile + membership (ID card/admin list)", (await prof(ec)).avatar_url === `${SB}/${ec}/me.jpg` && (await memberPhoto(ec)) === `${SB}/${ec}/me.jpg`);
  await throws("023: only the club's uploads", () => as(ec, () => q(`select set_profile_photo($1, $2)`, [ec, "https://evil.example/x.jpg"])), /club's uploads/);
  await throws("023: not someone else's folder", () => as(ec, () => q(`select set_profile_photo($1, $2)`, [ec, `${SB}/${gen}/x.jpg`])), /club's uploads/);
  await throws("023: non-manager can't change another committee member's photo", () => as(b, () => q(`select set_profile_photo($1, $2)`, [ec, `${SB}/committee/x.jpg`])), /Only current committee members/);
  ok("023: committee.manage changes a committee member's photo (returns the replaced one)",
    (await as(c, () => q(`select set_profile_photo($1, $2) r`, [ec, `${SB}/committee/ec.jpg`])))[0].r === `${SB}/${ec}/me.jpg`
    && (await prof(ec)).avatar_url === `${SB}/committee/ec.jpg`);
  await throws("023: ...but not a general member's", () => as(c, () => q(`select set_profile_photo($1, $2)`, [gen, `${SB}/committee/g.jpg`])), /Only current committee members/);
  ok("023: photo changes audit-logged", (await audits(ec, "profiles.photo")) === 2);

  // Roles in the member directory
  const dir = async (args = "") => as(c, () => q(`select * from member_directory(p_limit => 500${args})`));
  const byId = (rows, id) => rows.find((r) => r.id === id);
  let rows = await dir(", p_role => 'committee'");
  ok("023: Committee filter = current position holders", rows.some((r) => r.id === ec) && !rows.some((r) => r.id === gen)
    && byId(rows, ec).position_name === "Joint Secretary" && typeof byId(rows, ec).position_tier === "number");
  rows = await dir(", p_sort => 'role'");
  ok("023: role sort puts current committee first", rows[0].position_name !== null && rows.findIndex((r) => r.id === ec) < rows.findIndex((r) => r.id === gen));
  const counts = Object.fromEntries((await as(c, () => q(`select * from member_status_counts()`))).map((r) => [r.status, Number(r.n)]));
  ok(`023: counts include committee (${counts.committee})`, counts.committee >= 1);
  await q(`update committee_terms set start_date='2020-01-01', end_date='2020-12-31' where member_id=$1`, [ec]);
  rows = await dir();
  ok("023: past term -> Past EC", byId(rows, ec).past_ec === true && byId(rows, ec).position_name === null && byId(rows, gen).past_ec === false);
  await throws("023: past committee member can't change own photo any more", () => as(ec, () => q(`select set_profile_photo($1, null)`, [ec])), /Only current committee members/);
  await throws("023: ...nor upload", () => as(ec, () => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${ec}/new.jpg`])), /row-level security/);
  ok("023: super admin flag in the directory", byId(rows, gen).is_super_admin === false);

  // Linking a name-only person: photo applied or offered
  const person = async (name, photo) => {
    const id = (await q(`insert into committee_people (full_name, photo_url) values ($1, $2) returning id`, [name, photo]))[0].id;
    await q(`insert into committee_terms (committee_person_id, position_id, term_label) values ($1, $2, '2026-27')`, [id, pos["Joint Secretary"]]);
    return id;
  };
  const bare = await mkUser("ph_bare");
  ok("023: account without a Google photo has none", (await prof(bare)).avatar_url === null);
  const p1 = await person("Bare Person", `${SB}/committee/bare.jpg`);
  const r1 = (await as(c, () => q(`select link_committee_person($1, $2) r`, [p1, bare])))[0].r;
  ok(`023: no photo on the account -> club photo used (${JSON.stringify(r1)})`, r1.photo === "applied" && r1.terms_moved === 1 && (await prof(bare)).avatar_url === `${SB}/committee/bare.jpg`);
  ok("023: name-only record removed", (await q(`select count(*)::int n from committee_people where id=$1`, [p1]))[0].n === 0);

  const has = await mkUser("ph_has", G("has"));
  const p2 = await person("Has Photo", `${SB}/committee/club1.jpg`);
  const r2 = (await as(c, () => q(`select link_committee_person($1, $2) r`, [p2, has])))[0].r;
  const ph = await prof(has);
  ok(`023: account has a photo -> kept, club photo pending (${JSON.stringify(r2)})`, r2.photo === "pending" && ph.avatar_url === G("has") && ph.pending_avatar_url === `${SB}/committee/club1.jpg`);
  ok("023: link audit records the photo outcome", (await q(`select new_data from audit_log where action='committee_people.link' and target_id=$1`, [p2]))[0].new_data.photo === "pending");
  await throws("023: only the person chooses", () => as(c, () => q(`select resolve_photo_choice(true)`)), /no photo choice/);
  ok("023: 'Use the club's photo' -> avatar = club photo, nothing to delete (was Google)",
    (await as(has, () => q(`select resolve_photo_choice(true) r`)))[0].r === null && (await prof(has)).avatar_url === `${SB}/committee/club1.jpg` && (await prof(has)).pending_avatar_url === null);
  const p3 = await person("Has Photo Again", `${SB}/committee/club2.jpg`);
  await as(c, () => q(`select link_committee_person($1, $2)`, [p3, has]));
  ok("023: 'Keep mine' -> unchanged, the club photo is returned for deletion",
    (await as(has, () => q(`select resolve_photo_choice(false) r`)))[0].r === `${SB}/committee/club2.jpg` && (await prof(has)).avatar_url === `${SB}/committee/club1.jpg`);
  ok("023: choices audit-logged", (await audits(has, "profiles.photo_choice")) === 2);
  await throws("023: one-time: nothing left to choose", () => as(has, () => q(`select resolve_photo_choice(true)`)), /no photo choice/);
  await q(`delete from committee_terms where member_id = any($1)`, [[ec, bare, has]]);
}

// --- 024: Google photo on sign-up (blank avatar_url doesn't hide picture), every sign-in, backfill
{
  const P = (n) => `https://lh3.googleusercontent.com/a/${n}=s96-c`;
  const pic = (id) => q(`select avatar_url, google_avatar_url from profiles where id=$1`, [id]).then((r) => r[0]);
  const u1 = (await q(`insert into auth.users (email, raw_user_meta_data) values ('pic1@x.test', $1) returning id`, [{ name: "Pic One", avatar_url: "", picture: P("one") }]))[0].id;
  ok("024: sign-up uses picture when avatar_url is blank", (await pic(u1)).avatar_url === P("one") && (await pic(u1)).google_avatar_url === P("one"));
  const u2 = (await q(`insert into auth.users (email, raw_user_meta_data) values ('pic2@x.test', '{}') returning id`))[0].id;
  ok("024: sign-up without a photo -> null (initials)", (await pic(u2)).avatar_url === null);
  // Photo appears in metadata without the column being touched by the sign-in update: simulate an out-of-band change, then a sign-in.
  await q(`alter table auth.users disable trigger on_auth_user_photo_sync`);
  await q(`update auth.users set raw_user_meta_data = $2 where id=$1`, [u2, { picture: P("two") }]);
  await q(`alter table auth.users enable trigger on_auth_user_photo_sync`);
  ok("024: (stale until sign-in)", (await pic(u2)).avatar_url === null);
  await q(`update auth.users set last_sign_in_at = now() where id=$1`, [u2]);
  ok("024: every sign-in refreshes the Google photo", (await pic(u2)).avatar_url === P("two"));
  await q(`update auth.users set raw_user_meta_data = $2 where id=$1`, [u2, { avatar_url: P("three"), picture: P("two") }]);
  ok("024: avatar_url preferred over picture", (await pic(u2)).avatar_url === P("three"));
  // The migration's backfill statement fills profiles with no Google photo.
  await q(`alter table auth.users disable trigger on_auth_user_photo_sync`);
  await q(`update auth.users set raw_user_meta_data = $2 where id=$1`, [u1, { picture: P("back") }]);
  await q(`alter table auth.users enable trigger on_auth_user_photo_sync`);
  await q(`update profiles set google_avatar_url = null where id=$1`, [u1]);
  ok("024: (emptied)", (await pic(u1)).avatar_url === null);
  const sqlText = (await import("node:fs")).readFileSync(new URL("../../supabase/migrations/20261212000024_google_avatar_refresh.sql", import.meta.url), "utf8");
  await db.exec(sqlText);
  ok("024: backfill fills empty avatars from auth.users metadata", (await pic(u1)).avatar_url === P("back"));
  ok("024: migration is re-runnable and keeps others", (await pic(u2)).avatar_url === P("three"));
}

// --- 021: every single-column foreign key has an index; filter indexes exist
{
  const unindexed = (await q(`
    select c.conrelid::regclass::text || '.' || a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace and array_length(c.conkey, 1) = 1
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])`)).map((r) => r.col);
  ok(`021: no unindexed foreign keys (${unindexed.join(", ") || "none"})`, unindexed.length === 0);
  const names = (await q(`select indexname from pg_indexes where schemaname = 'public'`)).map((r) => r.indexname);
  ok("021: filter indexes (term label, audit action, public announcements)",
    ["committee_terms_label_idx", "audit_log_action_created_idx", "announcements_public_feed_idx"].every((n) => names.includes(n)));
  const plan = (await q(`explain select * from committee_terms where term_label = '2026-27'`)).map((r) => r["QUERY PLAN"]).join(" ");
  ok(`021: term label lookup can use its index (${plan.slice(0, 60)})`, /committee_terms_label_idx/.test(plan));
}

// --- 025: hot-query indexes exist and are usable
{
  const names = (await q(`select indexname from pg_indexes where schemaname = 'public'`)).map((r) => r.indexname);
  ok("025: indexes created", ["committee_terms_member_dates_idx", "email_queue_pending_idx", "email_queue_sending_idx", "profiles_super_admin_idx"].every((n) => names.includes(n)));
  await q(`set enable_seqscan = off`);
  const plan = (await q(`explain select 1 from email_queue where status = 'pending' and send_after <= now() order by priority desc, send_after, id limit 20`)).map((r) => r["QUERY PLAN"]).join(" ");
  ok(`025: mail claim can use the pending index (${plan.slice(0, 70)})`, /email_queue_pending_idx/.test(plan));
  const plan2 = (await q(`explain select 1 from committee_terms where member_id = $1 and start_date <= current_date and (end_date is null or end_date >= current_date)`, [a])).map((r) => r["QUERY PLAN"]).join(" ");
  ok(`025: term lookup by member uses an index (${plan2.slice(0, 70)})`, /Index|Bitmap/.test(plan2));
  await q(`reset enable_seqscan`);
}

// --- 026: settings.manage (Treasurer by default); site_settings updates need it
{
  ok("026: settings.manage exists", (await q(`select count(*)::int n from permissions where key='settings.manage'`))[0].n === 1);
  ok("026: only Treasurer seeded with it", JSON.stringify((await q(`select p.name from position_permissions pp join positions p on p.id=pp.position_id where permission_key='settings.manage'`)).map((r) => r.name)) === '["Treasurer"]');
  ok("026: Treasurer has settings.manage", await has(d, "settings.manage"));
  ok("026: GS doesn't", !(await has(c, "settings.manage")));
  ok("026: super admin has it", await has(sam, "settings.manage"));
  ok("026: Treasurer updates site_settings", (await as(d, () => q(`update site_settings set membership_fee=206 returning membership_fee`)))[0]?.membership_fee === 206);
  ok("026: Treasurer updates idle timeout", (await as(d, () => q(`update site_settings set idle_timeout_minutes=25 returning idle_timeout_minutes`)))[0]?.idle_timeout_minutes === 25);
  ok("026: GS (no settings.manage) can't", (await as(c, () => q(`update site_settings set membership_fee=1 returning id`))).length === 0);
  // positions.manage alone no longer opens site_settings, and only super admins grant settings.manage
  await q(`insert into position_permissions (position_id, permission_key) select id, 'positions.manage' from positions where name='General Secretary'`);
  ok("026: positions.manage alone can't update settings", (await as(c, () => q(`update site_settings set membership_fee=1 returning id`))).length === 0);
  await throws("026: non-super-admin can't grant settings.manage", () => as(c, () => q(`insert into position_permissions (position_id, permission_key) select id, 'settings.manage' from positions where name='General Secretary'`)), /row-level security|permission/);
  ok("026: super admin can grant it", (await as(sam, () => q(`insert into position_permissions (position_id, permission_key) select id, 'settings.manage' from positions where name='HR Secretary' returning permission_key`))).length === 1);
  await q(`delete from position_permissions where (permission_key='positions.manage' and position_id=(select id from positions where name='General Secretary')) or (permission_key='settings.manage' and position_id=(select id from positions where name='HR Secretary'))`);
  await q(`update site_settings set membership_fee=205, idle_timeout_minutes=30`);
}

// --- 027: all-day events (date only)
{
  ok("027: all_day defaults to false", (await q(`select all_day from events where slug='intro-to-pandas'`))[0].all_day === false);
  const ins = await as(a, () => q(`insert into events (slug,title,status,starts_at,ends_at,all_day) values ('sports-day','Sports day','published','2026-07-11T18:00:00Z','2026-07-12T17:59:59.999Z',true) returning all_day`));
  ok("027: manager can insert an all-day event", ins[0]?.all_day === true);
  ok("027: manager can update all_day", (await as(a, () => q(`update events set all_day=false where slug='sports-day' returning all_day`)))[0]?.all_day === false);
  ok("027: non-manager can't update all_day", (await as(b, () => q(`update events set all_day=true where slug='sports-day' returning id`))).length === 0);
  ok("027: anon reads all_day of published events", (await as(null, () => q(`select all_day from events where slug='sports-day'`))).length === 1);
  await q(`delete from events where slug='sports-day'`);
}

// --- 028: event photos, taken_on, featured; public sees photos of published events only
{
  const evId = async (slug, status, starts) => (await as(a, () => q(`insert into events (slug,title,status,starts_at,ends_at) values ($1,$1,$2,$3,$3) returning id`, [slug, status, starts])))[0].id;
  const pubEv = await evId("photo-walk", "published", "2026-11-07T20:00:00Z"); // Dhaka: 8 Nov 2026
  const draftEv = await evId("secret-shoot", "draft", "2026-12-01T04:00:00Z");
  const addPhoto = (u, cols) => as(u, () => q(`insert into gallery_photos (${Object.keys(cols).join(",")}) values (${Object.keys(cols).map((_, i) => `$${i + 1}`).join(",")}) returning id, taken_on, event_id`, Object.values(cols)));
  const img = (n) => ({ image_url: `https://x.test/${n}.jpg`, alt: n });
  const day = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : String(d).slice(0, 10));
  const [ep] = await addPhoto(a, { ...img("ev1"), event_id: pubEv });
  ok(`028: event photo dated by the event (Dhaka) (${day(ep.taken_on)})`, day(ep.taken_on) === "2026-11-08");
  const [gp] = await addPhoto(a, { ...img("gen1") });
  ok("028: general photo (no album, no event) allowed, dated", !!gp && gp.event_id === null && !!gp.taken_on);
  await addPhoto(a, { ...img("draft1"), event_id: draftEv });
  await addPhoto(a, { ...img("dated"), taken_on: "2020-01-02", featured_order: 10 });
  const albumWithEvent = (await as(a, () => q(`insert into gallery_albums (slug,title,status,event_id) values ('walk-album','Walk','published',$1) returning id`, [pubEv])))[0].id;
  const [ap] = await addPhoto(a, { ...img("alb1"), album_id: albumWithEvent });
  ok("028: album photo takes the album's event", ap.event_id === pubEv);
  const anonSees = (await as(null, () => q(`select alt from gallery_photos where alt in ('ev1','gen1','draft1','dated','alb1') order by alt`))).map((r) => r.alt).join();
  ok(`028: anon sees published-event + general photos, not draft-event ones (${anonSees})`, anonSees === "alb1,dated,ev1,gen1");
  const feed = await as(null, () => q(`select alt, event_slug, public_visible from gallery_photo_feed where alt in ('ev1','draft1')`));
  ok("028: anon feed has no draft-event rows", feed.length === 1 && feed[0].event_slug === "photo-walk" && feed[0].public_visible === true);
  const mgr = await as(a, () => q(`select alt, public_visible from gallery_photo_feed where alt='draft1'`));
  ok("028: manager sees the draft-event photo, flagged not public", mgr.length === 1 && mgr[0].public_visible === false);
  await throws("028: non-manager can't add photos", () => addPhoto(b, { ...img("hack") }), /row-level security/);
  ok("028: non-manager can't feature a photo", (await as(b, () => q(`update gallery_photos set featured_order=1 where alt='gen1' returning id`))).length === 0);
  ok("028: manager can feature + date a photo", (await as(a, () => q(`update gallery_photos set featured_order=20, taken_on='2026-10-01' where alt='gen1' returning id`))).length === 1);
  await throws("028: taken_on can't be cleared", () => as(a, () => q(`update gallery_photos set taken_on=null where alt='gen1'`)), /null/);
  const st = (await q(`select photos from site_stats()`))[0].photos;
  const vis = (await as(null, () => q(`select count(*)::int n from gallery_photos`)))[0].n;
  ok(`028: site_stats counts public photos (${st} = ${vis})`, Number(st) === vis);
  // removing an event takes its own photos along, keeps album photos (event cleared)
  await as(a, () => q(`delete from events where id=$1`, [pubEv]));
  const left = await q(`select alt, event_id from gallery_photos where alt in ('ev1','alb1')`);
  ok("028: event delete removes its own photos, keeps album photos", left.length === 1 && left[0].alt === "alb1" && left[0].event_id === null);
  await q(`delete from gallery_photos where alt in ('gen1','draft1','dated','alb1')`);
  await q(`delete from gallery_albums where id=$1`, [albumWithEvent]);
  await q(`delete from events where id=$1`, [draftEv]);
}

// --- 029: per-person grants + Approvals badge
{
  const mk = async (n) => (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [`${n}@x.test`, { full_name: n }]))[0].id;
  const quinn = await mk("quinn029"), pat = await mk("pat029"), ray = await mk("ray029");
  const apply = (u, sid, trx) => as(u, () => q(`insert into members (student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount) values ($1,'CSE','61','2028-01-01',$2,'01712345678',$3,205) returning submitted_at`, [sid, `${sid}@x.test`, trx]));
  await q(`insert into members (id, student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount, status) values ($1,'221-15-9029','CSE','61','2028-01-01','q@x.test','01712345678','QUINN02901',205,'active')`, [quinn]);
  const hasP = (u, k) => as(u, () => q(`select public.has_permission($1) ok`, [k])).then((r) => r[0].ok);
  const badge = (u) => as(u, () => q(`select public.approvals_badge() n`)).then((r) => r[0].n);

  // per-person grants
  ok("029: plain active member has no members.approve", !(await hasP(quinn, "members.approve")));
  await throws("029: non-super-admin (GS) can't grant to a person", () => as(c, () => q(`select public.set_person_permission($1,'members.approve',true)`, [quinn])), /super admins/);
  await throws("029: can't write person_permissions directly", () => as(c, () => q(`insert into person_permissions (profile_id, permission_key) values ($1,'members.approve')`, [quinn])), /permission denied/);
  await throws("029: only active members can be granted", () => as(sam, () => q(`select public.set_person_permission($1,'members.approve',true)`, [pat])), /active members/);
  await as(sam, () => q(`select public.set_person_permission($1,'members.approve',true)`, [quinn]));
  ok("029: granted person has members.approve", await hasP(quinn, "members.approve"));
  ok("029: ...and only that key", !(await hasP(quinn, "members.edit")));
  ok("029: my_access lists it", (await as(quinn, () => q(`select public.my_access() a`)))[0].a.permissions.includes("members.approve"));
  ok("029: grant is audited", (await q(`select count(*)::int n from audit_log where action='person_permissions.insert' and actor_id=$1`, [sam]))[0].n === 1);
  ok("029: super admin lists grants", (await as(sam, () => q(`select * from person_permission_list()`))).some((r) => r.profile_id === quinn && r.permission_key === "members.approve"));
  await throws("029: GS can't list grants", () => as(c, () => q(`select * from person_permission_list()`)), /Not allowed/);
  await q(`update members set status='suspended' where id=$1`, [quinn]);
  ok("029: grant pauses while suspended", !(await hasP(quinn, "members.approve")));
  await q(`update members set status='active' where id=$1`, [quinn]);

  // badge: approvers only; opening the page clears it for everyone; new applications bring it back
  ok("029: no badge without the permission (bob)", (await badge(b)) === null);
  await throws("029: non-approver can't clear the badge", () => as(b, () => q(`select public.mark_approvals_seen()`)), /Not allowed/);
  await as(c, () => q(`select public.mark_approvals_seen()`));
  ok("029: after GS opens approvals: 0 for GS, super admin and the granted member", (await badge(c)) === 0 && (await badge(sam)) === 0 && (await badge(quinn)) === 0);
  ok("029: clearing approvals isn't audited", (await q(`select count(*)::int n from audit_log where target_table='site_settings' and new_data ? 'approvals_seen_at' and (old_data->>'approvals_seen_at') is distinct from (new_data->>'approvals_seen_at')`))[0].n === 0);
  await apply(pat, "221-15-9030", "PATAPP0291");
  ok("029: a new application shows 1 to every approver", (await badge(c)) === 1 && (await badge(quinn)) === 1 && (await badge(sam)) === 1);
  await as(quinn, () => q(`select public.mark_approvals_seen()`));
  ok("029: the granted member opening approvals clears it for all", (await badge(c)) === 0 && (await badge(sam)) === 0);
  ok("029: the application is still pending (listed)", (await q(`select status from members where id=$1`, [pat]))[0].status === "pending");
  // rejection doesn't bring it back; re-applying does
  await as(c, () => q(`select public.reject_member($1,'Wrong TrxID')`, [pat]));
  ok("029: a rejection doesn't raise the badge", (await badge(c)) === 0);
  const before = (await q(`select submitted_at from members where id=$1`, [pat]))[0].submitted_at;
  await as(pat, () => q(`update members set bkash_trxid='PATAPP0292' where id=$1`, [pat]));
  const after = (await q(`select status, submitted_at from members where id=$1`, [pat]))[0];
  ok("029: re-applying resubmits (pending, new submitted_at)", after.status === "pending" && after.submitted_at > before);
  ok("029: ...and raises the badge", (await badge(c)) === 1);
  await throws("029: applicant can't fake submitted_at", async () => {
    await as(pat, () => q(`update members set submitted_at=now() + interval '1 day' where id=$1`, [pat]));
    if ((await q(`select submitted_at from members where id=$1`, [pat]))[0].submitted_at > new Date(Date.now() + 3600e3)) throw new Error("faked");
    throw new Error("kept");
  }, /kept|permission denied/);
  await apply(ray, "221-15-9031", "RAYAPP0291");
  ok("029: two new -> 2", (await badge(c)) === 2);
  await as(sam, () => q(`select public.set_person_permission($1,'members.approve',false)`, [quinn]));
  ok("029: revoked -> no permission, no badge", !(await hasP(quinn, "members.approve")) && (await badge(quinn)) === null);
  ok("029: revoke audited", (await q(`select count(*)::int n from audit_log where action='person_permissions.delete'`))[0].n === 1);
  await q(`delete from members where id = any($1)`, [[pat, ray, quinn]]);
}

// --- 031: importing members (no form, no payment, no email)
{
  const mkUser = async (email, meta = {}) => (await q(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [email, meta]))[0].id;
  const imp = (id, o = {}) => q(`select public.import_committee_member($1,$2,$3,'SWE',$4,$5,$6,'2025-26','2025-11-27',$7) r`,
    [id, o.name ?? "Import Test", o.sid, o.batch ?? "39", o.status ?? "alumni", o.pos ? pos[o.pos] : null, o.person ?? null]).then((r) => r[0].r);
  const row = async (id) => (await q(`select m.*, m.expected_graduation::text grad, p.full_name, p.avatar_url, p.custom_avatar_url, p.google_avatar_url from members m join profiles p on p.id=m.id where m.id=$1`, [id]))[0];
  const mailBefore = (await q(`select count(*)::int n from email_queue`))[0].n;
  // What Supabase Auth does when Google is linked to an existing confirmed account at the first sign-in.
  const googleSignIn = (id, photo) => q(`update auth.users set raw_user_meta_data=$2, last_sign_in_at=now() where id=$1`, [id, { avatar_url: photo, full_name: "Google Name" }]);

  // NEW person with a position
  const n1 = await mkUser("new031@x.test");
  await throws("031: clients can't import", () => as(sam, () => imp(n1, { sid: "0242220005340001" })), /permission denied/);
  const r1 = await imp(n1, { name: "New Person", sid: "0242220005340001", pos: "Joint Secretary" });
  const m1 = await row(n1);
  ok("031: new member approved with a code from the sequence", /^DSC-\d{4}-\d{4}$/.test(m1.member_code) && r1.member_code === m1.member_code && !!m1.approved_at && !!m1.verify_code);
  ok("031: unknown fields stay empty, fee waived", m1.grad === null && m1.phone === null && m1.bkash_trxid === null && m1.fee_amount === null && m1.fee_waived && m1.consented_at === null);
  ok("031: name set, no photo yet", m1.full_name === "New Person" && m1.avatar_url === null);
  const auditN = async () => (await q(`select count(*)::int n from audit_log`))[0].n;
  const a0 = await auditN();
  ok("031: second import changes nothing", JSON.stringify(await imp(n1, { name: "Other Name", sid: "0242220005340001", pos: "Joint Secretary" })) === "{}" && (await auditN()) === a0);
  await googleSignIn(n1, "https://lh3.googleusercontent.com/n1");
  const s1 = await row(n1);
  ok("031: first Google sign-in brings the photo, keeps the name", s1.avatar_url === "https://lh3.googleusercontent.com/n1" && s1.photo_url === s1.avatar_url && s1.full_name === "New Person");
  const acc = (await as(n1, () => q(`select my_access() a`)))[0].a;
  ok("031: alumni with a current position keep its permissions", acc.member_status === "alumni" && acc.on_committee && acc.permissions.includes("members.approve"));

  // UPGRADE: name-only entry with a photo and a past term
  const person = (await q(`insert into committee_people (full_name, photo_url, department) values ('Site Name','https://x.test/storage/v1/object/public/avatars/committee/a.jpg','SWE') returning id`))[0].id;
  await q(`insert into committee_terms (committee_person_id, position_id, term_label, start_date, end_date) values ($1,$2,'2025-26','2025-11-27',null), ($1,$3,'2020-21','2020-01-01','2020-12-31')`, [person, pos["Vice President"], pos["Sports Secretary"]]);
  const n2 = await mkUser("up031@x.test");
  await imp(n2, { name: "Sheet Name", sid: "221-35-9031", batch: "37", pos: "Research Secretary", person });
  await googleSignIn(n2, "https://lh3.googleusercontent.com/n2");
  const m2 = await row(n2);
  ok("031: upgraded person keeps the site name and photo after Google sign-in", m2.full_name === "Site Name" && m2.avatar_url.endsWith("/avatars/committee/a.jpg") && m2.google_avatar_url.endsWith("/n2"));
  const t2 = await q(`select p.name, t.term_label from committee_terms t join positions p on p.id=t.position_id where t.member_id=$1 order by t.start_date`, [n2]);
  ok("031: past term untouched, current position changed", JSON.stringify(t2) === JSON.stringify([{ name: "Sports Secretary", term_label: "2020-21" }, { name: "Research Secretary", term_label: "2025-26" }]));
  ok("031: name-only entry gone, once in the tree", (await q(`select 1 from committee_people where id=$1`, [person])).length === 0 && (await q(`select * from current_committee()`)).filter((x) => x.full_name === "Site Name").length === 1);

  // EXISTING: only position + status
  const n3 = await mkUser("old031@x.test", { avatar_url: "https://lh3.googleusercontent.com/n3", full_name: "Old Name" });
  await q(`insert into members (id, student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount, status, member_code) values ($1,'221-15-9032','CSE','61','2099-01-01','o@x.test','01712345678','OLDIMP0311',205,'active','DSC-2025-9031')`, [n3]);
  await q(`insert into committee_terms (member_id, position_id, term_label, start_date) values ($1,$2,'2025-26','2025-11-27')`, [n3, pos["Cultural Secretary"]]);
  await imp(n3, { name: "Sheet", sid: "999-99-999", batch: "39", pos: "Sports Secretary" });
  const m3x = await row(n3);
  ok("031: existing member keeps code, ID, name, payment", m3x.member_code === "DSC-2025-9031" && m3x.student_id === "221-15-9032" && m3x.full_name === "Old Name" && m3x.bkash_trxid === "OLDIMP0311" && !m3x.fee_waived);
  ok("031: ...and gets the new status, fixed because the date disagrees", m3x.status === "alumni" && m3x.manual_status === "alumni" && m3x.grad === "2099-01-01");

  // Title only: same position as someone with full access, none of its permissions
  const n5 = await mkUser("title031@x.test"), n6 = await mkUser("full031@x.test");
  await q(`select public.import_committee_member($1,'Title Only','242310005349031','SWE','40','alumni',$2,'2025-26','2025-11-27',null,true)`, [n5, pos["Development Secretary"]]);
  await imp(n6, { sid: "232-35-9036", batch: "41", status: "active", pos: "Development Secretary" });
  const acc5 = (await as(n5, () => q(`select my_access() a, has_permission('resources.post') h`)))[0], acc6 = (await as(n6, () => q(`select my_access() a, has_permission('resources.post') h`)))[0];
  ok("031: title-only holder is on the committee without permissions", acc5.a.on_committee && acc5.a.permissions.length === 0 && !acc5.h);
  ok("031: another holder of the same position keeps them", acc6.a.permissions.includes("resources.post") && acc6.h);

  // Regular member, active, no position
  const n4 = await mkUser("reg031@x.test");
  await imp(n4, { sid: "232-35-9031", batch: "41", status: "active" });
  ok("031: regular member has no term", (await q(`select 1 from committee_terms where member_id=$1`, [n4])).length === 0);

  await q(`select refresh_alumni_status()`);
  ok("031: the nightly job leaves imported members alone", (await row(n1)).status === "alumni" && (await row(n3)).status === "alumni" && (await row(n4)).status === "active");
  await as(c, () => q(`select suspend_member($1,'test reason')`, [n1]));
  ok("031: unsuspending restores alumni", (await as(c, () => q(`select unsuspend_member($1) s`, [n1])))[0].s === "alumni");
  const upd = (id, sid, grad) => as(c, () => q(`select admin_update_member($1,$2,'SWE','41',$3) s`, [id, sid, grad])).then((r) => r[0].s);
  ok("031: details can be edited without a graduation month", (await upd(n4, "232-35-9033", null)) === "active" && (await row(n4)).student_id === "232-35-9033");
  await throws("031: a known graduation month can't be emptied", () => as(c, () => q(`select admin_update_member($1,'221-15-9032','CSE','61',null)`, [n3])), /required/);
  ok("031: entering a date hands the status back to it", (await upd(n4, "232-35-9033", "2020-01-01")) === "alumni" && (await row(n4)).manual_status === null);

  const app = await mkUser("app031@x.test");
  await throws("031: applicants still need payment details", () => as(app, () => q(`insert into members (student_id, department, batch, expected_graduation, university_email) values ('221-15-9034','CSE','61','2028-01-01','a@x.test')`)), /members_payment_or_waived/);
  await throws("031: applicants can't waive the fee", () => as(app, () => q(`insert into members (student_id, department, batch, expected_graduation, university_email, fee_waived) values ('221-15-9034','CSE','61','2028-01-01','a@x.test',true)`)), /permission denied/);
  ok("031: no email queued", (await q(`select count(*)::int n from email_queue`))[0].n === mailBefore);
}

// --- 032: dismiss the committee + thank-you email
{
  const boss = (await q(`select id from profiles where is_super_admin limit 1`))[0].id;
  const u = {};
  for (const n of ["p32", "q32"]) u[n] = (await q(`insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id`, [`${n}@x.test`, { full_name: n }]))[0].id;
  // Start from a known current committee: two accounts and one name-only person.
  await q(`update committee_terms set end_date = current_date - 1, start_date = least(start_date, current_date - 1) where end_date is null or end_date >= current_date`);
  const add = (col, id, p) => q(`insert into committee_terms (${col}, position_id, term_label, start_date) values ($1,$2,'T32',current_date) returning id`, [id, pos[p]]).then((r) => r[0].id);
  const person = (await q(`insert into committee_people (full_name) values ('No Account 32') returning id`))[0].id;
  const t1 = await add("member_id", u.p32, "President"), t2 = await add("member_id", u.q32, "HR Secretary"), t3 = await add("committee_person_id", person, "Sports Secretary");
  const photo = `https://x.supabase.co/storage/v1/object/public/avatars/past-committees/f/${t1}.jpg`;
  const dismiss = (uid, name, ids, keep, photos = {}) => as(uid, () => q(`select dismiss_committee($1,'2026-01-01','2026-12-31',$2::uuid[],$3::uuid[],$4::jsonb) id`, [name, ids, keep, JSON.stringify(photos)])).then((r) => r[0].id);
  const mail = async () => (await q(`select count(*)::int n from email_queue`))[0].n;
  const before = await mail();

  ok("032: President has committee.manage before", await has(u.p32, "committee.manage"));
  await throws("032: only super admins dismiss", () => dismiss(u.p32, "C32", [t1, t2, t3], []), /super admin/i);
  await throws("032: a list that isn't the whole committee is refused", () => dismiss(boss, "C32", [t1, t2], []), /changed while/);
  ok("032: a refused dismissal changes nothing", (await q(`select 1 from committee_terms where dismissal_id is not null`)).length === 0);
  const cid = await dismiss(boss, "C32", [t1, t2], [t3], { [t1]: photo });
  ok("032: permissions end at once", !(await has(u.p32, "committee.manage")));
  ok("032: the kept person is the current committee", (await q(`select full_name from current_committee()`)).map((r) => r.full_name).join() === "No Account 32");
  await q(`update profiles set full_name='Renamed' where id=$1`, [u.p32]);
  const snap = await as(null, () => q(`select * from committee_by_term('C32')`));
  ok("032: the snapshot keeps name, photo and position", snap.length === 2 && snap[0].full_name === "p32" && snap[0].avatar_url === photo && snap[0].position_name === "President" && snap[0].email === null);
  ok("032: listed once under past committees", (await as(null, () => q(`select term_label, people from past_committee_terms()`))).filter((r) => r.term_label === "C32" && r.people === 2).length === 1);
  ok("032: no email queued, draft created", (await mail()) === before && (await q(`select html from thank_you_emails where committee_id=$1`, [cid]))[0].html === null);
  await throws("032: dismissed terms can't be reopened directly", () => as(boss, () => q(`update committee_terms set end_date=null where id=$1`, [t1])), /dismissed committee/);
  ok("032: others can't read the private snapshot", (await as(u.q32, () => q(`select 1 from past_committee_members`))).length === 0);

  // Thank-you email
  const save = () => q(`select save_thank_you($1,$2,'Hi','<p>x</p>','x','a.html') v`, [boss, cid]).then((r) => r[0].v);
  const items = JSON.stringify([{ person_key: u.p32, email: "p32@x.test", subject: "Hi", html: "<p>x</p>", body_text: "x" }]);
  const queue = (v) => q(`select queue_thank_you($1,$2,$3,$4::jsonb) n`, [boss, cid, v, items]).then((r) => r[0].n);
  await throws("032: thank-you functions need a super admin", () => q(`select save_thank_you($1,$2,'Hi')`, [u.p32, cid]), /super admin/i);
  const v = await save();
  await throws("032: a preview is required", () => queue(v), /preview/i);
  await q(`select mark_thank_you_previewed($1,$2,$3)`, [boss, cid, v]);
  ok("032: queued once, a second click adds nothing", (await queue(v)) === 1 && (await queue(v)) === 0 && (await mail()) === before + 1);
  await throws("032: locked once sending starts", save, /Sending has started/);
  const qid = (await q(`select queue_id from thank_you_recipients where committee_id=$1`, [cid]))[0].queue_id;
  await q(`update email_queue set status='sending', attempts=1, locked_at=now() where id=$1`, [qid]);
  const begin = () => q(`select begin_email($1) x`, [qid]).then((r) => r[0].x);
  ok("032: only one run can start a message", (await begin()) === true && (await begin()) === false);
  await q(`update email_queue set locked_at=now() - interval '20 minutes' where id=$1`, [qid]);
  await q(`select claim_email_batch(0)`);
  const stuck = (await q(`select status, outcome_unknown from email_queue where id=$1`, [qid]))[0];
  ok("032: a run that died while sending is never sent again", stuck.status === "failed" && stuck.outcome_unknown && (await q(`select retry_thank_you($1,$2) n`, [boss, cid]))[0].n === 0);

  // Restore
  await as(boss, () => q(`select restore_committee($1)`, [cid]));
  ok("032: restoring gives the position back", (await has(u.p32, "committee.manage")) && (await q(`select end_date from committee_terms where id=$1`, [t1]))[0].end_date === null);
  const cid2 = await dismiss(boss, "C32", [t1, t2, t3], []);
  await q(`insert into committee_terms (member_id, position_id, term_label, start_date, created_at) values ($1,$2,'T33',current_date, now() + interval '1 second')`, [u.q32, pos["HR Secretary"]]);
  await throws("032: no restoring after a new committee", () => as(boss, () => q(`select restore_committee($1)`, [cid2])), /new committee/);
}

// --- Inactive position grants nothing
await q(`update positions set active=false where name='Treasurer'`);
ok("inactive position grants nothing", !(await has(d, "members.export")));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
