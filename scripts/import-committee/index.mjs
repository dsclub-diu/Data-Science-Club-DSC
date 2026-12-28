// Import the current committee as real, approved member accounts.
//
//   node scripts/import-committee/index.mjs            backup + dry run (default): shows what would change
//   node scripts/import-committee/index.mjs --apply    backup, then write
//   node scripts/import-committee/index.mjs --verify   check the result against the first --apply backup
//
// People: scripts/import-committee/people.local.json (git-ignored; format in README.md).
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local, and migration 031 for --apply.
// Backups go to backups/import-committee/ (git-ignored). Safe to run again: a second run changes nothing.
// Never sends or queues email, and doesn't load the mail settings at all.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const VERIFY = args.includes("--verify");
const unknown = args.filter((a) => !["--apply", "--verify"].includes(a));
if (unknown.length || (APPLY && VERIFY)) fail(`Unknown or conflicting options: ${args.join(" ")}`);

const PEOPLE_FILE = process.env.IMPORT_PEOPLE_FILE ?? join(HERE, "people.local.json");
const BACKUPS = process.env.IMPORT_BACKUP_DIR ?? join(ROOT, "backups/import-committee");
/** Positions to create if missing: same tree row and permissions as `like`. */
const NEW_POSITIONS = [
  { name: "Vice President (AI & Technical Innovation Wing)", like: "Vice President", offset: 1 },
  { name: "Vice President (Research)", like: "Vice President", offset: 2 },
  { name: "Vice President (Industry & Career Development Wing)", like: "Vice President", offset: 3 },
];
/** SWE batches still studying; everyone else in the list has graduated. Batch 242 is the ITM intake. */
const ACTIVE_BATCHES = new Set(["41", "242"]);

function fail(msg) { console.error(`\n${msg}`); process.exit(1); }

// ---------------------------------------------------------------- setup
const env = { ...process.env };
if (!process.env.IMPORT_NO_ENV_FILE) {
  for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = /^(NEXT_PUBLIC_SUPABASE_URL|SUPABASE_SECRET_KEY)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
}
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SECRET_KEY) fail("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY missing in .env.local");
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };
async function all(table, order) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await db.from(table).select("*").order(order).range(from, from + 999), table);
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
async function allUsers() {
  const out = [];
  for (let page = 1; ; page++) {
    const { users } = must(await db.auth.admin.listUsers({ page, perPage: 1000 }), "auth users");
    out.push(...users);
    if (users.length < 1000) return out;
  }
}
const TABLES = { profiles: "id", members: "id", committee_people: "id", committee_terms: "id", positions: "id", position_permissions: "position_id",
  person_permissions: "profile_id", member_code_counters: "year", site_settings: "id", email_queue: "id" };
async function readState() {
  const s = {};
  for (const [t, order] of Object.entries(TABLES)) s[t] = await all(t, order);
  s.users = await allUsers();
  return s;
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(new Date()); // same clock as the database's current_date
const isCurrent = (t) => t.start_date <= today && (!t.end_date || t.end_date >= today);
const lower = (v) => (v ?? "").trim().toLowerCase();
const norm = (v) => lower(v).replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const digits = (v) => (v ?? "").replace(/\D/g, "").replace(/^0+/, "");
const statusFor = (p) => (ACTIVE_BATCHES.has(p.batch) ? "active" : "alumni");

function readPeople() {
  if (!existsSync(PEOPLE_FILE)) fail(`${PEOPLE_FILE} not found. See scripts/import-committee/README.md.`);
  const people = JSON.parse(readFileSync(PEOPLE_FILE, "utf8"));
  const seen = new Set();
  for (const p of people) {
    for (const k of ["name", "student_id", "batch", "department", "email", "type"]) if (!p[k]) fail(`${p.name ?? "?"}: ${k} is missing`);
    if (!["NEW", "UPGRADE", "EXISTING"].includes(p.type)) fail(`${p.name}: unknown type ${p.type}`);
    if (p.type === "UPGRADE" && !p.site_name) fail(`${p.name}: UPGRADE needs site_name`);
    for (const k of [lower(p.email), `id ${digits(p.student_id)}`]) { if (seen.has(k)) fail(`${p.name}: duplicate ${k}`); seen.add(k); }
  }
  return people;
}

// ---------------------------------------------------------------- plan
function buildPlan(people, s) {
  const posById = new Map(s.positions.map((p) => [p.id, p]));
  const terms = s.committee_terms.filter((t) => isCurrent(t) && posById.get(t.position_id)?.active);
  const president = terms.find((t) => posById.get(t.position_id).name === "President");
  if (!president) fail("No current President term: can't tell which term is the current committee.");
  const term = { label: president.term_label, start: president.start_date };

  const missing = NEW_POSITIONS.filter((n) => !s.positions.some((p) => norm(p.name) === norm(n.name)));
  const findPosition = (name) => s.positions.find((p) => norm(p.name) === norm(name)) ?? missing.find((n) => norm(n.name) === norm(name));

  const rows = people.map((p) => {
    const blockers = [], notes = [];
    const want = statusFor(p);
    const user = s.users.find((u) => lower(u.email) === lower(p.email));
    const profile = user && s.profiles.find((x) => x.id === user.id);
    const member = user && s.members.find((x) => x.id === user.id);
    if (user && !profile) blockers.push("account has no profile row");
    const position = p.position ? findPosition(p.position) : null;
    if (p.position && !position) blockers.push(`position "${p.position}" doesn't exist`);

    let person = null;
    if (p.type === "UPGRADE") {
      const found = s.committee_people.filter((x) => norm(x.full_name) === norm(p.site_name));
      if (found.length > 1) blockers.push(`${found.length} name-only entries called "${p.site_name}"`);
      person = found[0] ?? null;
      if (!person && !member) blockers.push(`name-only entry "${p.site_name}" not found`);
      if (person && !person.photo_url) notes.push("no photo on the site");
      if (person?.batch && person.batch !== p.batch) notes.push(`batch on site: ${person.batch}`);
    } else {
      const same = s.committee_people.find((x) => norm(x.full_name) === norm(p.name));
      if (same) blockers.push(`also a name-only entry: "${same.full_name}"`);
    }
    if (p.type === "EXISTING" && !member) blockers.push("no member record for this email");
    if (p.type !== "EXISTING" && user && !member) notes.push("account exists already: will be updated");
    if (member && ["suspended", "rejected"].includes(member.status)) blockers.push(`member is ${member.status}`);

    // Same student ID (ignoring dashes and leading zeros) on another account.
    const twin = s.members.find((m) => m.id !== user?.id && digits(m.student_id) === digits(p.student_id));
    if (twin) blockers.push(`student ID already used by ${twin.member_code ?? twin.id}`);
    if (member && member.student_id !== p.student_id) notes.push(`keeps ID ${member.student_id}`);
    if (member && member.batch !== p.batch) notes.push(`keeps batch ${member.batch}`);
    // DIU addresses end in the last digits of the student ID.
    const tail = /(\d+)@/.exec(p.email)?.[1]?.slice(-3);
    if (tail && !digits(p.student_id).endsWith(tail)) notes.push(`email ends in ${tail}, ID in ${digits(p.student_id).slice(-3)}`);
    if (p.title_only) notes.push("title only: no position permissions");
    for (const c of p.confirm ?? []) notes.push(`CONFIRM: ${c}`);

    const mine = terms.filter((t) => (user && t.member_id === user.id) || (person && t.committee_person_id === person.id));
    if (mine.length > 1) blockers.push(`holds ${mine.length} current positions`);
    const before = mine[0] ? posById.get(mine[0].position_id).name : null;

    return {
      p, user, profile, member, person, position, want, blockers, notes, before,
      after: position?.name ?? before,
      photo: person?.photo_url ? "site photo (kept)"
        : profile?.custom_avatar_url ? "own upload (kept)"
        : profile?.google_avatar_url ? "Google (kept)" : "initials, then Google",
      changes: [
        !user && "create account", !member && "create member", person && "link name-only entry",
        !member?.member_code && "member code", member && member.status !== want && "status",
        before !== (position?.name ?? before) && "position", !member?.card_path && "ID card",
      ].filter(Boolean),
    };
  });
  // Holder limits (President = 1) after the change.
  for (const pos of s.positions.filter((x) => x.max_holders)) {
    const inList = rows.filter((r) => r.after === pos.name).length;
    const others = terms.filter((t) => t.position_id === pos.id && !rows.some((r) => (r.user && t.member_id === r.user.id) || (r.person && t.committee_person_id === r.person.id))).length;
    if (inList + others > pos.max_holders) rows.filter((r) => r.after === pos.name).forEach((r) => r.blockers.push(`${pos.name} allows ${pos.max_holders} holder(s)`));
  }
  return { rows, missing, term };
}

function printPlan({ rows, missing, term }) {
  console.log(`\nTerm: ${term.label} (from ${term.start})`);
  console.log(`Positions to create: ${missing.map((m) => m.name).join(", ") || "none"}`);
  const table = rows.map((r, i) => ({
    "#": String(i + 1), Person: r.person?.full_name ?? r.profile?.full_name ?? r.p.name, Type: r.p.type,
    "Position before": r.before ?? "-", "Position after": r.after ?? "- (member)",
    "Status before": r.member?.status ?? "-", "Status after": r.want, Photo: r.photo,
    Changes: r.changes.join(", ") || "none",
    "Conflicts / notes": [...r.blockers.map((b) => `BLOCKED: ${b}`), ...r.notes].join("; ") || "-",
  }));
  const cols = Object.keys(table[0]);
  console.log(`\n| ${cols.join(" | ")} |\n|${cols.map(() => "---").join("|")}|`);
  for (const r of table) console.log(`| ${cols.map((c) => r[c]).join(" | ")} |`);
}

// ---------------------------------------------------------------- backup
const sha = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`photo ${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, hash: createHash("sha256").update(buf).digest("hex") };
};
async function backup(s, plan) {
  const dir = join(BACKUPS, `${new Date().toISOString().replace(/[:.]/g, "-")}-${APPLY ? "apply" : "dry-run"}`);
  mkdirSync(join(dir, "photos"), { recursive: true });
  for (const [t, rows] of Object.entries(s)) writeFileSync(join(dir, `${t}.json`), JSON.stringify(rows, null, 1));
  const photos = [];
  for (const r of plan.rows) {
    if (!r.person?.photo_url) continue;
    const { buf, hash } = await sha(r.person.photo_url);
    writeFileSync(join(dir, "photos", r.person.photo_url.split("/").pop()), buf);
    photos.push({ email: lower(r.p.email), name: r.person.full_name, url: r.person.photo_url, sha256: hash });
  }
  writeFileSync(join(dir, "photos.json"), JSON.stringify(photos, null, 1));
  console.log(`Backup: ${dir}`);
}

// ---------------------------------------------------------------- apply
async function apply(plan, s) {
  const posId = new Map(s.positions.map((p) => [norm(p.name), p.id]));
  for (const n of NEW_POSITIONS) {
    const like = s.positions.find((p) => p.name === n.like);
    let id = posId.get(norm(n.name));
    if (!id) {
      id = must(await db.from("positions").insert({ name: n.name, tier: like.tier, sort_order: like.sort_order + n.offset, equal_to_position_id: like.id }).select("id").single(), n.name).id;
      posId.set(norm(n.name), id);
      console.log(`+ position ${n.name}`);
    }
    // Only when it has none yet, so later edits on /admin/positions are kept.
    if (!s.position_permissions.some((x) => x.position_id === id)) {
      const keys = s.position_permissions.filter((x) => x.position_id === like.id).map((x) => x.permission_key);
      if (keys.length) must(await db.from("position_permissions").insert(keys.map((permission_key) => ({ position_id: id, permission_key }))), `${n.name} permissions`);
      console.log(`+ ${keys.length} permissions for ${n.name}`);
    }
  }

  process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = env.SUPABASE_SECRET_KEY;
  const { loadApp } = createRequire(import.meta.url)("./load-app.cjs");
  // The QR code must point at the live site, whatever SITE_URL is on this computer.
  process.env.SITE_URL = env.IMPORT_SITE_URL ?? loadApp("@/lib/site-url").PRODUCTION_SITE_URL;
  const { refreshCard } = loadApp("@/lib/id-card-server");

  let changed = 0, failed = 0;
  for (const r of plan.rows) {
    const done = [];
    try {
      let id = r.user?.id;
      if (!id) {
        // Creates a confirmed account without sending anything.
        id = must(await db.auth.admin.createUser({ email: lower(r.p.email), email_confirm: true }), "create account").user.id;
        done.push("account created");
      }
      const res = must(await db.rpc("import_committee_member", {
        p_profile: id, p_full_name: r.p.name, p_student_id: r.p.student_id, p_department: r.p.department, p_batch: r.p.batch,
        p_status: r.want, p_position: r.position ? posId.get(norm(r.position.name)) : null,
        p_term_label: plan.term.label, p_start_date: plan.term.start, p_person: r.person?.id ?? null, p_title_only: r.p.title_only === true,
      }), "import");
      for (const [k, v] of Object.entries(res)) done.push(k === "linked_person" ? "name-only entry linked" : `${k} ${v}`);
      if ((await refreshCard(id)) === "regenerated") done.push("ID card drawn");
    } catch (e) {
      failed++;
      done.push(`FAILED: ${e.message}`);
    }
    if (done.length) changed++;
    console.log(`${r.p.name}: ${done.join(", ") || "no change"}`);
    if (failed) {
      console.error(`\nStopped at the first error. Not reached: ${plan.rows.slice(plan.rows.indexOf(r) + 1).map((x) => x.p.name).join(", ") || "nobody"}`);
      return false;
    }
  }
  console.log(`\n${changed} changed, ${plan.rows.length - changed} unchanged, ${failed} failed`);
  return failed === 0;
}

// ---------------------------------------------------------------- verify
async function verify(people) {
  // The first --apply backup holds the state before anything was imported.
  const dir = existsSync(BACKUPS) && readdirSync(BACKUPS).filter((d) => d.endsWith("-apply")).sort()[0];
  if (!dir) fail("No --apply backup found: run --apply first.");
  const old = (f) => JSON.parse(readFileSync(join(BACKUPS, dir, `${f}.json`), "utf8"));
  const s = await readState();
  let bad = 0;
  const check = (name, ok) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}`); };
  console.log(`\nComparing with ${dir}`);

  const posById = new Map(s.positions.map((p) => [p.id, p]));
  const current = s.committee_terms.filter((t) => isCurrent(t) && posById.get(t.position_id)?.active);
  const rows = people.map((p) => {
    const users = s.users.filter((u) => lower(u.email) === lower(p.email));
    const id = users[0]?.id;
    return { p, users, id, profile: s.profiles.find((x) => x.id === id), member: s.members.find((x) => x.id === id), terms: current.filter((t) => id && t.member_id === id) };
  });
  const list = (f) => rows.filter(f).map((r) => r.p.name).join(", ");
  const every = (name, f) => { const no = list((r) => !f(r)); check(no ? `${name} (not: ${no})` : name, !no); };
  every(`${people.length} accounts, one per email`, (r) => r.users.length === 1);
  every("status as planned, with a member code and verify code", (r) => r.member?.status === statusFor(r.p) && r.member.member_code && r.member.verify_code);
  every("ID card stored", (r) => r.member?.card_path);
  every("exactly the planned position", (r) => (r.p.position ? r.terms.length === 1 && norm(posById.get(r.terms[0].position_id).name) === norm(r.p.position) : r.terms.length === 0));
  every("title-only people have the title without its permissions", (r) => !r.p.title_only || r.terms.every((t) => t.title_only));
  check(`${rows.filter((r) => r.terms.length).length} of them hold a position`, rows.filter((r) => r.terms.length).length === people.filter((p) => p.position).length);

  const tree = must(await db.rpc("current_committee"), "current_committee");
  const names = tree.map((r) => norm(r.full_name));
  check(`tree: ${tree.length} people, nobody twice`, new Set(names).size === names.length);
  const outsiders = (st) => JSON.stringify(st.committee_terms.filter((t) => !rows.some((r) => r.id === t.member_id) && !old("photos").some((x) => old("committee_people").find((c) => c.photo_url === x.url)?.id === t.committee_person_id)).map((t) => [t.id, t.member_id, t.committee_person_id, t.position_id, t.start_date, t.end_date]).sort());
  check("everyone else's terms unchanged (conveners, past committees)", outsiders(s) === outsiders({ committee_terms: old("committee_terms") }));
  for (const title of ["Convener", "Co-Convener"]) check(`${title} still there`, tree.some((r) => r.position_name === title));
  check("name-only duplicates removed", !s.committee_people.some((c) => people.some((p) => p.type === "UPGRADE" && norm(p.site_name) === norm(c.full_name))));

  const photos = old("photos");
  let same = 0;
  for (const ph of photos) {
    const r = rows.find((x) => lower(x.p.email) === ph.email);
    if (r?.profile?.avatar_url === ph.url && r.profile.full_name === ph.name && (await sha(ph.url)).hash === ph.sha256) same++;
    else console.log(`     changed: ${ph.name}`);
  }
  check(`${same} of ${photos.length} upgraded names and photos identical`, same === photos.length && photos.length === people.filter((p) => p.type === "UPGRADE").length);

  const before = new Map(old("members").map((m) => [m.id, m]));
  const oldProfiles = new Map(old("profiles").map((m) => [m.id, m]));
  every("existing members keep code, student ID, name, photo and super admin flag", (r) => {
    if (r.p.type !== "EXISTING") return true;
    const m = before.get(r.id), p = oldProfiles.get(r.id);
    return m && p && m.member_code === r.member.member_code && m.student_id === r.member.student_id && p.full_name === r.profile.full_name
      && p.custom_avatar_url === r.profile.custom_avatar_url && p.is_super_admin === r.profile.is_super_admin;
  });
  const emails = new Set(people.map((p) => lower(p.email)));
  const oldMail = new Set(old("email_queue").map((q) => q.id));
  const mail = s.email_queue.filter((q) => !oldMail.has(q.id));
  check("no email queued or sent to anyone in the list", !mail.some((q) => emails.has(lower(q.to_address))));
  console.log(`     (${mail.length} other new queue rows since the backup; ${s.email_queue.filter((q) => ["pending", "sending"].includes(q.status)).length} waiting)`);
  console.log(bad ? `\n${bad} check(s) failed` : "\nAll checks passed");
  return bad === 0;
}

// ---------------------------------------------------------------- main
/** Returns whether everything went well. */
async function main() {
  const people = readPeople();
  if (VERIFY) return verify(people);

  const state = await readState();
  const plan = buildPlan(people, state);
  await backup(state, plan);
  printPlan(plan);
  const blocked = plan.rows.filter((r) => r.blockers.length).length;
  const { error: noMigration } = await db.from("members").select("manual_status").limit(1);
  if (noMigration) console.log("\nMigration 031 is not applied yet (needed before --apply).");
  if (!APPLY) {
    console.log(`\nDry run: nothing was written. ${people.length} people, ${blocked} blocked.`);
    return true;
  }
  if (blocked || noMigration) {
    console.error(`\n${blocked} blocked: nothing was written.`);
    return false;
  }
  if (!(await apply(plan, state))) return false;
  return verify(people);
}
// exitCode, not exit(): open connections close cleanly first (Node aborts on Windows otherwise).
process.exitCode = (await main()) ? 0 : 1;
