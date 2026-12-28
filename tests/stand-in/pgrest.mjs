// PostgREST + GoTrue + Storage stand-in over PGlite, running the REAL migrations
// (RLS, triggers, definer functions). For visual/e2e checks of the Next app.
//   node tests/stand-in/pgrest.mjs [migrations dir] [port]   (defaults: supabase/migrations, 54329)
// Local test tool only: fake keys, no real auth. tests/run-e2e.mjs starts it.
// Tokens: Bearer <jwt with sub>  -> authenticated (auth.uid() = sub)
//         Bearer test-secret     -> service_role (bypasses RLS)
//         otherwise              -> anon
// Test hooks: GET /__session?uid=, POST /__sql {sql, params}, GET /__users
// Fake Google token endpoint for Gmail OAuth2: POST /__oauth/token (refresh_token grant);
//   POST /__oauth/mode {"mode":"ok"|"invalid_grant"|"unauthorized_client"} switches its answer.
import http from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const dir = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations");
const PORT = +(process.argv[3] ?? 54329);
const SECRET = "test-secret";
// Match PostgREST's JSON: dates as "YYYY-MM-DD", timestamps as ISO 8601 strings.
const ts = (v) => v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00");
const db = new PGlite({ parsers: { 1082: (v) => v, 1114: ts, 1184: ts } });
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Like current Supabase projects: new public objects are NOT granted to service_role by default (019 does it).
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
create schema storage; grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid default auth.uid(), unique (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
`);
for (const f of readdirSync(dir).sort()) { await db.exec(readFileSync(`${dir}/${f}`, "utf8")); console.log("applied", f); }
await db.exec(`grant all on all tables in schema public to service_role; grant all on all sequences in schema public to service_role; grant execute on all functions in schema public to service_role;`);

// ---------------------------------------------------------------- helpers
let chain = Promise.resolve();
const serial = (fn) => (chain = chain.then(fn, fn));
const ident = (s) => { if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)) throw Object.assign(new Error(`bad identifier ${s}`), { code: "PGRST100", status: 400 }); return `"${s}"`; };
const b64url = (s) => Buffer.from(s).toString("base64url");
export const jwt = (sub, authAt = Math.floor(Date.now() / 1000)) => `${b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64url(JSON.stringify({ sub, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 86400, amr: [{ method: "oauth", timestamp: authAt }] }))}.sig`;
const who = (req) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
  if (!m) return { role: "anon" };
  if (m[1] === SECRET) return { role: "service_role" };
  try { const sub = JSON.parse(Buffer.from(m[1].split(".")[1], "base64url").toString()).sub; return sub ? { role: "authenticated", sub } : { role: "anon" }; } catch { return { role: "anon" }; }
};
const readBody = (req) => new Promise((r) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => r(Buffer.concat(c))); });

async function asRole({ role, sub }, fn) {
  return serial(async () => {
    await db.exec("begin");
    try {
      await db.exec(`set local role ${role}`);
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub ?? ""]);
      const out = await fn();
      await db.exec("commit");
      return out;
    } catch (e) { await db.exec("rollback").catch(() => {}); throw e; }
  });
}

// Split "a.eq.1,b.ilike.*x*" at top-level commas.
function splitTop(s) { const out = []; let depth = 0, cur = ""; for (const ch of s) { if ((ch === "(" || ch === "{") ) depth++; if (ch === ")" || ch === "}") depth--; if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch; } if (cur) out.push(cur); return out; }

function cond(col, expr, params, pre = "") {
  let neg = false;
  if (expr.startsWith("not.")) { neg = true; expr = expr.slice(4); }
  const dot = expr.indexOf("."); const op = expr.slice(0, dot); let val = expr.slice(dot + 1);
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const c = pre + ident(col);
  let sql;
  const unq = (v) => v.replace(/^"(.*)"$/, "$1");
  switch (op) {
    case "eq": sql = `${c} = ${p(unq(val))}`; break;
    case "neq": sql = `${c} <> ${p(unq(val))}`; break;
    case "gt": sql = `${c} > ${p(val)}`; break;
    case "gte": sql = `${c} >= ${p(val)}`; break;
    case "lt": sql = `${c} < ${p(val)}`; break;
    case "lte": sql = `${c} <= ${p(val)}`; break;
    case "like": sql = `${c}::text like ${p(val.replace(/\*/g, "%"))}`; break;
    case "ilike": sql = `${c}::text ilike ${p(unq(val).replace(/\*/g, "%"))}`; break;
    case "is": sql = `${c} is ${({ null: "null", true: "true", false: "false" })[val] ?? "null"}`; break;
    case "in": { const items = splitTop(val.replace(/^\(|\)$/g, "")).map(unq); sql = items.length ? `${c} in (${items.map(p).join(",")})` : "false"; break; }
    case "cs": sql = `${c} @> ${p(val)}`; break;
    case "cd": sql = `${c} <@ ${p(val)}`; break;
    case "ov": sql = `${c} && ${p(val)}`; break;
    default: throw Object.assign(new Error(`unsupported operator ${op}`), { code: "PGRST100", status: 400 });
  }
  return neg ? `not (${sql})` : sql;
}

function where(u, params, pre = "") {
  const parts = [];
  for (const [k, v] of u.searchParams) {
    if (["select", "order", "limit", "offset", "columns", "on_conflict"].includes(k)) continue;
    if (k === "or" || k === "and") {
      const inner = splitTop(v.replace(/^\(|\)$/g, "")).map((x) => { const d = x.indexOf("."); return cond(x.slice(0, d), x.slice(d + 1), params, pre); });
      parts.push(`(${inner.join(k === "or" ? " or " : " and ")})`);
      continue;
    }
    parts.push(cond(k, v, params, pre));
  }
  return parts.length ? ` where ${parts.join(" and ")}` : "";
}

function selectList(sel) {
  if (!sel || sel === "*") return "*";
  return splitTop(sel).map((c) => {
    c = c.trim();
    if (c.includes("(")) throw Object.assign(new Error(`embedded resources not supported by the stand-in: ${c}`), { code: "PGRST100", status: 400 });
    const [alias, col] = c.includes(":") ? c.split(":") : [null, c];
    const [name, cast] = col.split("::");
    const e = cast ? `${ident(name)}::${ident(cast).slice(1, -1)}` : ident(name);
    return alias ? `${e} as ${ident(alias)}` : e;
  }).join(", ");
}

function orderBy(o) {
  if (!o) return "";
  return " order by " + o.split(",").map((x) => { const [col, ...mods] = x.split("."); return `${ident(col)} ${mods.includes("desc") ? "desc" : "asc"}${mods.includes("nullsfirst") ? " nulls first" : mods.includes("nullslast") ? " nulls last" : ""}`; }).join(", ");
}

const pgStatus = (code) => code === "42501" ? 403 : code === "23505" ? 409 : code === "PGRST116" ? 406 : /^(22|23|P0|42)/.test(code ?? "") ? 400 : 500;

async function rest(req, res, u, json) {
  const ctx = who(req);
  const prefer = req.headers.prefer ?? "";
  const wantObj = (req.headers.accept ?? "").includes("vnd.pgrst.object");
  const path = u.pathname.replace(/^\/rest\/v1\//, "");

  if (path.startsWith("rpc/")) {
    const fn = path.slice(4);
    const raw = (await readBody(req)).toString();
    const args = req.method === "GET" ? Object.fromEntries(u.searchParams) : raw ? JSON.parse(raw) : {};
    const meta = (await db.query(
      `select p.proretset, t.typtype, t.typname, p.proargnames, p.proargmodes, p.proargtypes::regtype[]::text[] as argtypes
         from pg_proc p join pg_type t on t.oid = p.prorettype join pg_namespace n on n.oid = p.pronamespace
        where n.nspname='public' and p.proname=$1`, [fn])).rows[0];
    if (!meta) return json(404, { code: "PGRST202", message: `Could not find the function public.${fn}` });
    const params = [];
    const names = meta.proargnames ?? [];
    const types = meta.argtypes ?? [];
    const named = Object.entries(args).map(([k, v]) => {
      const i = names.indexOf(k);
      params.push(v !== null && typeof v === "object" ? JSON.stringify(v) : v);
      return `${ident(k)} => $${params.length}::${types[i] ?? "text"}`;
    });
    const call = `public.${ident(fn)}(${named.join(", ")})`;
    const rows = await asRole(ctx, async () => {
      if (meta.typname === "void") { await db.query(`select ${call}`, params); return null; }
      if (meta.proretset || meta.typtype === "c") return (await db.query(`select * from ${call}${where(u, params)}${orderBy(u.searchParams.get("order"))}`, params)).rows;
      return (await db.query(`select ${call} as v`, params)).rows[0].v;
    });
    if (rows === null) { res.writeHead(204); return res.end(); }
    if (Array.isArray(rows) && !meta.proretset) return json(200, rows[0] ?? null);
    return json(200, wantObj && Array.isArray(rows) ? rows[0] : rows);
  }

  const table = ident(path);
  const params = [];
  if (req.method === "GET" || req.method === "HEAD") {
    const w = where(u, params);
    const lim = u.searchParams.get("limit"), off = u.searchParams.get("offset");
    const sql = `select ${selectList(u.searchParams.get("select"))} from public.${table}${w}${orderBy(u.searchParams.get("order"))}${lim ? ` limit ${+lim}` : ""}${off ? ` offset ${+off}` : ""}`;
    const [rows, count] = await asRole(ctx, async () => [
      req.method === "HEAD" ? [] : (await db.query(sql, params)).rows,
      prefer.includes("count=") ? (await db.query(`select count(*)::int n from public.${table}${w}`, params)).rows[0].n : null,
    ]);
    const headers = { "content-type": "application/json" };
    if (count !== null) headers["content-range"] = `${+(off ?? 0)}-${+(off ?? 0) + Math.max(rows.length - 1, 0)}/${count}`;
    if (wantObj) {
      if (rows.length !== 1) return json(406, { code: "PGRST116", message: `JSON object requested, multiple (or no) rows returned`, details: `The result contains ${rows.length} rows` });
      res.writeHead(200, headers); return res.end(JSON.stringify(rows[0]));
    }
    res.writeHead(200, headers); return res.end(req.method === "HEAD" ? "" : JSON.stringify(rows));
  }

  const raw = (await readBody(req)).toString();
  const body = raw ? JSON.parse(raw) : {};
  const ret = prefer.includes("return=representation");
  const retSel = selectList(u.searchParams.get("select"));
  let rows;
  if (req.method === "POST") {
    const list = Array.isArray(body) ? body : [body];
    if (!list.length) return json(201, []);
    const cols = [...new Set(list.flatMap(Object.keys))];
    params.push(JSON.stringify(list));
    const colList = cols.map(ident).join(", ");
    let sql = `insert into public.${table} (${colList}) select ${colList} from jsonb_populate_recordset(null::public.${table}, $1)`;
    const conflict = u.searchParams.get("on_conflict");
    if (conflict) {
      const keys = conflict.split(",").map(ident);
      const upd = cols.filter((c) => !conflict.split(",").includes(c)).map((c) => `${ident(c)} = excluded.${ident(c)}`);
      sql += prefer.includes("ignore-duplicates") || !upd.length ? ` on conflict (${keys}) do nothing` : ` on conflict (${keys}) do update set ${upd.join(", ")}`;
    }
    sql += ` returning ${retSel}`;
    rows = await asRole(ctx, async () => (await db.query(sql, params)).rows);
  } else if (req.method === "PATCH") {
    const cols = Object.keys(body);
    params.push(JSON.stringify(body));
    const retT = retSel === "*" ? "t.*" : retSel.split(", ").map((c) => `t.${c}`).join(", ");
    const sql = `update public.${table} t set ${cols.map((c) => `${ident(c)} = r.${ident(c)}`).join(", ")} from jsonb_populate_record(null::public.${table}, $1) r${where(u, params, "t.")} returning ${retT}`;
    rows = await asRole(ctx, async () => (await db.query(sql, params)).rows);
  } else if (req.method === "DELETE") {
    rows = await asRole(ctx, async () => (await db.query(`delete from public.${table}${where(u, params)} returning ${retSel}`, params)).rows);
  } else return json(405, { message: "method" });
  if (!ret) { res.writeHead(req.method === "POST" ? 201 : 204); return res.end(); }
  if (wantObj) return rows.length === 1 ? json(req.method === "POST" ? 201 : 200, rows[0]) : json(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows` });
  return json(req.method === "POST" ? 201 : 200, rows);
}

// ---------------------------------------------------------------- storage (in memory, RLS via storage.objects)
const files = new Map(); // `${bucket}/${path}` -> { type, data }
async function storage(req, res, u, json) {
  const ctx = who(req);
  const m = /^\/storage\/v1\/object\/(?:(public|authenticated|sign|info|list)\/)?([^/]+)\/?(.*)$/.exec(u.pathname);
  if (!m) return json(404, { message: "not found" });
  const [, kind, bucket, rawPath] = m;
  const name = decodeURIComponent(rawPath);
  const key = `${bucket}/${name}`;
  if (kind === "public") {
    const b = (await db.query(`select public from storage.buckets where id=$1`, [bucket])).rows[0];
    const f = files.get(key);
    if (!b?.public || !f) return json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.writeHead(200, { "content-type": f.type, "cache-control": "no-cache" }); return res.end(f.data);
  }
  if (kind === "list" && req.method === "POST") {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const prefix = (body.prefix ?? "").replace(/\/$/, "");
    const rows = await asRole(ctx, async () => (await db.query(`select name from storage.objects where bucket_id=$1 and name like $2`, [bucket, `${prefix}/%`])).rows);
    return json(200, rows.map((r) => ({ name: r.name.slice(prefix.length + 1), id: r.name })));
  }
  if (kind === "sign" && req.method === "POST") {
    if (u.searchParams.has("token") ) return json(404, {});
    const ok = await asRole(ctx, async () => (await db.query(`select 1 from storage.objects where bucket_id=$1 and name=$2`, [bucket, name])).rows.length > 0);
    if (!ok || !files.has(key)) return json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    return json(200, { signedURL: `/object/sign/${bucket}/${rawPath}?token=t` });
  }
  if (kind === "sign" && req.method === "GET") {
    const f = files.get(key); if (!f) return json(404, {});
    res.writeHead(200, { "content-type": f.type }); return res.end(f.data);
  }
  if (kind === "authenticated" || (!kind && req.method === "GET")) {
    const ok = await asRole(ctx, async () => (await db.query(`select 1 from storage.objects where bucket_id=$1 and name=$2`, [bucket, name])).rows.length > 0);
    const f = files.get(key);
    if (!ok || !f) return json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.writeHead(200, { "content-type": f.type }); return res.end(f.data);
  }
  if (!kind && (req.method === "POST" || req.method === "PUT")) {
    let data = await readBody(req);
    const upsert = req.headers["x-upsert"] === "true";
    const b = (await db.query(`select * from storage.buckets where id=$1`, [bucket])).rows[0];
    if (!b) return json(400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
    let type = (req.headers["content-type"] ?? "application/octet-stream").split(";")[0];
    if (type === "multipart/form-data") {
      // storage-js sends Blobs as multipart: pick the part that has a filename.
      const boundary = /boundary=(.+)$/.exec(req.headers["content-type"])[1].replace(/"/g, "");
      const sep = Buffer.from(`--${boundary}`);
      let start = data.indexOf(sep), found = null;
      while (start >= 0) {
        const next = data.indexOf(sep, start + sep.length);
        if (next < 0) break;
        const part = data.subarray(start + sep.length + 2, next - 2);
        const hEnd = part.indexOf("\r\n\r\n");
        const head = part.subarray(0, hEnd).toString();
        if (/filename=/.test(head)) found = { head, body: part.subarray(hEnd + 4) };
        start = next;
      }
      if (!found) return json(400, { message: "no file part" });
      data = found.body;
      type = /content-type:\s*([^\r\n;]+)/i.exec(found.head)?.[1] ?? "application/octet-stream";
    }
    if (b.file_size_limit && data.length > b.file_size_limit) return json(413, { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
    if (b.allowed_mime_types && !b.allowed_mime_types.includes(type)) return json(415, { statusCode: "415", error: "invalid_mime_type", message: `mime type ${type} is not supported` });
    try {
      await asRole(ctx, async () => {
        if (upsert) await db.query(`insert into storage.objects (bucket_id, name) values ($1,$2) on conflict (bucket_id, name) do update set owner = excluded.owner`, [bucket, name]);
        else await db.query(`insert into storage.objects (bucket_id, name) values ($1,$2)`, [bucket, name]);
      });
    } catch (e) { return json(400, { statusCode: "403", error: "Unauthorized", message: `new row violates row-level security policy (${e.message})` }); }
    files.set(key, { type, data });
    return json(200, { Key: key, Id: key });
  }
  if (!kind && req.method === "DELETE") {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const names = body.prefixes ?? [name];
    const deleted = await asRole(ctx, async () => (await db.query(`delete from storage.objects where bucket_id=$1 and name = any($2::text[]) returning name`, [bucket, names])).rows);
    for (const d of deleted) files.delete(`${bucket}/${d.name}`);
    return json(200, deleted.map((d) => ({ name: d.name })));
  }
  return json(404, { message: "storage op not mocked" });
}
// Bulk delete is POST/DELETE /storage/v1/object/<bucket> with {prefixes}
// ---------------------------------------------------------------- server
const users = async () => (await db.query(`select u.id, u.email, p.full_name from auth.users u left join public.profiles p on p.id=u.id`)).rows;
const authUser = async (sub) => {
  const r = (await db.query(`select id, email, raw_user_meta_data from auth.users where id::text=$1`, [sub])).rows[0];
  return r && { id: r.id, aud: "authenticated", role: "authenticated", email: r.email, app_metadata: { provider: "google" }, user_metadata: r.raw_user_meta_data, created_at: "2026-01-01T00:00:00Z" };
};

let oauthMode = "ok", oauthCalls = 0;
let google = { email: "nobody@x.test", name: "Nobody", photo: null };
http.createServer(async (req, res) => {
  // CORS like Supabase: browser clients call Storage/REST directly.
  res.setHeader("access-control-allow-origin", req.headers.origin ?? "*");
  res.setHeader("access-control-allow-headers", req.headers["access-control-request-headers"] ?? "*");
  res.setHeader("access-control-allow-methods", "GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS");
  res.setHeader("access-control-expose-headers", "content-range, content-type");
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const json = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const u = new URL(req.url, "http://x");
  try {
    if (u.pathname === "/__users") return json(200, await serial(users));
    if (u.pathname === "/__session") {
      const user = await serial(() => authUser(u.searchParams.get("uid")));
      const access_token = jwt(user.id, u.searchParams.get("auth_at") ? Number(u.searchParams.get("auth_at")) : undefined);
      return json(200, { access_token, refresh_token: `r-${user.id}`, token_type: "bearer", expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user });
    }
    if (u.pathname === "/__sql") {
      const { sql, params } = JSON.parse((await readBody(req)).toString());
      return json(200, await serial(async () => params?.length ? (await db.query(sql, params)).rows : ((await db.exec(sql)).at(-1)?.rows ?? [])));
    }
    if (u.pathname === "/__files") return json(200, [...files.keys()]);
    if (u.pathname === "/__oauth/mode") { oauthMode = JSON.parse((await readBody(req)).toString()).mode; return json(200, { mode: oauthMode }); }
    if (u.pathname === "/__oauth/token") {
      const p = new URLSearchParams((await readBody(req)).toString());
      oauthCalls++;
      if (p.get("grant_type") !== "refresh_token" || !p.get("refresh_token") || !p.get("client_id") || !p.get("client_secret")) return json(400, { error: "invalid_request" });
      if (oauthMode === "invalid_grant") return json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
      if (oauthMode === "unauthorized_client") return json(401, { error: "unauthorized_client", error_description: "Unauthorized" });
      return json(200, { access_token: `ya29.e2e-${oauthCalls}`, expires_in: 3599, scope: "https://mail.google.com/", token_type: "Bearer" });
    }
    if (u.pathname === "/__oauth/calls") return json(200, { calls: oauthCalls, mode: oauthMode });
    if (u.pathname === "/auth/v1/user") {
      const w = who(req);
      if (w.role !== "authenticated") return json(401, { msg: "no session" });
      const user = await serial(() => authUser(w.sub));
      return user ? json(200, user) : json(401, { msg: "no user" });
    }
    // Google sign-in: /authorize "signs in" the person set with POST /__google and returns to the app with a code.
    if (u.pathname === "/__google") { google = JSON.parse((await readBody(req)).toString()); return json(200, google); }
    if (u.pathname === "/auth/v1/authorize") {
      const back = new URL(u.searchParams.get("redirect_to")); back.searchParams.set("code", "google-code");
      res.writeHead(302, { location: back.href }); return res.end();
    }
    // Like Supabase Auth: a verified Google email that matches a confirmed account signs in to that account.
    if (u.pathname === "/auth/v1/token" && u.searchParams.get("grant_type") === "pkce") {
      const user = await serial(async () => {
        const meta = { full_name: google.name, avatar_url: google.photo };
        const found = (await db.query(`update auth.users set raw_user_meta_data = raw_user_meta_data || $2, last_sign_in_at = now() where lower(email) = lower($1) returning id`, [google.email, meta])).rows[0];
        const row = found ?? (await db.query(`insert into auth.users (email, raw_user_meta_data, last_sign_in_at) values ($1, $2, now()) returning id`, [google.email, meta])).rows[0];
        return authUser(row.id);
      });
      return json(200, { access_token: jwt(user.id), refresh_token: `r-${user.id}`, token_type: "bearer", expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user });
    }
    if (u.pathname === "/auth/v1/admin/users") {
      if (who(req).role !== "service_role") return json(403, { msg: "not admin" });
      if (req.method === "GET") return json(200, { users: await serial(users), aud: "authenticated" });
      const { email } = JSON.parse((await readBody(req)).toString());
      return json(200, await serial(async () => authUser((await db.query(`insert into auth.users (email) values ($1) returning id`, [email])).rows[0].id)));
    }
    if (u.pathname.startsWith("/auth/v1/logout")) { res.writeHead(204); return res.end(); }
    if (u.pathname.startsWith("/rest/v1/")) return await rest(req, res, u, json);
    if (u.pathname.startsWith("/storage/v1/")) return await storage(req, res, u, json);
    json(404, { message: "not mocked", path: u.pathname });
  } catch (e) {
    const code = e.code ?? "XX000";
    if (!/^(23|P0|42501)/.test(code)) console.error("ERR", req.method, req.url, e.message);
    json(e.status ?? pgStatus(code), { code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
  }
}).listen(PORT, () => console.log(`pgrest stand-in on :${PORT}`));
