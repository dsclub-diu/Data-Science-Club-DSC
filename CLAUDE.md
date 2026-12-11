# CLAUDE.md

**Never run git commit or git push (or any git command that changes state). Leave changes uncommitted; the owner commits and pushes.**

## Project
Data Science Club (DIU) web app: public site, member area, executive-committee (EC) tools and admin panel.

## Stack
- Next.js 15 App Router + TypeScript, code under `src/`, `@/*` → `src/*`
- Tailwind v4 (tokens in `src/app/globals.css`) + shadcn/ui (radix-nova, components in `src/components/ui`)
- Supabase via `@supabase/ssr`; Google OAuth only
- nodemailer over SMTP (`src/lib/mailer.ts`)
- next-themes (system default, choice saved in localStorage)

CI: `.github/workflows/ci.yml` (push/PR to main: tsc, lint, build with dummy public env, test:db; no secrets).
Commands: `npm run dev`, `npm run build`, `npm run lint`, `npx tsc --noEmit`, `npm run test:db` (PGlite migration/RLS suite), `npm run test:e2e` (browser specs against a local Supabase stand-in; see `tests/README.md`; `--webpack` builds with webpack into `.next-e2e-webpack`), `ANALYZE=true npx next build` (webpack + bundle analyzer → `.next/analyze/`). Supabase CLI is a dev dependency: use `npx supabase ...`.
Output folders (next.config.ts): `next dev --turbopack` → `.next-dev`, webpack dev → `.next-dev-webpack`, `next build`/`start` → `.next`, e2e runner → `.next-e2e` (`E2E_DIST_DIR`; `--webpack` → `.next-e2e-webpack`). Keeping them apart means a build or a second server never overwrites a running dev server.

## Environment
Values live in `.env.local` (git-ignored). Never hardcode or commit them; `.env.example` lists the names only.
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
`SUPABASE_SECRET_KEY` bypasses RLS: use it only server-side via `createAdminClient()`, after checking permissions yourself.

## Folders
```
src/app/(public)/       / , committee, events, gallery, join, announcements, privacy, terms   (no auth)
src/app/(dashboard)/dashboard/  overview, id-card (+ card.png), announcements, resources, groups (+ [id]), profile,
                        approvals, announce, email, moderation, verify (+ [code])   (side nav; members + role holders)
src/app/(admin)/admin/  members (+ export CSV), positions, committee, content, audit, settings, super-admins (side nav)
src/app/api/cron/       send-mail (CRON_SECRET; Supabase pg_cron every 10 min, Vercel Cron daily backup)
Each group has error.tsx; dashboard/admin have group loading.tsx, public pages per route (not /, the hero has its own loader).
src/app/auth/           callback (OAuth code exchange), error, actions.ts (signOut)
src/lib/supabase/       client.ts (browser), server.ts (RSC/actions + admin client), middleware.ts
src/lib/permissions.ts  permission keys, route rules, pure helpers (edge-safe)
src/lib/auth.ts         getSession (cached per request) + server guards
src/lib/mailer.ts       sendMail() (SMTP; only the queue drain calls it)
src/lib/email-queue.ts  enqueueEmail(s), PRIORITY, quotaToday(); mail-cron.ts drains it; email-templates.ts
src/lib/bulk-email.ts   audience check + recipients + queueBulk (messages.*)
src/lib/markdown.ts     renderMarkdown (sanitising; used by previews, pages and email)
src/lib/id-card-*.ts(x) card PNG render (next/og) + Storage cache; member-events.ts approve/reject side effects
src/lib/groups.ts       study group schema + types
src/lib/home.ts         home page data; content.ts schemas + Dhaka datetime; upload-image.ts browser resize+upload
src/middleware.ts       session refresh + route gating
src/components/         navbar, site-footer (privacy/terms/contact), legal-page, theme toggle, sign-in button, user menu, watermark, page-shell, dashboard-shell + side-nav,
                        idle-guard + signed-out-notice (session timeouts),
                        committee-tree, person-avatar, action-button, route-states, announcement-list,
                        home/, admin/, ec/, member/, profile/, join/, gallery/
supabase/migrations/    001 profiles, 002 permissions, 003 public committee, 004 events, 005 gallery, 006 membership,
                        007 members, 008 email queue + id-cards, 009 profile visibility + avatars, 010 committee by term,
                        011 admin read models, 012 announcements + resources, 013 home content,
                        014 admin_update_member, 015 study groups, 016 mail cron (pg_net + Vault), 017 drop membership_applications,
                        018 super admins + my_access standing + idle_timeout_minutes,
                        019 service_role grants, 020 committee people (name-only committee members), 021 perf indexes, 025 hot-query indexes, 022 any email + one-click approve, 023 photos + roles + link photos, 024 Google photo refresh at every sign-in + backfill
supabase/seed.sql       local-only seed (db reset); never runs on db push
public/brand/           in-data-we-trust.png (fixed watermark behind every page)
```

## Design system
Dark `#07080C`, light `#F5F6F8`, green `#6CCB4A` (primary), blue `#1E6FE8` (`#5B9BFF` on dark). Use the `brand-green` / `brand-blue` Tailwind colours and the `glass` utility for frosted panels. Headings: Space Grotesk (`font-heading`); body: Inter.

## Permission model
- **No roles.** Access comes from committee positions. `profiles.is_super_admin` grants everything (has_permission() returns true for every key). It isn't in the column UPDATE grant: change it only through `set_super_admin(target, value)` (018: super admins only, audited `super_admin.grant`/`revoke`, refuses to remove the last one) from `/admin/super-admins`, or SQL.
- Tables: `permissions` (17 fixed keys), `positions` (20 seeded, tier 1 = most senior, `max_holders` NULL = unlimited, President = 1), `position_permissions`, `committee_terms` (member, position, term_label, start_date, end_date), `audit_log`.
- A term is **active** when `start_date <= today <= end_date` (NULL end = open-ended) and its position is `active`.
- `public.has_permission(key)` is the single source of truth. **Every RLS policy must use it.** `public.my_access()` returns `{is_super_admin, permissions[], member_status, on_committee}` for the app (`parseAccess`).
- Holder limits: a trigger rejects terms whose date range overlaps existing holders once `max_holders` is reached; a check constraint pins President to 1.
- Anti-escalation (RLS): `committee.manage` holders can't write their own terms. Tier 1–2 terms, tier 1–2 positions and `position_permissions` are super-admin only.
- `audit_log` is append-only: a trigger blocks UPDATE/DELETE/TRUNCATE, even with the secret key. Privileged table changes are logged automatically. Server code logs other actions with `log_audit()` (secret key only).
- Positions and default permissions are seeded **inside migration 002**, so production gets them.
- Public committee listing: `public.current_committee()` (migration 003, security definer) returns current terms in active positions with **public fields only** (name, avatar, department, batch). Use it for public pages; never open `profiles` RLS or use the secret key for that. `/committee` reads it via `src/lib/committee.ts`.
- Events (migration 004): public sees `published` + `cancelled`; drafts only with `events.manage`. Public pages also filter status explicitly, so managers never see drafts there. URL columns are constrained to `http(s)://`. Dates are always formatted in `Asia/Dhaka` (`src/lib/event-format.ts`), never the server's timezone.
- Gallery (migration 005): `gallery_albums` (optional `event_id`) + `gallery_photos`, managed with `gallery.manage` (seeded to events.manage holders + Media & Press + Creative Designer). Photos are visible when their album is published. List/detail read the `gallery_album_cards` view (security invoker, so RLS applies; cover = first photo by `sort_order`). Uploads go to the public `gallery` Storage bucket (10 MB, jpeg/png/webp/avif; writes need `gallery.manage`). `next/image` optimises only our Storage URLs (`remotePatterns` from `NEXT_PUBLIC_SUPABASE_URL`, `canOptimizeImage()` in `src/lib/image-src.ts`); other URLs render `unoptimized`.
- Membership (migration 006): its `membership_applications` table was dropped in 017 (rows archived to `audit_log`). `/join` signs people in, then shows the `members` application form or its status. Form validation lives in `src/lib/membership.ts` (shared by form and action); the DB re-checks. `/join?next=…` still bounces signed-in users straight to `next`.
- Members (007): `members` is the membership record. Status pending → active | rejected, active ↔ suspended, active → alumni (nightly `refresh_alumni_status`, pg_cron). bKash TrxID + fee. The approvals page calls `verify_and_approve_member(member, trxid)` (022): marks the payment verified and approves in one transaction (both audited; refuses if the TrxID changed since the reviewer saw it); `approve_member` assigns `DSC-YYYY-NNNN`, never own. `verify_payment` still works but the UI no longer uses it. The application email (`university_email`, label "Email") accepts any valid address since 022, prefilled with the Google email. `site_settings` single row (fee, bKash number/name; super admin edits). `review_queue()`, `verify_member(code)` for /dashboard/approvals and /dashboard/verify. Fixed fields (student ID, department, batch, graduation) are corrected only via `admin_update_member(...)` (014, `members.edit`, never own, audit `members.edit_details`).
- Email (008): `email_queue` is server-only (secret key). Everything is queued; `/api/cron/send-mail` drains it every 10 min (016: pg_cron job `dsc-send-mail` → `call_send_mail()` → pg_net, reading Vault secrets `dsc_cron_secret` + `dsc_site_url`; `vercel.json` only a daily backup) within `DAILY_SEND_LIMIT` (Dhaka day), priority transactional > digest > bulk, 3 attempts. Bulk mail respects `profiles.email_opt_out`.
- Welcome email (approve and "Resend welcome email"): drawn card + `sendNowOrQueue()` (`src/lib/mail-cron.ts`) sends immediately with the secret key and records the row in `email_queue`; on a Gmail error or the daily limit it stays pending for the cron retry. Outcome audit `email.welcome`; toasts "Approved. Email sent" / "… Email will retry automatically" (`src/lib/welcome-result.ts`).
- Photos (023): `profiles.avatar_url` is DERIVED = coalesce(`custom_avatar_url`, `google_avatar_url`); `members.photo_url` mirrors it (triggers). Google photo (`avatar_url`, else `picture`) syncs from `auth.users` metadata at sign-up and every sign-in (024: trigger on `raw_user_meta_data`, `last_sign_in_at`). The app shows `displayAvatar(profile, user)` (`src/lib/avatar.ts`; falls back to the session's Google photo) through `PersonAvatar` (initials only without a photo or if it fails; Google images use `referrerPolicy="no-referrer"`). Only current committee members upload their own (`set_profile_photo`, avatars storage RLS `is_current_committee`); committee.manage may set any committee member's (uploads to `avatars/committee/`). Linking a name-only person: club photo applied if the account has none, else `pending_avatar_url` → one-time `PhotoChoicePrompt` (root layout) → `resolve_photo_choice`; unused uploads are deleted (`deleteUnusedAvatar`). Never write `avatar_url` directly.
- Admin members (023): `member_directory(p_role => 'committee', p_sort => 'role')` + `position_tier`, `past_ec`, `is_super_admin`; Role badges in `member-table.tsx`. The filter tabs, sort header and pagination are plain `<a>` links: client-side navigation to the same admin page with only a new query sometimes never commits (also seen on /admin/audit at commit e4b28b4).
- ID cards (008): private `id-cards` bucket, PNG cached per fingerprint (`ensureCard`). Profile (009): `show_*` toggles decide what the committee pages expose; public `avatars` bucket (own folder only).
- Committee people (020): `committee_people` = committee members without an account (name, photo in `avatars/committee/`, dept, batch, private email, links). A term has **exactly one** of `member_id` / `committee_person_id` (check `committee_terms_one_holder`); holder limits count both. Public reads only public columns of people who hold a term; writes = `committee.manage`; delete blocked while they hold a term. `create_committee_person_with_term()` (invoker, so RLS applies), `link_committee_person(person, profile)` moves terms onto an account (same anti-escalation rules, audit `committee_people.link`), `committee_people_admin()`. Code reading `committee_terms.member_id` must allow NULL.
- Committee (010): `current_committee()` / `committee_by_term(label)` / `past_committee_terms()` return tree rows (`row_tier`, `row_order`; "equal to" positions share a row).
- Admin (011): permission-checked definer read models `member_directory`, `member_status_counts`, `committee_candidates`, `committee_terms_admin` (`can_edit`), `audit_feed`, `audit_actions`. `log_audit_as(actor, …)` (secret key) records who did a secret-key action; use `logAudit()` in `src/lib/audit-server.ts`.
- Announcements (012): `announcements` (audience public|members, pinned, status published|hidden, `emailed_at` server-only). Post = `announcements.post` (own edits), moderate = edit/hide/delete any. Members-only posts need an **active** member (`is_active_member()`). Read via `announcement_feed` view (adds `author_name()`, which only resolves people who posted).
- Resources (012): `resources` pending → approved | rejected; share = `resources.post`, approve = `resources.moderate` (their own shares auto-approve). Approved visible to active + alumni members. `email_recipients(dept, batch, alumni)` (secret key) and `member_segments()` feed /dashboard/email.
- Home (013): `home_blocks` (`about`, `join_cta`; seeded, edit-only, `events.manage`), `site_stats()` public counts, public `event-covers` bucket (events.manage). The gallery reuses 005's tables (no `gallery_items`).
- Study groups (015): `study_groups` + `study_group_members`. Start = active member or `groups.create` (creator auto-joins, max 5 open each); join = active members; open groups visible to active + alumni; creator or `groups.manage` edits/deletes/removes members; hide = `groups.manage`. Discord invite only via `study_group_invite(id)` (members/creator/moderators); roster via `study_group_roster(id)` (respects show_* toggles); list reads `study_group_cards`.
- Green **text** uses `text-brand-green-ink` (brand green fails contrast on the light background); `brand-green` is for fills, rings and the wordmark.

### App side
- **Public site is the same for everyone** (same navbar and pages; public pages show public announcements only). The only difference: people with a Dashboard (`hasDashboard`: members pending/active/alumni, or any role = super admin, active term or any permission) get "Dashboard" instead of "Join Us" in the navbar and avatar menu, and every Join Us button becomes "Dashboard" ("View application" when pending): use `joinCta()` (client: `<CtaLink>`). Rejected/suspended members and people who never applied see Join Us (`/join` shows their status). Nobody is ever auto-redirected to `/join`.
- **Static public pages, client session.** The root layout and `Navbar` read no cookies, so public pages are static/ISR (`export const revalidate = 60`; `[slug]`/term pages use `generateStaticParams() → []`). Session-dependent UI reads `useSessionView()` (`src/components/session-provider.tsx`): no `sb-…-auth-token` cookie → signed out, no request; dashboard/admin layouts hand over the server view (`SessionHydrator`, `getSessionView()`); otherwise one `GET /api/session` per full load (`SessionView`, `src/lib/session-view.ts`). Islands: `NavAccount`, `CtaLink`, `SessionExtras` (lazy `IdleGuard` + `PhotoChoicePrompt`) in `src/components/session-ui.tsx`. Never call `getSession()`/`cookies()` from the root layout, navbar, footer or a public page (it makes every page dynamic). `/committee?term=X` is rewritten by middleware to the static `/committee/term/X`.
- Navbar links: `NavLinks` (md+) and `MobileNav` (`src/components/nav-links.tsx`): under md a hamburger next to the avatar opens `MobileNavDrawer` (lazy; Radix Sheet from the top: links with 48px targets, theme toggle, Sign in/out, and on `/dashboard`/`/admin` the side nav). Active = the path or anything under it (`isActive`), with `aria-current="page"`; the side nav does the same. Links use `PrefetchLink` (viewport prefetch + full prefetch on hover/touchstart/focus; `staleTimes.static` 30 s); `NavProgress` (root layout) shows a top bar from the click until the URL changes; every page folder has a `loading.tsx` (except `/`, the hero has its own loader).
- The side nav (`DashboardShell`, groups Member / Committee tools / Admin from `SIDE_NAV` filtered by `sideNavFor(access)`) appears only on `/dashboard/*` and `/admin/*` (md+; on phones it is inside the navbar menu). Pending applicants only get Overview.
- Route rules live in `DASHBOARD_ROUTES` / `ADMIN_ROUTES` in `src/lib/permissions.ts` (`standing`: "dashboard" | "full" | "card", plus permissions). `/admin` needs access to at least one admin page; `/admin/settings` and `/admin/super-admins` are super admin only. Denied → `/dashboard?denied=1` (or `/?denied=1` without a Dashboard); signed out → `/?signin=1&next=…`. `SignedOutNotice` toasts these and strips the params.
- Checks happen in three places: middleware (signed in or not only: cookie + `auth.getSession()`, **no database calls**), section layouts, and each page (`await requireRoute("/dashboard/…" | "/admin/…")`). When you add a page, add its rule to the table, to `SIDE_NAV` if it belongs in the menu, **and** call `requireRoute` in the page. Old `/ec/*`, `/profile`, `/id-card`, `/resources`, `/groups` URLs redirect (next.config.ts; printed QR codes use `/ec/verify/<code>`).
- Sessions (`src/lib/session-policy.ts`): idle sign-out after `site_settings.idle_timeout_minutes` (default 30; `/admin` pages max 15) with a 60 s warning, shared across tabs via the `dsc_last_active` cookie + BroadcastChannel (`IdleGuard` in the root layout); middleware also enforces it (setting from the HMAC-signed httpOnly `dsc_idle_setting` cookie written by `/api/session` and the sign-in callback, `src/lib/idle-cookie.ts`; default when missing) and a 7-day absolute limit (access token `amr` time). Both end at `/?signed_out=idle|expired` (`SignedOutNotice`).
- Buttons: one `Button` (`src/components/ui/button.tsx`): `default` = primary gradient pill, `secondary`/`outline` = glass, `ghost`, `destructive`, `link`; `loading` shows a spinner and disables. Style links/labels with `buttonVariants()`, never ad-hoc button classes.
- Client components must not import modules that pull in zod just for constants: use `membership-data.ts`, `content-data.ts`, `profile-data.ts` (zod-free).
- Public data (home, committee, events, gallery, public announcements) is read with `createPublicClient()` (anon, no cookies) through `publicCached()` (`src/lib/public-cache.ts`, `PUBLIC_CACHE_SECONDS`, default 60, 0 = off; the e2e runner sets 0). Any action that changes that data must call `revalidatePublic(area…)` (tags + `revalidatePath` of the static pages). Don't use `revalidatePath("/", "layout")` (it drops every static page); revalidate `/dashboard` and `/admin` layouts instead. e2e specs write the DB directly, so `tests/e2e/lib.mjs` `sql()` purges the static pages via `/api/e2e/revalidate` (404 unless `E2E_DIST_DIR` is set).
- Server actions: `assertPermission(key)` / `assertAccess(req)`, which throw instead of redirecting. Return `ActionResult` (`src/lib/action-result.ts`; `friendlyDbError` maps DB errors) and toast it with sonner.
- UI checks (`can`, `satisfies`, `visibleRoutes`) only decide what to show. RLS is the real enforcement.

## Database conventions
- New migrations: `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql`. Never edit a migration that has been pushed; add a new one.
- Functions: `set search_path = ''`, schema-qualify everything. Use `security definer` only when the function must bypass RLS, and revoke execute from `anon`/`authenticated` unless clients need it.
- Avoid reserved words as parameter names (e.g. `position`); use a `p_` prefix.
- Supabase grants new tables to `anon`/`authenticated` by default: revoke, then grant only what's needed.
- No local Docker or psql. Migrations are tested with PGlite in `tests/db/migrations.test.mjs` (stub `auth` schema: `auth.users`, `auth.uid()` reading `request.jwt.claim.sub`, roles `anon`/`authenticated`/`service_role`; stub storage, Vault, pg_net). Add tests there for every new migration, and an e2e spec in `tests/e2e/` for new pages.

## Home hero (`src/components/hero/`)
Port of `reference/hero.html` (three.js, pinned to 0.160.0 to match the reference). `shaders.ts` is verbatim; keep `engine.ts` close to the original so the look doesn't drift. `hero-stage.tsx` is loaded with `next/dynamic` (`ssr: false`); `hero.tsx` server-renders the loader. The hero section is one viewport tall (`calc(100dvh+0.75rem)`, md `calc(100dvh-0.5rem)`, pulled up under the navbar: `-mt-[4.75rem]` / md `-mt-[5.5rem]` = pt-3 + navbar height h-16 / md 76px; change them together); real page scroll over `SCROLL_SPAN_VH` (0.42 viewport, smoothed by `SCROLL_FOLLOW`) drives the story. The stage is `fixed` until the handoff; content scrolls over it with `z-10`. The navbar is hidden while the loader shows (`data-hero-loader`). Once "IN DATA we trust" forms, the canvas hides and the fixed site `Watermark` (same image, same size and centre, verified pixel-identical) takes over, then shrinks/fades to its resting opacity (light 0.18, dark 0.22) over the next `FADE_SPAN_VH` (0.336 viewport) while content (glass panels) scrolls over it; scrolling back reverses. The engine drives it via `setWatermark()` in `src/lib/watermark.ts` (CSS vars `--wm-t`, `--wm-size-t`, `--wm-on`); keep the `.wm-art` hero size in `globals.css` in sync with `imgFit(END, 0.82, 0.62)` in `engine.ts`. Assets live in `public/brand/`; `*-dark.png` files are precomputed "lifted" dark-mode variants.

## Auth flow
`SignInButton` (label "Sign in", no icon) is a form posting to the `signInWithGoogle` server action (`src/app/auth/actions.ts`), which calls `signInWithOAuth({ provider: "google", redirectTo: /auth/callback?next=… })` server-side and redirects to Google, so no Supabase JS ships for it. `next` = the explicit prop, else `?next=`, else the current page. The callback route exchanges the code and redirects to `safeNextPath(next)` (same-origin paths only, default `/`). Profiles are created by the `on_auth_user_created` trigger.
