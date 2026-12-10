# CLAUDE.md

**Never run git push. Commit locally only; the owner pushes.**

## Project
Data Science Club (DIU) web app: public site, member area, executive-committee (EC) tools and admin panel.

## Stack
- Next.js 15 App Router + TypeScript, code under `src/`, `@/*` → `src/*`
- Tailwind v4 (tokens in `src/app/globals.css`) + shadcn/ui (radix-nova, components in `src/components/ui`)
- Supabase via `@supabase/ssr`; Google OAuth only
- nodemailer over SMTP (`src/lib/mailer.ts`)
- next-themes (system default, choice saved in localStorage)

Commands: `npm run dev`, `npm run build`, `npm run lint`, `npx tsc --noEmit`. Supabase CLI is a dev dependency: use `npx supabase ...`.

## Environment
Values live in `.env.local` (git-ignored). Never hardcode or commit them; `.env.example` lists the names only.
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
`SUPABASE_SECRET_KEY` bypasses RLS: use it only server-side via `createAdminClient()`, after checking permissions yourself.

## Folders
```
src/app/(public)/       / , committee, events, gallery, join        (no auth)
src/app/(member)/       dashboard, profile, id-card, resources, groups (signed in)
src/app/(ec)/ec/        approvals, announce, email, verify          (permission-gated)
src/app/(admin)/admin/  members, positions, committee, content, audit, settings
src/app/auth/           callback (OAuth code exchange), error, actions.ts (signOut)
src/lib/supabase/       client.ts (browser), server.ts (RSC/actions + admin client), middleware.ts
src/lib/permissions.ts  permission keys, route rules, pure helpers (edge-safe)
src/lib/auth.ts         getSession (cached per request) + server guards
src/lib/mailer.ts       sendMail()
src/middleware.ts       session refresh + route gating
src/components/         navbar, theme toggle, sign-in button, user menu, watermark, page-shell
supabase/migrations/    SQL migrations (001 profiles, 002 permissions, 003 public committee, 004 events, 005 gallery, 006 membership)
supabase/seed.sql       local-only seed (db reset); never runs on db push
public/brand/           in-data-we-trust.png (fixed watermark behind every page)
```

## Design system
Dark `#07080C`, light `#F5F6F8`, green `#6CCB4A` (primary), blue `#1E6FE8` (`#5B9BFF` on dark). Use the `brand-green` / `brand-blue` Tailwind colours and the `glass` utility for frosted panels. Headings: Space Grotesk (`font-heading`); body: Inter.

## Permission model
- **No roles.** Access comes from committee positions. `profiles.is_super_admin` grants everything and can only be set by SQL (it isn't in the column UPDATE grant).
- Tables: `permissions` (17 fixed keys), `positions` (20 seeded, tier 1 = most senior, `max_holders` NULL = unlimited, President = 1), `position_permissions`, `committee_terms` (member, position, term_label, start_date, end_date), `audit_log`.
- A term is **active** when `start_date <= today <= end_date` (NULL end = open-ended) and its position is `active`.
- `public.has_permission(key)` is the single source of truth. **Every RLS policy must use it.** `public.my_access()` returns `{is_super_admin, permissions[]}` for the app.
- Holder limits: a trigger rejects terms whose date range overlaps existing holders once `max_holders` is reached; a check constraint pins President to 1.
- Anti-escalation (RLS): `committee.manage` holders can't write their own terms. Tier 1–2 terms, tier 1–2 positions and `position_permissions` are super-admin only.
- `audit_log` is append-only: a trigger blocks UPDATE/DELETE/TRUNCATE, even with the secret key. Privileged table changes are logged automatically. Server code logs other actions with `log_audit()` (secret key only).
- Positions and default permissions are seeded **inside migration 002**, so production gets them.
- Public committee listing: `public.current_committee()` (migration 003, security definer) returns current terms in active positions with **public fields only** (name, avatar, department, batch). Use it for public pages; never open `profiles` RLS or use the secret key for that. `/committee` reads it via `src/lib/committee.ts`.
- Events (migration 004): public sees `published` + `cancelled`; drafts only with `events.manage`. Public pages also filter status explicitly, so managers never see drafts there. URL columns are constrained to `http(s)://`. Dates are always formatted in `Asia/Dhaka` (`src/lib/event-format.ts`), never the server's timezone.
- Gallery (migration 005): `gallery_albums` (optional `event_id`) + `gallery_photos`, managed with `gallery.manage` (seeded to events.manage holders + Media & Press + Creative Designer). Photos are visible when their album is published. List/detail read the `gallery_album_cards` view (security invoker, so RLS applies; cover = first photo by `sort_order`). Uploads go to the public `gallery` Storage bucket (10 MB, jpeg/png/webp/avif; writes need `gallery.manage`). `next/image` optimises only our Storage URLs (`remotePatterns` from `NEXT_PUBLIC_SUPABASE_URL`, `canOptimizeImage()` in `src/lib/image-src.ts`); other URLs render `unoptimized`.
- Membership (migration 006): `/join` signs people in, then shows the application form or its status. `membership_applications` (pending → approved | rejected, or pending → withdrawn by the applicant); at most one pending/approved per person. Reviewers need `members.approve` and can never review their own (RLS + trigger). Approval sets `profiles.member_since` (not client-writable). Applying needs no permission, like editing your own profile. Form validation lives in `src/lib/membership.ts` (shared by form and action); the DB re-checks. `/join?next=…` still bounces signed-in users straight to `next`.
- Green **text** uses `text-brand-green-ink` (brand green fails contrast on the light background); `brand-green` is for fills, rings and the wordmark.

### App side
- Route rules live in `EC_ROUTES` / `ADMIN_ROUTES` in `src/lib/permissions.ts`. To enter `/ec` or `/admin` you need access to at least one page in it; `/admin/settings` is super admin only.
- Checks happen in three places, all reading those tables: middleware, section layouts, and each page (`await requireRoute("/admin/…")`). When you add an EC or admin page, add its rule to the table **and** call `requireRoute` in the page.
- Server actions: `assertPermission(key)`, which throws instead of redirecting.
- UI checks (`can`, `satisfies`, `visibleRoutes`) only decide what to show. RLS is the real enforcement.

## Database conventions
- New migrations: `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql`. Never edit a migration that has been pushed; add a new one.
- Functions: `set search_path = ''`, schema-qualify everything. Use `security definer` only when the function must bypass RLS, and revoke execute from `anon`/`authenticated` unless clients need it.
- Avoid reserved words as parameter names (e.g. `position`); use a `p_` prefix.
- Supabase grants new tables to `anon`/`authenticated` by default: revoke, then grant only what's needed.
- No local Docker or psql. Migrations have been tested with PGlite (`@electric-sql/pglite`) plus a stub `auth` schema (`auth.users`, `auth.uid()` reading `request.jwt.claim.sub`, roles `anon`/`authenticated`/`service_role`).

## Home hero (`src/components/hero/`)
Port of `reference/hero.html` (three.js, pinned to 0.160.0 to match the reference). `shaders.ts` is verbatim; keep `engine.ts` close to the original so the look doesn't drift. `hero-stage.tsx` is loaded with `next/dynamic` (`ssr: false`); `hero.tsx` server-renders the loader. Real page scroll through the 160vh section drives the story (1 viewport; the stage is `fixed` until the handoff, content scrolls over it with `z-10`). Once "IN DATA we trust" forms, the canvas hides and the fixed site `Watermark` (same image, same size and centre, verified pixel-identical) takes over, then shrinks/fades to its resting opacity over the next 0.4 viewport while content (glass panels) scrolls over it; scrolling back reverses. The engine drives it via `setWatermark()` in `src/lib/watermark.ts` (CSS vars `--wm-t`, `--wm-size-t`, `--wm-on`); keep the `.wm-art` hero size in `globals.css` in sync with `imgFit(END, 0.82, 0.62)` in `engine.ts`. Assets live in `public/brand/`; `*-dark.png` files are precomputed "lifted" dark-mode variants.

## Auth flow
`SignInButton` → `signInWithOAuth({ provider: "google", redirectTo: /auth/callback?next=… })` → callback route exchanges the code and redirects to `safeNextPath(next)` (same-origin paths only). Profiles are created by the `on_auth_user_created` trigger.
