# Overnight build notes

Started 2026-12-11. Working tree was clean at `2331267 graphics check`.
Nothing here is committed: every change is uncommitted in the working tree.

## Migration numbering

The brief asked for migrations "005, 006, …", but `005_gallery` and `006_membership`
already exist (committed earlier). They were left untouched, and the new files continue
the sequence:

| Brief | File |
|---|---|
| Step 1 "005" members, settings, bKash | `20261211000007_members.sql` |
| Step 3/4 "006" email queue, id-cards bucket | `20261211000008_email_queue_id_cards.sql` |
| Step 5 "007" profile visibility | `20261211000009_profile_visibility.sql` |
| Step 6 committee by term | `20261211000010_committee_by_term.sql` |
| Step 7 admin read models (not in brief) | `20261211000011_admin.sql` |
| Step 8 "008" announcements, resources | `20261211000012_announcements_resources.sql` |
| Step 9 "009" home content | `20261211000013_home_content.sql` |

---

## Step 1: members table, join form, bKash ✅

**Migration `20261211000007_members.sql`**
- `site_settings` (single row: `membership_fee` 205, `bkash_number` 01700000000, `bkash_account_name`). Public read; update needs `positions.manage` (super admin passes via `has_permission`). Audited.
- `members` (id = profiles.id) with every field from the brief, plus `suspension_reason` and `consented_at`. CHECKs: DIU email, BD mobile, TrxID `^[A-Z0-9]{8,12}$`, graduation on the 1st, interests from the fixed list, http(s) links.
- `members_enforce` trigger: applicants can't set status/codes/review fields; application fields are editable only while pending or rejected; editing a rejected row re-submits it as pending; changing payment details clears payment verification.
- Functions (security definer, permission-checked, refuse to act on your own row, `log_audit`): `verify_payment`, `approve_member` (needs verified payment; assigns `DSC-YYYY-NNNN` from a per-year counter; active/alumni from graduation month; sets `profiles.member_since`), `reject_member(reason)`, `suspend_member(reason)`, `unsuspend_member`, `regenerate_verify_code`, `member_flags()` (duplicate TrxID / short payment, for reviewers only).
- `refresh_alumni_status()` flips active↔alumni both ways and logs each change; scheduled with pg_cron `5 18 * * *` UTC = 00:05 Dhaka (only if pg_cron is available, otherwise a NOTICE).
- DB tests: +41 (193 total, all passing).

**App**
- `src/lib/membership.ts`: zod schema shared by form and action (react-hook-form + `@hookform/resolvers`).
- `src/lib/membership-server.ts`: `getSiteSettings()`, `getMyMember()`.
- `/join` (`page.tsx`, `actions.ts`, `components/join/application-form.tsx`): Google sign-in, then one glass form with all fields, bKash box (fee, number, copy button, steps, reference = student ID), month picker with the alumni hint, consent checkbox. States: member / pending / suspended / rejected (reason + "Apply again", form prefilled).
- `/dashboard`: status timeline (`components/member/status-timeline.tsx`) Submitted → Payment verified → Approved, rejection reason with "Apply again", suspended notice, member code + ID card link.
- Root layout: sonner `<Toaster>`. New date helpers `formatInstant`, `formatMonthYear` (Dhaka).
- Removed `components/join/withdraw-button.tsx` (no withdraw in the new model).

**Decisions**
- `membership_applications` (migration 006) is superseded but left in place (never edit pushed migrations). Drop it in a later migration once you're happy.
- "Amount sent" is a field (prefilled with the fee) so short payments can be flagged.
- Photo on the application = the Google avatar; members change it on /profile (Step 5).
- A person approved under the old 006 flow (has `member_since`, no `members` row) sees the new form. Nobody should be in that state in production yet.

**Checks**: tsc, lint, build, DB suite pass. E2E (puppeteer against a PGlite PostgREST stand-in running the real migrations): 18/18, including 375px.

## Step 2: approvals and verify ✅

**DB** (added to `20261211000007_members.sql`, which hasn't been pushed): `review_queue()` (needs `members.approve`; pending rows with name, photo, payment, flags, `is_self`), `verify_member(code)` (needs `members.view`; public card fields only; pending/rejected codes don't verify), `current_position_of(member)` (internal). +5 DB tests (198).

**App**
- `/ec/approvals` (`page.tsx`, `actions.ts`, `components/ec/approval-list.tsx`): one glass card per applicant with photo, name, student ID, dept/batch, graduation, contact, TrxID, sender, amount, submitted time, and red flags for a duplicate TrxID or short payment. "Mark payment verified" shows who verified and when; Approve stays disabled until the payment is verified; Reject opens a dialog that needs a reason. Your own application shows a note instead of buttons. Server actions call the definer functions; results appear as sonner toasts. Empty state included.
- `/ec/verify` (GET form, works without JS) and `/ec/verify/[code]`: big badge (Active / Alumni / Suspended / Not found), photo, name, code, position or "Member", department, batch, valid until, member since.
- Shared: `lib/action-result.ts` (`friendlyDbError`: our RAISE messages pass through, everything else becomes a generic message), `components/person-avatar.tsx`, `lib/member-events.ts` (approval/rejection side effects, filled in by Steps 3–4).

**Checks**: tsc, lint, build, DB 198/198. E2E 24/24 (Treasurer is refused approvals but can verify; plain member refused; 375px, no overflow).

## Step 3: email queue over SMTP ✅

**Migration `20261211000008_email_queue_id_cards.sql`** (the brief's "006"; it also holds Step 4's bucket)
- `email_queue` (to_address, subject, html, text, attachments jsonb, kind, priority, status pending|sending|sent|failed, attempts, last_error, send_after, locked_at, sent_at, created_by). RLS on, no policies, all grants revoked, so only the secret key can touch it. Column is `to_address` because `to` is awkward in SQL.
- Attachments are stored as Storage references (`{filename, contentType, bucket, path}`), not bytes, to keep rows small.
- Service-role-only functions: `claim_email_batch(limit, max)` (locks with `skip locked`, respects the per-Dhaka-day limit, reclaims rows stuck in `sending` for 15+ min), `finish_email(id, error)` (retry after 5 min, then 30 min; the 3rd failure is final), `email_sent_today()`, `dhaka_day_start()`, `permission_holder_emails(permission)`.
- +15 DB tests (213).

**App**
- `src/lib/mailer.ts`: port 465 + `secure` by default (STARTTLS if another port), pooled, attachments.
- `src/lib/email-templates.ts`: branded table-based HTML + plain text for welcome (with card), rejection with reason, card reissued, daily pending digest, announcement, test. Everything is escaped.
- `src/lib/email-queue.ts`: `enqueueEmail(s)` (secret key, chunks of 500), `quotaToday()`, `PRIORITY` (10 transactional, 5 digest, 0 bulk).
- `/api/cron/send-mail` (GET/POST): needs `Authorization: Bearer $CRON_SECRET` (what Vercel Cron sends) or `x-cron-secret`; refuses to run if CRON_SECRET is unset or under 16 chars. Sends up to 50 per run, highest priority first, under `DAILY_SEND_LIMIT` (default 450) per Dhaka day. After `DIGEST_HOUR_DHAKA` (default 9) it queues one pending-applications digest per day to everyone who can approve, only if something is pending.
- Rejections now queue the reason email (`src/lib/member-events.ts`).
- `vercel.json`: cron `*/10 * * * *`. `.env.example`: CRON_SECRET, DAILY_SEND_LIMIT, SITE_URL (+ optional DIGEST_HOUR_DHAKA, documented in the morning section).

**Decision / caveat**: Vercel **Hobby** plans only allow daily crons; every 10 minutes needs Pro. The pg_cron + pg_net alternative is in the morning section below.

**Checks**: tsc, lint, build, DB 213/213. E2E 11/11 against the SMTP sink: auth, priority order, attachment failure → retry, digest once a day, daily limit cap.

## Step 4: digital ID card ✅

- **Render** `src/lib/id-card-render.tsx`: `next/og` `ImageResponse` (that is `@vercel/og`/satori, already bundled with Next) + `qrcode`. 1012×638 PNG (CR80 ratio): logo, round photo (initials fallback), name, position or "Member", member code, department, batch, status, "Valid until <Month YYYY>", and a QR to `<SITE_URL>/ec/verify/<verify_code>` with the code printed under it.
- Photos are only fetched over https (or our own Storage), with a 5 s timeout and 5 MB cap; anything else falls back to initials.
- Logo is embedded as a 16 KB base64 PNG (`src/lib/brand-logo.ts`, generated from `public/brand/hero-logo-dark.png`) so it's always in the serverless bundle.
- **Storage**: private bucket `id-cards` (in migration 008, PNG only, 2 MB). Policy: members read their own `<id>/…`, `members.view` reads all; writes are secret-key only. `members.card_path / card_generated_at / card_fingerprint` added.
- **Issue** `src/lib/id-card-server.ts`: `issueWelcome()` runs on approval (card + welcome email with the card attached, via the queue). `ensureCard()` regenerates when the fingerprint (name, photo, position, status, graduation, verify code…) changes, so position, photo and verify-code changes are picked up automatically the next time the card is viewed or emailed. Admin actions (Step 7) also call it right away. `emailCard()` + `recentCardEmails()` (one re-send per 10 minutes).
- **Pages**: `/id-card` (view, "Download PNG", "Email it to me again", states for pending/suspended/none). `/id-card/card.png` route handler: member's own session reads the private object (RLS), `cache-control: private, no-store`, `?download=1` for attachment.
- **Font**: satori only has the bundled Noto Sans Regular offline. To use Space Grotesk on the card, add `SpaceGrotesk-Bold.ttf` to the repo and pass it in `ImageResponse({ fonts: [...] })`. I didn't download font files overnight.

**Checks**: tsc, lint, build, DB 213/213. E2E 14/15: approve → card in bucket → welcome email with `DSC-ID-<code>.png` delivered through cron to the SMTP sink; page/download/rate limit; position change regenerates; non-member 404, signed-out 401; 375px. The one miss was the test reading the approve toast after it auto-dismissed (test timing, fixed).

## Step 5: profile and public visibility ✅

**Migration `20261211000009_profile_visibility.sql`** (the brief's "007")
- `profiles`: `show_department` / `show_batch` (default on), `show_email` / `show_linkedin` / `show_phone` (default off), `email_opt_out`. Column UPDATE grants added. NOT VALID checks for name length, http(s) avatar URL, BD phone (new writes only, so older rows can't break the push).
- `current_committee()` dropped and recreated (its return type changed). Photo = member photo or profile avatar; department/batch/email/linkedin/phone are NULL unless the person opted in.
- Public `avatars` bucket (2 MB; jpeg/png/webp); users write and delete only `avatars/<uid>/…`.
- +12 DB tests (223). The old "no email/phone columns" test now asserts they're NULL by default.

**App**
- `/profile` (`page.tsx`, `actions.ts`, `components/profile/*`, `lib/profile.ts`): name, phone, GitHub/LinkedIn and interests (members only; stored on `members`), five visibility switches, "Stop club emails". react-hook-form + zod, toasts.
- Photo: centre-cropped and resized in the browser to 512×512 **JPEG**, uploaded with the user's own session, then `setAvatar()` checks the URL is inside the user's own avatars folder, updates profile + member photo, deletes older uploads, and refreshes the ID card.
- `lib/committee.ts` type gained `email`, `linkedin`, `phone`.

**Decisions**
- Photos are JPEG, not WebP: satori (the card renderer) can't decode WebP. The renderer also ignores unsupported types and retries without the photo, so a bad photo never blocks a card.
- Student ID, department, batch and graduation are fixed after approval (the DB trigger already enforces this); the page says to ask the committee. Admin editing of those is listed under unfinished.
- The avatars policies use `auth.uid()` folder checks rather than `has_permission()`, the same pattern as "edit your own profile".

**Checks**: tsc, lint, build, DB 223/223. E2E 9/9 (real file upload → 512 JPEG; old file removed; card regenerated; toggles reflected in the public RPC; 375px).

## Step 6: committee tree and past committees ✅

**Migration `20261211000010_committee_by_term.sql`**
- Internal `committee_rows(term_label | null)` (security definer, not callable by clients) builds public rows: photo, name, position, term, and department/batch/email/linkedin/phone only when the person opted in.
- `row_tier` / `row_order`: a position with `equal_to_position_id` sits on that position's row, right after it, even if the other position is vacant that term.
- Public wrappers: `current_committee()` (recreated; it now also returns `row_tier`, `row_order`), `committee_by_term(label)` (every term with that label, including since-retired positions), `past_committee_terms()` (labels with no current term, newest first, with head count).
- I moved the `current_committee()` rewrite here from 009 so it's defined once (neither file has been pushed).
- +7 DB tests (230).

**App**
- `components/committee-tree.tsx`: one row per tier; circular photos with initials fallback, green ring for tiers 1–2; thin connectors (vertical between rows; on md+ a bar plus stubs). Rows wrap on mobile and connectors simplify. Clicking a person opens a right-side sheet with only their public fields (mailto/tel/link only when public).
- `/committee`: "Current" + one tab per past term (`?term=…`, server-rendered, shareable; unknown terms fall back to current). Empty and error states.
- `lib/committee.ts`: `getCommittee(term)`, `getPastTerms()`. Removed the unused `components/committee-card.tsx`.

**Checks**: tsc, lint, build, DB 230/230. E2E 10/10 (row order, Treasurer beside GS, sheet hides a private phone, past tab, fallback, 375px, empty state).

## Step 7: admin panel ✅

**Migration `20261211000011_admin.sql`** (new, not in the brief's numbering): permission-checked definer read models so admin pages can show names without opening `profiles` RLS: `member_directory(status, search, limit, offset)` + `member_status_counts()` (members.view), `committee_candidates(search)` + `committee_terms_admin()` (committee.manage; includes `can_edit` from the anti-escalation rule), `audit_feed(actor, action, from, to, …)` + `audit_actions()` (audit.view; Dhaka date filters). `log_audit_as(actor, …)` (service role only) lets server code record *who* did something done with the secret key. +13 DB tests (244 at this point).

**App** (all writes go through the user's own session, so RLS + triggers are the real rules)
- **Section nav** (`components/section-nav.tsx`) in the `/ec` and `/admin` layouts: tabs for only the pages you can open.
- **/admin/members**: status tabs with counts, search (name/email/student ID/code/TrxID), 50 per page. Row menu: regenerate card, new QR code + email card (rotates `verify_code`), suspend with reason (dialog), unsuspend. Bulk select: regenerate cards, suspend, export selected. **CSV export** `/admin/members/export` (members.export; UTF-8 BOM, formula-injection safe, filtered like the page, audit-logged with the actor).
- **/admin/positions**: positions grouped by tier; add/edit dialog (name, tier, "equal to", max holders; President locked at 1); retire/reactivate switch; up/down ordering within a tier; tier 1–2 rows locked unless super admin; **permission grid** (positions × 17 permissions; the brief said 16 but there are 17 keys including `gallery.manage`), editable by super admins only.
- **/admin/committee**: search a person, pick a position (tier 1–2 disabled for non-super-admins), term label (defaults to the Dhaka academic year, e.g. 2026-27), start/end dates. Past dates record earlier committees. Terms grouped by label; "End today" and remove (two-click confirm). DB errors become toasts, e.g. "Position "President" already has 1 active holder(s) (max 1)".
- **/admin/audit**: filters for actor (name/email, or "system"), action (dropdown), from/to date; paginated; shows changed fields only for updates.
- **/admin/settings** (super admin): fee, bKash number and name; "Send test email to me" (via the queue); "Send queued mail now" (runs the same drain as cron; `lib/mail-cron.ts`); today's quota; recent permanent failures.
- `friendlyDbError` now passes through our trigger messages and explains RLS refusals.

**Decisions**
- Up/down buttons instead of @dnd-kit (no new dependency; keyboard friendly).
- Ordering swaps `sort_order` with the neighbour in the same tier.
- zod `.uuid()` in v4 is strict RFC 4122; switched to `z.guid()` so every Postgres uuid is accepted.

**Checks**: tsc, lint, build, DB pass. E2E 42/42 (GS, super admin, Treasurer and member roles; 375px for all five pages).

## Step 8: EC tools (announcements, bulk email, resources) ✅

**Migration `20261211000012_announcements_resources.sql`**
- `announcements` (title, body markdown, audience public|members, pinned, status published|hidden, created_by, published_at, emailed_at). Posting (`announcements.post`) publishes immediately. Authors edit/delete their own; `announcements.moderate` can edit, hide/unhide or delete any. A trigger stamps the author and stops non-moderators from hiding. `emailed_at` is server-only, so a post is emailed at most once. Anon sees published public posts; members-only posts need an **active** member (`is_active_member()`).
- `resources` (title, url http(s) only, type, tags ≤ 8 normalised to lower case, description, status pending|approved|rejected, reviewer stamp). `resources.post` shares (pending); `resources.moderate` approves/rejects, and their own shares are auto-approved. Sharers can withdraw their own pending links and can't edit after review. Approved links are visible to active **and alumni** members, plus sharers.
- Views `announcement_feed` / `resource_feed` (security invoker) add `author_name()`, which returns a name only for people who have posted something, so it can't be used to look up arbitrary profiles.
- `email_recipients(dept, batch, include_alumni)`: service role only; active members (optionally alumni), opt-out respected, deduped by email. `member_segments()`: departments/batches for the pickers (needs a messages.* permission).
- Both tables are audit-logged by the generic trigger. +37 DB tests (281 total).

**App**
- `lib/markdown.ts`: one sanitising renderer (marked) used by the composer preview, the public pages and email. Raw HTML is escaped; links and images must be http(s) (links may be mailto). `.md-prose` styles live in globals.css (no typography plugin).
- **/ec/announce**: composer with live side-by-side preview (tabs on mobile), audience, pin, and optional "Also email it" with an audience picker. The list has Edit, Hide/Unhide (moderators), Email (once; for messages.* holders) and Delete (two-click).
- **/ec/email**: subject + markdown body; audience = all active members (messages.send_all) or department/batch (send_segment), optionally plus alumni. Shows a live recipient count, today's remaining quota and how many days the overflow will take. Two-step confirm, then queued at bulk priority. Audit action `messages.send_all` / `messages.send_segment` with the recipient count.
- **/announcements** (public; members-only posts appear when signed in as an active member). `AnnouncementCards` is ready for the home page (Step 9).
- **/resources** (members): search (title/description/tag), type filter, clickable tags, "Your submissions" with withdraw, share form for resources.post. Signed-in non-members see a "For members" panel with a link to /join.
- **/ec/resources** (resources.moderate): pending queue with Approve/Reject, recently reviewed with Delete. Added to `EC_ROUTES`.
- New helpers: `assertAccess(req)` in auth.ts, `components/action-button.tsx` (bound server action + optional two-click confirm), `lib/bulk-email.ts` (audience validation, recipients, queueBulk), `lib/bulk-email-types.ts` (client-safe type).

**Decisions**
- Members-only announcements are for **active** members only (alumni see public posts); the resource library includes alumni. Note: the brief said "signed-in active members" for announcements and didn't specify for resources.
- Bulk email doesn't block over the daily limit; it queues everything and the cron spreads it over days. The composer says how many days.
- I did not add "Announcements" to the navbar, because the brief says not to change the navbar look. It's linked from the home section (Step 9) and the email footer.

**Checks**: tsc, lint, build, DB 281/281. E2E 52/52 (Treasurer posts, anon/member/non-member visibility, GS hide/unhide/email/edit/delete, PR segment email with confirm + audit, opt-out count, resources share → review → search/type/tag filters, alumni access, 375px on five pages).

## Step 9: home content + /admin/content ✅

**Migration `20261211000013_home_content.sql`**
- **No `gallery_items` table.** Migration 005 already has `gallery_albums` + `gallery_photos` (image_url, caption, alt, sort_order, optional event link) and the public `gallery` bucket, so I reused them; a parallel table would split the gallery in two. `/gallery` (masonry + lightbox) already existed from 005 and is unchanged.
- `home_blocks` (id, title, markdown body): seeded `about` and `join_cta`, public read, editable by `events.manage` (no new permission key), and clients can't add or delete blocks. Audit-logged.
- `site_stats()`: public, counts only (active members, alumni, events held, upcoming, published photos, current committee size).
- `event-covers` bucket (public, 5 MB, images; writes need `events.manage`).
- +10 DB tests (291 total).

**Home page** (`src/app/(public)/page.tsx`, `components/home/sections.tsx`, `lib/home.ts`). The hero, the intro panel and the pillars are unchanged. Below them, all on glass panels:
- About block with live counts.
- Latest 3 announcements (pinned first).
- 3 upcoming events, or an empty message.
- Committee preview: top 3 tree rows, `interactive={false}`, "Meet all N" link.
- Gallery strip: newest published albums, round-robin so one album doesn't fill it, links to each album.
- 3 past events.
- Join CTA: "Apply for membership", or "Go to your dashboard" when signed in.
Every section hides itself when it has no data. Drafts never appear, even for managers. The home page is now dynamic (it reads the session).

**/admin/content** (tabs shown by permission)
- **Events** (events.manage): list with cover thumbnail and status; create/edit dialog with title, auto slug, status draft/published/cancelled, start/end **entered in Dhaka time** (stored as UTC), summary, description, location, online/registration links, and **cover upload** (resized to 1600 px JPEG in the browser, `event-covers` bucket). Delete also removes the cover file. A clashing slug gives a readable error.
- **Gallery** (gallery.manage): album list (drafts marked); create/edit album (title, slug, event, date, published); **multi-upload** (up to 30, resized to 2400 px, alt text pre-filled from the file name); per-photo alt/caption edit; **reorder** with ←/→ then "Save order" (first photo = cover); delete photo/album (Storage files removed too).
- **Home page text** (events.manage): heading + markdown with live preview for both blocks.
- **Moderation** (announcements.moderate / resources.moderate): links to /ec/announce and /ec/resources. PR, for example, only sees this tab.
- Shared helpers: `lib/content.ts` (schemas, slugify, Dhaka datetime conversion, storage path from URL) and `lib/upload-image.ts` (client resize + upload with the user's session, so Storage RLS checks the permission).

**Decisions**
- Up/down buttons for photo order instead of drag-and-drop (no new dependency, keyboard friendly).
- Home text editing is tied to `events.manage` rather than adding an 18th permission.

**Checks**: tsc, lint, build, DB 291/291. E2E 33/33 (event create with cover upload + Dhaka→UTC check + slug clash, home block edit, album create + 3 uploads + reorder + alt edit + delete, home sections for anon/member, drafts hidden, PR/Treasurer access, 375px for home and all three content tabs).

## Step 10: polish, docs ✅

- **Error boundaries**: `error.tsx` in every route group ((public), (member), (ec), (admin)), using `RouteError` (friendly message, digest ref, Try again, Go back). Also `app/not-found.tsx` (glass 404) and `app/global-error.tsx` (plain fallback if the root layout fails).
- **Loading states**: group `loading.tsx` for member/ec/admin, and per route for announcements, events, gallery, committee and join. The home page has none on purpose: the hero has its own loader, and a skeleton flash before it looked wrong.
- **Empty states**: every new list has one (approvals, resources, review queue, announcements, audit, committee terms, events/albums/photos in content, home sections hide themselves).
- **375 px sweep**: 23 routes × dark/light, each signed in as the right role: no horizontal overflow, all 200, no permission bounces. 404 renders. The error boundary renders when an RPC is broken and recovers after the fix. **49/49.**
- **CLAUDE.md** updated: folders (new routes, libs, components), migrations 007–013, a bullet per new area (tables, functions, permissions), `assertAccess` / `ActionResult`, and the corrected hero description (section height, `SCROLL_SPAN_VH`, `FADE_SPAN_VH`, watermark opacities, navbar hidden during the loader). It previously said "160vh section", which was stale.

**Final state**: `npx tsc --noEmit` ✅ · `npm run lint` ✅ · `npm run build` ✅ · PGlite DB suite **291/291** · e2e per step: 1–6 passed earlier; 7: 42/42, 8: 52/52, 9: 33/33, 10: 49/49.

---

# Summary

## (a) What was built, by step (details and files in each section above)
1. Members + `/join` with bKash payment (migration 007).
2. `/ec/approvals` (verify payment → approve/reject, duplicate-TrxID and short-payment flags) and `/ec/verify` (+ QR deep link `/ec/verify/<code>`).
3. Email queue over SMTP with a daily limit, priorities, retries, approver digest, cron route (008).
4. Digital ID card PNG (QR, photo, cached in private Storage, emailed on approval) at `/id-card`.
5. `/profile` with avatar upload and public-visibility toggles + email opt-out (009).
6. Committee tree with "equal to" rows and past committees by term (010).
7. Admin panel: members (search, suspend, reissue cards, CSV), positions + permission grid, committee terms, audit log, settings (011).
8. Announcements (+ email-out), bulk email to all/segments, resource library with moderation (012).
9. Home sections (about + live counts, announcements, events, committee preview, gallery strip, past events, join CTA) and `/admin/content` (events with covers, gallery uploads/reorder, home text) (013).
10. Error/loading/empty states, 375 px sweep, docs.

## (b) Key decisions (also listed per step)
- Migrations continue at **007–013** (005/006 existed). Migrations 001–006 are untouched.
- `membership_applications` (006) is superseded by `members` and left in place.
- **No `gallery_items`**: reused 005's albums/photos and `gallery` bucket.
- All email goes through the queue; only the cron drain (or the super-admin "Send queued mail now" button) talks to SMTP. Bulk mail spreads over days when it exceeds the daily limit.
- Avatars and uploads are resized in the browser to JPEG (satori can't decode WebP for the ID card).
- Members-only announcements → active members; resource library → active + alumni.
- Home text editing uses `events.manage`; no new permission keys (still 17).
- Up/down buttons instead of drag-and-drop for positions and photos (no new dependency).
- zod `z.guid()` instead of `.uuid()` (v4's uuid() rejects some valid Postgres uuids).
- Navbar left as is (brief: don't touch its look), so "Announcements" isn't in the top nav. It's reachable from the home section and the email footer.

## (c) Morning: exact steps
Nothing has been pushed or committed. Review `git status` / `git diff`, then:

1. **Environment** (`.env.local` locally, and Vercel → Settings → Environment Variables). New names (values are yours to choose):
   - `CRON_SECRET`: long random string (e.g. `openssl rand -hex 32`). Vercel Cron sends it as `Authorization: Bearer …`.
   - `DAILY_SEND_LIMIT`: your SMTP provider's daily cap (default 450 if unset).
   - `SITE_URL`: e.g. `https://<your-domain>` (used in emails and QR codes; no trailing slash).
   - optional `DIGEST_HOUR_DHAKA`: 0–23, default 9.
   - Existing SMTP vars must be set for any mail to go out (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`).
2. **Database**:
   ```
   npx supabase link --project-ref <ref>      # if this machine isn't linked yet
   npx supabase db push                       # applies 007 … 013 in order
   ```
   Then in the SQL editor, check:
   ```sql
   select id, public, file_size_limit from storage.buckets where id in ('id-cards','avatars','gallery','event-covers');
   -- expect: id-cards private; avatars, gallery, event-covers public
   select * from cron.job;            -- expect the 'dsc-refresh-alumni' job if pg_cron is enabled
   select * from public.site_settings; -- set the real fee / bKash number via /admin/settings
   ```
   If pg_cron isn't enabled, enable it (Database → Extensions) and re-run the `cron.schedule(...)` block at the end of migration 007 by hand.
3. **Mail cron**: `vercel.json` schedules `/api/cron/send-mail` every 10 minutes. **Vercel Hobby only allows once-a-day crons**, so on Hobby either upgrade to Pro, or use Supabase instead (enable `pg_cron` + `pg_net`):
   ```sql
   select cron.schedule('send-mail', '*/10 * * * *', $$
     select net.http_get(
       url := 'https://<your-domain>/api/cron/send-mail',
       headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')
     );
   $$);
   ```
   (and remove the `crons` entry from `vercel.json` so Hobby deploys don't fail). Super admins can also press **Send queued mail now** in `/admin/settings`.
4. **Smoke test** after deploy: `/admin/settings` → "Send test email to me" → "Send queued mail now"; apply on `/join` with a test account; approve it in `/ec/approvals`; check the ID card email.
5. Commit when happy (I didn't).

## (d) Unfinished / follow-ups
- **Admin editing of fixed member fields** (student ID, department, batch, graduation) for `members.edit` holders is not built. RLS only lets members update their own row, so this needs a new security-definer function (e.g. `admin_update_member(...)` checking `members.edit`, audit-logged) plus a dialog in /admin/members. Today it's SQL only.
- `/groups` is still the placeholder page (no step covered it).
- Drop `membership_applications` in a future migration once you're sure nothing needs it.
- No rate limiting on bulk email beyond the daily cap and the confirm step. Consider a per-sender daily limit if many people get `messages.*`.
- The e2e suite and the PGlite/PostgREST stand-in live in my session scratchpad, not the repo. They were verification tools only; say if you want them added under `tests/`.
- Not verified against real Supabase/GoTrue/Storage or a real SMTP server: everything ran against the local stand-in and an SMTP sink. The first `db push` and the first real email are the remaining unknowns.
