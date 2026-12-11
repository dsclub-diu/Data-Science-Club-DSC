# Tests

Everything here runs locally against fakes. Nothing talks to the real Supabase project, a real SMTP server or uses real secrets.

```
npm run test:db                 # database: migrations, RLS, triggers, functions (~1 min)
npm run test:e2e                # browser: builds the app, runs all specs (~20–30 min)
npm run test:e2e -- 04 12       # only specs whose file name contains 04 or 12
npm run test:e2e -- --no-build  # reuse the last e2e build (after changing only tests)
npm run test:e2e -- --keep      # leave the app + stand-in running afterwards to poke around
npm run test:e2e -- --webpack   # build with webpack instead of turbopack (.next-e2e-webpack), e.g. to compare bundles
npm run test:e2e -- --dev       # use `next dev` instead (no build, but first compiles can swallow clicks)
```

## Layout
```
tests/db/migrations.test.mjs   Applies supabase/migrations/* to an in-memory PGlite (Postgres in WASM)
                               with a stub `auth` schema, storage, Vault and pg_net, then checks the rules
                               as different users (set role + request.jwt.claim.sub). Late "drop" migrations
                               (017) are applied after the tests that cover the dropped table.
tests/stand-in/pgrest.mjs      Supabase stand-in over PGlite running the real migrations: enough PostgREST
                               (select/insert/update/delete/rpc, filters, embeds), Storage and GoTrue
                               (/auth/v1/user, logout) for the app. Test hooks: GET /__session?uid=&auth_at=,
                               POST /__sql. Fake keys: publishable "test-publishable", secret "test-secret".
tests/stand-in/seed.mjs        Test people (see the comment at the top: super admin, GS, pending, member, …).
tests/stand-in/smtp-sink.mjs   Accepts mail and appends it to smtp-out.jsonl. Relays nothing.
tests/e2e/lib.mjs              Puppeteer helpers: page(n) = browser signed in as seed person n, sql(), ok(), …
tests/e2e/NN-*.mjs             Specs, one per feature area (join, approvals/verify, email queue, ID card,
                               profile, committee, admin, announcements/email/resources, home content,
                               error/loading states + 375px sweep, member edit + study groups,
                               roles/navigation/session timeouts).
tests/run-e2e.mjs              Builds the app with fake env into .next-e2e/ (never .next or .next-dev; restores
                               tsconfig.json/next-env.d.ts, which next build rewrites), starts the SMTP sink,
                               the stand-in (fresh + seeded before every spec) and `next start` on :3123,
                               runs the specs, prints a summary.
tests/.output/                 Screenshots (shots/), captured mail, server logs. Git-ignored.
```

## Requirements
- Node 20+ and `npm install` (devDependencies `@electric-sql/pglite`, `puppeteer-core`).
- Chrome or Chromium for the e2e specs. Found automatically in the usual place; otherwise set `CHROME_PATH`.
- Free ports 3123 (app), 54329 (stand-in), 2525 (SMTP sink). Stop `npm run dev` first if it uses them.

## Limits
- The stand-in imitates Supabase; it isn't Supabase. It doesn't verify JWT signatures, and only implements the
  PostgREST/Storage features the app uses. A green run means the app + migrations behave as intended,
  not that the real project is configured correctly (see NOTES-OVERNIGHT.md for the manual checks).
- pg_cron, pg_net and Vault are stubs in the DB suite: they check what `call_send_mail()` would send, not a real HTTP call.
- Specs share one browser and run one after another; each spec starts from a freshly seeded database.
