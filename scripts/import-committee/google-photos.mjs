// One-off: give imported members without a profile photo their Google Workspace directory photo.
//
//   node scripts/import-committee/google-photos.mjs
//
// Sign in as dsclub@diu.edu.bd in the browser. Uses the DSC Mail desktop OAuth client but asks only for
// directory.readonly; the token goes to google-directory-token.local.json (git-ignored). GMAIL_REFRESH_TOKEN is
// never read or changed. Don't revoke this token at Google: revoking removes the client's whole grant, mail included.
// Tries FIRST on its own and stops there on any error or if it has no photo. Never replaces a photo, sends no email.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKEN_FILE = join(HERE, "google-directory-token.local.json");
const SCOPE = "https://www.googleapis.com/auth/directory.readonly";
const ACCOUNT = "dsclub@diu.edu.bd";
const FIRST = "himu22205341035@diu.edu.bd";
const WAIT_MINUTES = 15;

const env = {};
for (const line of readFileSync(join(HERE, "../../.env.local"), "utf8").split(/\r?\n/)) {
  const m = /^(NEXT_PUBLIC_SUPABASE_URL|SUPABASE_SECRET_KEY|GMAIL_CLIENT_ID|GMAIL_CLIENT_SECRET)=(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, "$2");
}
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };
const lower = (v) => (v ?? "").trim().toLowerCase();

// ---------------------------------------------------------------- Google sign-in
async function tokenRequest(params) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET, ...params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`Google token error ${res.status}: ${body.error ?? "?"} ${body.error_description ?? ""}`);
  return body;
}
async function accessToken() {
  if (existsSync(TOKEN_FILE)) {
    const { refresh_token } = JSON.parse(readFileSync(TOKEN_FILE, "utf8"));
    return (await tokenRequest({ grant_type: "refresh_token", refresh_token })).access_token;
  }
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const server = http.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const redirect_uri = `http://127.0.0.1:${server.address().port}/oauth2callback`;
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: env.GMAIL_CLIENT_ID, redirect_uri, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent",
    login_hint: ACCOUNT, state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })}`;
  console.log(`Sign in as ${ACCOUNT} within ${WAIT_MINUTES} minutes. If the browser didn't open:\n${url}\n`);
  if (process.platform === "win32") spawn("rundll32", ["url.dll,FileProtocolHandler", url], { stdio: "ignore", detached: true }).unref();
  let timer;
  const code = await new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out waiting for the Google sign-in.")), WAIT_MINUTES * 60_000);
    server.on("request", (req, res) => {
      const u = new URL(req.url, redirect_uri);
      const ok = u.pathname === "/oauth2callback" && u.searchParams.get("state") === state;
      res.writeHead(ok ? 200 : 404, { "content-type": "text/plain", connection: "close" }).end(ok ? "Received. You can close this tab." : "Not found");
      if (!ok) return;
      if (u.searchParams.get("error")) reject(new Error(`Google sign-in: ${u.searchParams.get("error")} ${u.searchParams.get("error_description") ?? ""}`));
      else resolve(u.searchParams.get("code"));
    });
  }).finally(() => { clearTimeout(timer); server.close(); });
  const tok = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri, code_verifier: verifier });
  if (!(tok.scope ?? "").split(" ").includes(SCOPE)) throw new Error(`Google granted "${tok.scope}", not ${SCOPE}`);
  if (tok.refresh_token) writeFileSync(TOKEN_FILE, JSON.stringify({ scope: tok.scope, refresh_token: tok.refresh_token }), { mode: 0o600 });
  console.log(`Signed in. Granted scope: ${tok.scope}`);
  return tok.access_token;
}

// ---------------------------------------------------------------- directory lookup
/** { found, names, photo } for the person whose email matches exactly; throws with Google's own error text. */
async function lookup(token, email) {
  const q = new URLSearchParams({ query: email, readMask: "names,emailAddresses,photos", sources: "DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE", pageSize: "50" });
  const res = await fetch(`https://people.googleapis.com/v1/people:searchDirectoryPeople?${q}`, { headers: { authorization: `Bearer ${token}` } });
  const text = await res.text();
  if (!res.ok) throw new Error(`People API HTTP ${res.status} for ${email}:\n${text}`);
  const people = JSON.parse(text).people ?? [];
  const hit = people.find((p) => (p.emailAddresses ?? []).some((e) => lower(e.value) === email));
  if (!hit) return { found: false, results: people.length };
  const photos = (hit.photos ?? []).filter((p) => p.url && !p.default);
  return {
    found: true, name: hit.names?.[0]?.displayName ?? null, photosReturned: hit.photos?.length ?? 0,
    photo: (photos.find((p) => p.metadata?.primary) ?? photos[0])?.url ?? null,
  };
}

const TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
async function save(profile, photoUrl, refreshCard) {
  const src = new URL(photoUrl);
  if (src.protocol !== "https:" || !src.hostname.endsWith(".googleusercontent.com")) throw new Error(`unexpected photo host ${src.hostname}`);
  const res = await fetch(photoUrl.replace(/=s\d+[^/]*$/, "=s512")); // the API links a 100 px version
  const type = (res.headers.get("content-type") ?? "").split(";")[0];
  if (!res.ok || !TYPES[type]) throw new Error(`photo download: HTTP ${res.status} ${type}`);
  const data = Buffer.from(await res.arrayBuffer());
  const path = `${profile.id}/google-${createHash("sha256").update(data).digest("hex").slice(0, 16)}.${TYPES[type]}`;
  must(await db.storage.from("avatars").upload(path, data, { contentType: type, upsert: true }), "upload");
  const url = db.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  // The Google slot, so the person's first sign-in keeps it current; only if there is still no photo at all.
  const rows = must(await db.from("profiles").update({ google_avatar_url: url }).eq("id", profile.id)
    .is("avatar_url", null).is("custom_avatar_url", null).is("google_avatar_url", null).select("id"), "profile");
  if (!rows.length) { await db.storage.from("avatars").remove([path]); return "already has a photo now, left alone"; }
  must(await db.rpc("log_audit", { p_action: "profiles.photo", p_target_table: "profiles", p_target_id: profile.id, p_details: { source: "google_directory", new: url } }), "audit");
  return `photo saved, ID card ${await refreshCard(profile.id)}`;
}

// ---------------------------------------------------------------- main
async function main() {
  const people = JSON.parse(readFileSync(join(HERE, "people.local.json"), "utf8")).filter((p) => p.type !== "EXISTING").map((p) => lower(p.email));
  const profiles = must(await db.from("profiles").select("id, email, full_name, avatar_url").in("email", people), "profiles");
  const todo = profiles.filter((p) => !p.avatar_url).sort((a, b) => (lower(b.email) === FIRST) - (lower(a.email) === FIRST) || a.full_name.localeCompare(b.full_name));
  console.log(`${profiles.length} imported accounts, ${todo.length} without a photo: ${todo.map((p) => p.full_name).join(", ")}\n`);
  if (lower(todo[0]?.email) !== FIRST) throw new Error(`${FIRST} already has a photo, so the first check can't run.`);
  const mailCount = async () => (await db.from("email_queue").select("id", { count: "exact", head: true })).count;
  const mail = await mailCount();

  const token = await accessToken();
  const { loadApp } = createRequire(import.meta.url)("./load-app.cjs");
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = env.SUPABASE_SECRET_KEY;
  process.env.SITE_URL = loadApp("@/lib/site-url").PRODUCTION_SITE_URL;
  const { refreshCard } = loadApp("@/lib/id-card-server");

  const got = [], none = [], missing = [];
  for (const p of todo) {
    const email = lower(p.email);
    const r = await lookup(token, email);
    if (email === FIRST) console.log(`First check, ${p.full_name}: ${JSON.stringify(r)}`);
    if (r.photo) {
      console.log(`${p.full_name}: ${await save(p, r.photo, refreshCard)}`);
      got.push(p.full_name);
    } else {
      (r.found ? none : missing).push(`${p.full_name} <${email}>`);
      if (email === FIRST) { console.log("\nStopped: no usable photo for the first person. Nothing was changed."); return; }
    }
  }
  console.log(`\nGot a photo (${got.length}): ${got.join(", ") || "-"}`);
  console.log(`No Google photo, or only the default letter (${none.length}): ${none.join(", ") || "-"}`);
  console.log(`Email not found (${missing.length}): ${missing.join(", ") || "-"}`);
  console.log(`New emails queued: ${(await mailCount()) - mail}`);
}
main().catch((e) => { console.error(`\nSTOPPED: ${e.message}`); process.exitCode = 1; });
