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
| Leftovers 1: admin edits member details | `20261211000014_admin_update_member.sql` |
| Leftovers 2: study groups | `20261211000015_study_groups.sql` |
| Leftovers 3: mail cron via pg_cron + pg_net + Vault | `20261211000016_mail_cron_pg_net.sql` |
| Leftovers 4: drop membership_applications | `20261211000017_drop_membership_applications.sql` |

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
- `membership_applications` (006) was superseded by `members`; dropped in 017 (leftovers step 4).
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
   - `CRON_SECRET`: long random string (e.g. `openssl rand -hex 32`). Vercel Cron and the Supabase job send it as `Authorization: Bearer …`; put the same value in the `dsc_cron_secret` Vault secret.
   - `DAILY_SEND_LIMIT`: your SMTP provider's daily cap (default 450 if unset).
   - `SITE_URL`: e.g. `https://<your-domain>` (used in emails and QR codes; no trailing slash).
   - optional `DIGEST_HOUR_DHAKA`: 0–23, default 9.
   - Existing SMTP vars must be set for any mail to go out (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`).
2. **Database**:
   ```
   npx supabase link --project-ref <ref>      # if this machine isn't linked yet
   npx supabase db push                       # applies 007 … 017 in order
   ```
   Then in the SQL editor, check:
   ```sql
   select id, public, file_size_limit from storage.buckets where id in ('id-cards','avatars','gallery','event-covers');
   -- expect: id-cards private; avatars, gallery, event-covers public
   select * from cron.job;            -- expect the 'dsc-refresh-alumni' job if pg_cron is enabled
   select * from public.site_settings; -- set the real fee / bKash number via /admin/settings
   ```
   If pg_cron isn't enabled, enable it (Database → Extensions) and re-run the `cron.schedule(...)` block at the end of migration 007 by hand.
3. **Mail cron**: Supabase now calls `/api/cron/send-mail` every 10 minutes (migration 016, job `dsc-send-mail`); `vercel.json` only keeps a **daily** backup run (03:00 UTC), which Hobby allows. See "Mail schedule without Vercel Pro" under the leftovers section for the two Vault secrets you must create. Super admins can also press **Send queued mail now** in `/admin/settings`.
4. **Smoke test** after deploy: `/admin/settings` → "Send test email to me" → "Send queued mail now"; apply on `/join` with a test account; approve it in `/ec/approvals`; check the ID card email.
5. Commit when happy (I didn't).

## (d) Unfinished / follow-ups
- ~~Admin editing of fixed member fields~~, ~~`/groups`~~, ~~drop `membership_applications`~~, ~~mail cron on Hobby~~: done in the leftovers pass below.
- No rate limiting on bulk email beyond the daily cap and the confirm step. Consider a per-sender daily limit if many people get `messages.*`.
- ~~Tests not in the repo~~: now under `tests/` (`npm run test:db`, `npm run test:e2e`; see `tests/README.md`).
- Not verified against real Supabase/GoTrue/Storage or a real SMTP server: everything ran against the local stand-in and an SMTP sink. The first `db push` and the first real email are the remaining unknowns.

# Leftovers pass (2026-12-11)
Same rules as the overnight build: nothing committed or pushed, no `db push`/`link`, migrations 001–013 untouched. After each step: tsc ✅, lint ✅, build ✅, PGlite DB suite (final 348/348). E2E (`shot/step11.mjs`, 40/40): edit details, groups as creator/member/alumni/non-member/moderator, 375 px both themes. Step 10's 49-check route sweep re-run after 017: 49/49.

## L1: admins edit fixed member fields ✅
- `admin_update_member(p_member_id, p_student_id, p_department, p_batch, p_graduation_date)` (014): security definer, needs `members.edit`, refuses your own record, validates like the table, rejects a student ID another member has, snaps the date to the 1st of the month.
- Writes `audit_log` action `members.edit_details` with a from/to diff of only the changed fields; a no-op save logs nothing. (The row trigger also logs the full `members.update`.)
- **Decision**: for active/alumni members a new graduation month re-decides active vs alumni (same rule as the nightly job), and the diff records the status change. Pending/rejected/suspended keep their status.
- UI: "Edit details…" in each row's menu on `/admin/members` (any status) → dialog (student ID, batch, department with suggestions, month picker). `editMemberDetails` in `members/actions.ts` validates with `memberDetailsSchema` (picked from the application schema) and re-renders the ID card when the member has one.

## L2: study groups ✅
- Tables `study_groups` (course code, title, description, optional Discord invite, status open|hidden, created_by) and `study_group_members` (015). Every policy uses `has_permission()` / `is_active_member()` / `is_member_or_alumni()`; both tables audited (joining/leaving yourself isn't logged, removals by others are).
- Who can do what:
  - **Start**: active members, or anyone with `groups.create`. The creator is auto-added as the first member. **Decision**: at most 5 open groups per creator (moderators exempt), to limit spam.
  - **See**: open groups → active members + alumni; hidden → the creator and moderators.
  - **Join**: active members, open groups only. **Leave**: yourself, any time.
  - **Edit/delete**: the creator or `groups.manage`. **Hide/unhide**: `groups.manage` only. **Remove members**: the creator or `groups.manage`.
- **Decision**: the Discord invite is not column-readable; `study_group_invite(id)` returns it only to the group's members, its creator and moderators. Course codes are upper-cased and space-normalised; invites must be `https://discord.gg/…` or `https://discord.com/invite/…`.
- `study_group_roster(id)` (definer) returns name and avatar, plus department/batch only where the person's `show_department` / `show_batch` allow. `study_group_cards` view (security invoker) adds member count, "joined" and creator name; `author_name()` now also resolves group creators.
- Pages: `/groups` (search by code/title, "My groups", start form, join from the card) and `/groups/[id]` (details, Join/Leave/Open Discord, members list with Creator badge and Remove, Edit/Hide/Delete for creator/moderators). Hidden or unknown groups show the not-found page.
- **Decision**: added "Study groups" and "Resources" to the account (avatar) menu; nothing linked to them before. The top navbar is unchanged.
- If the creator leaves, they still own the group (can edit/delete) but aren't listed as a member.

## L3: mail schedule without Vercel Pro ✅
- Migration 016 adds `public.call_send_mail()` (security definer, no client execute). Each run it reads two **Vault** secrets, then POSTs `<site>/api/cron/send-mail` with `Authorization: Bearer <secret>` via `pg_net`. It schedules it with `pg_cron` as job **`dsc-send-mail`**, `*/10 * * * *`. Nothing secret is in the migration or the job text.
- If either secret is missing, the secret is under 16 characters, or the URL isn't a bare origin, the job does nothing (NOTICE in the cron log).
- Overlapping runs are safe: `claim_email_batch` uses `for update skip locked`.
- `vercel.json` cron changed from every 10 minutes to **daily at 03:00 UTC** as a backup. Hobby rejects sub-daily crons, so the old entry would fail deploys.

**Setting it up (once, SQL editor of the Supabase project):**
1. Database → Extensions: make sure `pg_cron`, `pg_net` and `supabase_vault` are enabled. (016 enables `pg_cron`/`pg_net` itself if they're available; Vault is on by default.) If they weren't available during `db push`, enable them and re-run the `do $do$ … $do$` block at the end of 016.
2. Store the secrets. Use the same value as `CRON_SECRET` in Vercel, and the deployed origin with no path or trailing slash:
   ```sql
   select vault.create_secret('<CRON_SECRET value>', 'dsc_cron_secret', 'Bearer token for /api/cron/send-mail');
   select vault.create_secret('https://<your-domain>', 'dsc_site_url', 'Site origin for pg_cron mail calls');
   ```
   (Or use Project Settings → Vault → Add new secret with those exact names.)
3. To change one later:
   ```sql
   select vault.update_secret((select id from vault.secrets where name = 'dsc_cron_secret'), '<new value>');
   ```
   The next run picks it up. Rotate it in Vercel too, at the same time.
4. Check it:
   ```sql
   select jobname, schedule, active from cron.job;                          -- dsc-send-mail, dsc-refresh-alumni
   select public.call_send_mail();                                          -- returns a request id
   select status_code, content, created from net._http_response order by created desc limit 5;  -- expect 200 + {"claimed":…}
   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
   ```
   A 401 means the Vault secret doesn't match Vercel's `CRON_SECRET`.
- Note: `pg_net` keeps request headers (including the bearer token) in its own queue table until the request is sent. That table is only readable by privileged database roles.

## L4: drop membership_applications ✅
- Before dropping, I searched the repo (code, migrations, seed, scripts): nothing reads the table. Only migration 006 and the docs mention it, and no view or function depends on it.
- Migration 017 first stores any remaining rows as one `audit_log` entry (`membership_applications.archived`, rows + count). It then drops the table and 006's two trigger functions, **without CASCADE**, so it fails loudly if something unexpected depends on them. Re-running it is a no-op.
- `profiles.member_since` values set by old approvals are kept.

## Leftovers: files
- New: `supabase/migrations/20261211000014_admin_update_member.sql`, `…15_study_groups.sql`, `…16_mail_cron_pg_net.sql`, `…17_drop_membership_applications.sql`; `src/lib/groups.ts`; `src/app/(member)/groups/actions.ts`; `src/app/(member)/groups/[id]/page.tsx`; `src/components/member/group-form.tsx`.
- Changed: `src/app/(member)/groups/page.tsx` (placeholder → list), `src/app/(admin)/admin/members/actions.ts` (`editMemberDetails`), `src/components/admin/member-table.tsx` (dialog), `src/lib/membership.ts` (`memberDetailsSchema`), `src/components/user-menu.tsx` (two links), `src/app/api/cron/send-mail/route.ts` (comment), `vercel.json` (daily), `CLAUDE.md`, this file.


# Pass 3: super admins, navigation, session timeouts (2026-12-11)
Same rules: nothing committed or pushed, no `db push`/`link`, earlier migrations untouched, hero/watermark/navbar styling unchanged (the navbar only gets a different 4th link). New migration: `20261211000018_super_admins_session.sql`. Final checks: tsc ✅, lint ✅, build ✅, PGlite DB suite 375/375, browser e2e `shot/step12.mjs` 146/146 (every role below, guards, old-URL redirects, drawer, settings → join page, super-admin grant/revoke, idle warning across two tabs, admin 15 min, server idle check, 7-day limit, 375 px in both themes). The older e2e scripts (step7–11) still use the old `/ec/*`, `/groups` etc. URLs; those now redirect, but the scripts weren't re-run.

## S1: super admin management ✅
- `set_super_admin(target_profile_id, value)` (security definer). Rules:
  - Only `is_super_admin` callers can use it.
  - Granting needs an **active member**. **Decision**: this matches the page's search; for anyone else, use SQL.
  - Refuses to remove the last super admin, including revoking yourself when you're the last one. It locks all super-admin rows first, so two concurrent revokes can't both pass.
  - Refuses no-op grants and revokes.
  - Writes `audit_log` `super_admin.grant` / `super_admin.revoke` with actor (who), `target_id`, `{target, granted, target_name}`. The 002 profiles trigger also logs the row change.
- `super_admin_list()` and `super_admin_candidates(q)` (super admins only). Candidates are active members found by name or email: at least 2 characters, LIKE wildcards escaped, committee members first, current super admins excluded, at most 20.
- `/admin/super-admins` (super admin only; route rule + `requireRoute`):
  - Lists current super admins with Revoke. Revoke is disabled with an explanation when only one is left.
  - Search with "Make super admin".
  - Both grant and revoke open a confirmation dialog that explains what changes.
- **Confirmed already true**: `has_permission()` returns true for every key when `profiles.is_super_admin` (002) and `my_access()` lists all 17. No fix needed; the DB suite now asserts it for every key. Note: things that depend on membership (not permissions) still need a membership. A super admin who isn't a member has no ID card, can't join study groups, and doesn't see members-only announcements.
- **Confirmed already true**: `/admin/settings` (super admins) saves fee, bKash number and account name to `site_settings`. `/join` reads them on every request and the save revalidates `/join`. The e2e changes them and checks the join page.

## S2: navigation and layout ✅
- **Same public site for everyone.** Navbar = Committee · Events · Gallery + one 4th link: **Join** for visitors and people without a Dashboard, **Dashboard** for:
  - members: pending, active or alumni
  - anyone holding a role: super admin, an active committee term, or any permission (`hasDashboard()`, from the extended `my_access()`)
- The avatar menu shows **Dashboard** (or **Join the club**), **Admin** when the person has any admin page, and **Sign out**. The old Profile / EC panel / Groups / Resources items moved into the side nav.
- **Join buttons** go through `joinCta()`: home hero section button and home join section. **Dashboard** for members and role holders, **View application** for pending applicants. **Decision: there is no site footer**, so there was nothing to change there.
- **Decision**: rejected and suspended members aren't in the list ("pending, active or alumni"), so they keep seeing **Join**; `/join` shows their status (rejection reason / suspended).
- **Decision**: the public `/announcements` page and the home section now show **public posts only**, so everyone sees the same public site. Members-only posts are at `/dashboard/announcements`.
- **Restructure** (the side nav may only appear on `/dashboard/*` and `/admin/*`):
  - Member pages moved under `/dashboard`: Overview, `/dashboard/id-card`, `/announcements` (new), `/resources`, `/groups`, `/profile`.
  - EC tools moved under `/dashboard` too: `/dashboard/approvals`, `/announce`, `/email`, `/moderation` (was `/ec/resources`), `/verify`.
  - Permanent redirects in `next.config.ts` cover the old URLs: `/profile`, `/id-card`, `/resources`, `/groups/*`, `/ec`, `/ec/*`. That keeps **QR codes on printed ID cards** (`/ec/verify/<code>`) and old email links working.
  - New cards and emails use the new URLs. Cards redraw automatically on next view, because the QR URL is part of the card fingerprint.
- **Side nav** (`DashboardShell` + `SideNav`): sticky glass panel on md+, a slide-out drawer ("Dashboard menu" button) on phones. Groups and items show only what `sideNavFor(access)` allows:
  - **Member**:
    - Overview: everyone with a Dashboard.
    - ID card: active and alumni members only.
    - Announcements, Resources, Groups, Profile: members and role holders.
  - **Committee tools**: one item per permission.
  - **Admin**: one item per admin permission; Settings and Super admins for super admins only.
  - Pending applicants see Overview only, which shows their application status.
- **Server-side guards**: middleware + section layout + each page (`requireRoute`, `requireDashboard`) all read `DASHBOARD_ROUTES` / `ADMIN_ROUTES`. No access → `/dashboard?denied=1` ("You don't have permission" notice). **Decision**: someone without a Dashboard at all goes to `/join` (sending them to `/dashboard` would bounce anyway). Signed out → `/join?next=…` (sign-in) as before.

## S3: session timeouts ✅
- **Idle**:
  - Sign-out after `site_settings.idle_timeout_minutes` without mouse, keyboard, scroll, wheel, touch or pointer activity. The default is 30; edit it in `/admin/settings` → Sessions (5–240).
  - On `/admin` pages the limit is 15 minutes, or the setting if that's lower.
  - "Still there? You'll be signed out in N seconds" appears 60 seconds before, with **Stay signed in** (and Sign out now). While it shows, only the button (or activity in another tab) keeps the session.
  - Tabs share one clock: activity writes a `dsc_last_active` cookie (at most every 10 s) and is broadcast on a BroadcastChannel. Staying signed in or using any tab dismisses the warning everywhere, and signing out in one tab sends every tab home.
  - Middleware also checks the cookie (+30 s grace). A laptop that slept, or a tab reopened hours later, is signed out on the first request, before any page renders.
  - A fresh sign-in resets the cookie in `/auth/callback`.
- **Absolute**:
  - Sign in again after **7 days**, active or not.
  - Middleware reads the authentication time from the access token's `amr` claim, which token refreshes don't change; it falls back to `user.last_sign_in_at`.
- After a timeout, the app redirects to `/?signed_out=idle` or `/?signed_out=expired`. A small toast ("Signed out for inactivity." / "Your session expired after 7 days…") shows once and the parameter is removed.
- The cookie is not httpOnly, because the browser has to write it. Someone could keep their own session alive by editing it, which is fine: the idle timeout protects walk-away sessions, not against the account owner. The 7-day limit comes from the signed token and can't be edited.

**Supabase Auth dashboard settings to match** (Authentication → Sessions, and → JWT/Tokens). Not changed by me:
1. **Time-box user sessions** = `168` hours (7 days). This makes Supabase itself refuse refresh after 7 days, matching the app.
2. **Inactivity timeout**: leave **off (0)**, or set it **at least 4 hours** (longer than the largest allowed idle setting, 240 min). Supabase measures inactivity by token refreshes, not mouse activity, so a shorter value would sign people out before the app's warning.
3. **Single session per user**: leave off (people use phone + laptop).
4. **Access token (JWT) expiry**: the default `3600` s is fine. Lower values (e.g. 900) make a revoked session stop working sooner, at the cost of more refreshes.
5. Keep **Detect and revoke potentially compromised refresh tokens** on (the default), reuse interval 10 s.
- Time-box and inactivity timeout are **Pro-plan** features. On the Free plan these options aren't available, and the app's own checks above are what enforce idle and 7-day limits.

## How to test each role (manually, after `db push` + deploy)
Use separate browsers or private windows per account. Set up roles in `/admin/committee` (terms) and `/admin/super-admins`.
- **Visitor (signed out)**:
  - Navbar: Committee, Events, Gallery, **Join**. Home hero button "Join the club"; join section "Apply for membership".
  - No side nav anywhere.
  - `/dashboard` and `/admin` → `/join?next=…`.
- **Signed in, never applied** (also rejected/suspended):
  - Same navbar with **Join**; avatar menu "Join the club", no Dashboard.
  - `/dashboard` → `/join`. `/join` shows the form, the rejection reason, or "suspended".
- **Pending applicant**:
  - Navbar **Dashboard**; home buttons say **View application**.
  - `/dashboard` shows the side nav with only **Overview** and the application timeline.
  - `/dashboard/resources`, `/dashboard/id-card`, `/admin/members` → `/dashboard?denied=1`.
- **Active member** (alumni same):
  - Navbar Dashboard; home buttons say Dashboard.
  - Side nav = Member group (Overview, ID card, Announcements, Resources, Groups, Profile) only.
  - `/dashboard/announcements` shows members-only posts; public `/announcements` doesn't.
  - `/dashboard/approvals` and `/admin` → denied.
  - Phone: "Dashboard menu" opens the drawer.
- **EC member** (e.g. Treasurer, PR, General Secretary):
  - Member group plus **Committee tools** matching their position's permissions. Treasurer: Post announcement, Verify an ID. PR: Post announcement, Bulk email. GS: all five.
  - **Admin** items for admin permissions they hold. Treasurer: Members. GS: Members, Committee, Content, Audit log.
  - `/admin/settings` and `/admin/super-admins` → denied.
  - Scan an old printed QR: `/ec/verify/<code>` lands on `/dashboard/verify/<code>`.
- **Admin** (positions.manage / committee.manage / audit.view holders): the Admin group shows exactly those pages. Each one opens; any other admin URL → denied.
- **Super admin**:
  - All groups, including Admin → Settings and Super admins.
  - In Settings change fee/bKash and check `/join` (in another browser) shows them. Set "Sign out after" and check it's saved.
  - In Super admins, search an active member → Make super admin → confirm; the list grows and the audit log has `super_admin.grant`. Revoke → confirm.
  - With one super admin left, Revoke is disabled and the database refuses anyway.
- **Timeouts** (any signed-in role):
  - Set idle to 5 minutes in Settings, leave a page alone: a warning at 4:00, "Stay signed in" keeps you.
  - Let it run out: you land on the home page with "Signed out for inactivity."
  - On an `/admin` page the limit is 15 minutes even if the setting is higher.
  - Open two tabs: activity in one keeps both alive; timing out signs both out.
  - The 7-day limit needs a 7-day-old sign-in (or Supabase's time-box setting) to observe.

## Pass 3: files
- New:
  - `supabase/migrations/20261211000018_super_admins_session.sql`
  - `src/app/(dashboard)/layout.tsx`
  - `src/app/(dashboard)/dashboard/announcements/page.tsx`
  - `src/app/(admin)/admin/super-admins/{page,actions}.ts(x)`
  - `src/components/{dashboard-shell,side-nav,idle-guard,signed-out-notice}.tsx`
  - `src/components/admin/super-admin-manager.tsx`
  - `src/lib/session-policy.ts`
- Moved (file moves, not git):
  - `src/app/(member)/*` → `src/app/(dashboard)/dashboard/*`
  - `src/app/(ec)/ec/{approvals,announce,email,verify}` → `src/app/(dashboard)/dashboard/…`
  - `src/app/(ec)/ec/resources` → `src/app/(dashboard)/dashboard/moderation`
  - `(member)/error.tsx` and `(member)/loading.tsx` → `(dashboard)/`
- Deleted:
  - `(ec)/layout.tsx`, `(ec)/error.tsx`, `(ec)/loading.tsx`, `(ec)/ec/page.tsx`
  - `(member)/layout.tsx`
  - `src/components/section-nav.tsx`
- Changed:
  - `src/lib/permissions.ts` (standing, `DASHBOARD_ROUTES`, `SIDE_NAV`, `joinCta`)
  - `src/lib/auth.ts`, `src/lib/supabase/middleware.ts`
  - `src/app/layout.tsx`, `src/app/auth/actions.ts`, `src/app/auth/callback/route.ts`
  - `src/components/navbar.tsx`, `src/components/user-menu.tsx`
  - `src/app/(public)/page.tsx`, `src/components/home/sections.tsx`
  - `src/app/(public)/announcements/page.tsx`, `src/lib/announcements.ts`, `src/lib/home.ts`
  - `src/app/(admin)/layout.tsx`, `src/app/(admin)/admin/settings/{actions,page}.ts(x)`, `src/components/admin/settings-form.tsx`
  - `src/lib/membership-server.ts`
  - moved pages (guards, links, imports)
  - path updates in `src/lib/{email-templates,id-card-server,profile}.ts`, `src/components/ec/*`, `src/components/member/*`, `src/components/profile/*`, `src/app/(public)/join/page.tsx`, `src/app/(admin)/admin/content/page.tsx`
  - `next.config.ts` (redirects), `CLAUDE.md`, this file

## Tests moved into the repo (`tests/`)
- `npm run test:db`: PGlite migration/RLS suite (375 checks).
- `npm run test:e2e`: 12 browser specs (447 checks) against a production build with fake env in `.next-e2e/`, a PGlite Supabase stand-in and an SMTP sink. See `tests/README.md`.
- The old step7–11 scripts were updated to the `/dashboard/*` URLs and the new rules: no Dashboard for non-members, public announcements only on public pages.
- Running against a production build instead of `next dev` removed flaky clicks.
- **Real bugs found and fixed:**
  - After the idle sign-out and the avatar-menu "Sign out", production builds still showed the signed-in navbar. The redirect from the server action rendered with the old cookie. Now the actions only end the session and the browser does a full page load.
  - Another tab was told "signed out" before the sign-out had finished. The broadcast is now sent afterwards.
  - `/admin/members` scrolled sideways on phones: an `sr-only` table header label escaped its scroll box. The scroll wrappers are now `relative` (members table, status tabs, positions table).

## `npm run dev` exiting / broken pages on Windows (2026-12-11)
- **Cause:**
  - `next dev --turbopack`, webpack `next dev`, `npm run build` and the e2e runner's first version all wrote to `.next`.
  - A build while dev runs, or two dev servers at once, left it mixed: 500s with "Could not find the module … in the React Client Manifest", plus ENOENT on manifests.
  - `next dev` quits to the prompt without a message whenever its server child exits for any reason other than a config restart.
  - I couldn't reproduce the silent exit itself on a clean folder. Turbopack and webpack, before and after a build, and with test-build churn all stayed up, and no crash was logged by Windows.
- **Fix** (`next.config.ts`):
  - `next dev --turbopack` → `.next-dev`, webpack dev → `.next-dev-webpack`, `next build`/`start` → `.next` (unchanged for Vercel).
  - The e2e runner → `.next-e2e` (or `.next-e2e-dev` with `--dev`), and only through `E2E_DIST_DIR`. Any other value is rejected, so it can never point at a dev folder.
  - `tsconfig.json` includes the new types folders, so dev doesn't rewrite it.
- **Verified:**
  - `npm run dev` served `/` while `npm run build` and the e2e runner ran alongside it.
  - The webpack dev server went from 500 to 200 on `/` after moving to its own folder.
- `.next` was rebuilt cleanly by the final `npm run build`.

## ID card image broken + no email after approval (2026-12-11)
- **Cause of both: the secret key had no table access.**
  - The live project doesn't auto-grant new `public` tables and functions to `service_role`. Migrations granted `anon`/`authenticated` explicitly but never `service_role`.
  - Every `createAdminClient()` call failed with `42501 permission denied for table members` (also `email_queue`, `site_settings`, `current_position_of` …).
  - Card: `ensureCard` threw, so `/dashboard/id-card/card.png` returned 503.
  - Email: the welcome email insert into `email_queue` failed, so nothing was ever queued.
  - The bucket, satori font (built into next/og) and logo (embedded data URL) were fine.
  - Fix: migration `20261211000019_service_role_grants.sql`, which grants `service_role` access to existing and future tables, sequences and functions. `anon`/`authenticated` are unchanged and `audit_log` stays append-only.
  - The test stubs now mirror the live project (no automatic grants to any role). The DB suite fails without 019, with the same error.
- **Also: `SMTP_PASS` is empty in `.env.local`.** nodemailer: `EAUTH: Missing credentials for "PLAIN"`.
- **Settings → Email delivery** now shows:
  - missing SMTP settings (by name)
  - queue access errors
  - the last SMTP error from the queue (exact code + server reply + a hint for Gmail/Workspace codes)
- **Settings → Email** buttons:
  - "Check SMTP login" (connects and authenticates, sends nothing)
  - "Send test email to me" (now sent directly, showing the SMTP reply or error on the page)
  - Queue failures now store the full SMTP error.
- **Dev only:** approve and reject send queued mail at once (`sendQueuedNowInDev`). Production still waits for the 10-minute cron.

## Gmail OAuth2 sending + "Resend welcome email" (2026-12-11)
- **How the mailer logs in:**
  - It uses **Gmail OAuth2** (XOAUTH2 over smtp.gmail.com:465, SSL) when `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN` are all set. nodemailer gets and refreshes access tokens itself.
  - Otherwise it falls back to `SMTP_PASS`.
  - `SMTP_HOST`/`SMTP_PORT` default to smtp.gmail.com/465.
- **Settings → Email delivery** shows which method is in use. "Check SMTP login" gets a fresh access token and logs in, sending nothing.
- **OAuth errors come with hints:**
  - `invalid_grant`: token expired or revoked, so run the script again.
  - `unauthorized_client`: wrong client.
  - `invalid_client`.
  - Workspace admin blocks: `admin_policy_enforced` / `access_denied` / `org_internal`.
  - Gmail `535 5.7.8` with OAuth: wrong `SMTP_USER` or scope.
- **Resend welcome email**: Admin → Members → ⋯ on an active member.
  - Queues the welcome email with the current ID card attached. The card is redrawn only if its data changed; the QR code never changes.
  - Needs `members.edit` (super admins have every permission).
  - Allowed once per 10 minutes per member; the welcome sent at approval counts.
  - Audited as `members.resend_welcome`.
  - In dev it's sent straight away, like approve.
  - Use it for members approved while email was broken, such as DSC-2026-0001.

### Set up Gmail OAuth2 (one time, by hand)
1. **Create a Google Cloud project.** Go to https://console.cloud.google.com/ **signed in as dsclub@diu.edu.bd** and create a project (e.g. "DSC mail") under the diu.edu.bd organisation.
2. **Enable the Gmail API.** APIs & Services → Library → "Gmail API" → **Enable**.
3. **Set up the consent screen.** APIs & Services → OAuth consent screen (Google Auth Platform → Branding/Audience):
   - User type **Internal**: only diu.edu.bd accounts, no Google review, and refresh tokens don't expire after 7 days.
   - App name "DSC DIU mail", support email dsclub@diu.edu.bd.
   - Under Data access, add the scope `https://mail.google.com/`.
4. **Create the client.** Credentials → **Create credentials → OAuth client ID** → Application type **Desktop app** → name "DSC mail sender" → Create. Copy the **Client ID** and **Client secret**.
5. **If the Workspace restricts third-party apps**, a diu.edu.bd admin must allow the client: admin.google.com → Security → Access and data control → API controls → **Manage third-party app access** → Configure new app → paste the Client ID → **Trusted**. Ask the university IT office if you aren't an admin.
6. **Get the refresh token.** In the project folder run `npm run gmail:token`:
   - Paste the client ID and secret when asked (or set `GMAIL_CLIENT_ID`/`GMAIL_CLIENT_SECRET` in `.env.local` first).
   - A browser opens. Sign in as **dsclub@diu.edu.bd** and allow access.
   - The terminal prints `GMAIL_REFRESH_TOKEN=…` and confirms the account. Nothing is saved to disk.
7. **Fill in `.env.local`:**
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=dsclub@diu.edu.bd
   MAIL_FROM="Data Science Club DIU <dsclub@diu.edu.bd>"
   GMAIL_CLIENT_ID=…
   GMAIL_CLIENT_SECRET=…
   GMAIL_REFRESH_TOKEN=…
   ```
   Leave `SMTP_PASS` empty, then restart `npm run dev`.
8. **Check it works.** /admin/settings → **Check SMTP login** should say "logged in as dsclub@diu.edu.bd (Gmail OAuth2)". Then **Send test email to me**.
9. **Production.** Add the same values in Vercel → Project → Settings → Environment Variables (Production, and Preview if wanted) and redeploy.
10. **If it later says `invalid_grant`**, the token was revoked (password change, removed at myaccount.google.com/permissions, admin action). Run step 6 again and update `GMAIL_REFRESH_TOKEN` in both places.

## Privacy/terms pages, CI, and environment variables (2026-12-11)

- `/privacy` and `/terms` (public, `src/app/(public)/privacy|terms`, shared frame `src/components/legal-page.tsx`). Contact for data requests: dsclub@diu.edu.bd. A site-wide footer (`src/components/site-footer.tsx`, in the root layout) links both.
- CI: `.github/workflows/ci.yml` runs on push and pull_request to `main`: Node 20, `npm ci`, `tsc --noEmit`, lint, build (dummy public Supabase values), `npm run test:db`. No secrets.
  - Several dependencies (`@supabase/supabase-js` and its parts, `puppeteer-core`) declare Node >= 22. npm only warns about that, but Node 20 has been end-of-life since April 2026. If CI misbehaves on 20, change `node-version: 20` to `22` and set Vercel's Node.js version to 22.x as well.
- Build without `.env.local`: checked on a clean copy of the repo (only files git would commit, fresh `npm ci`, no `.env.local`, only the two `NEXT_PUBLIC_*` values set). tsc, lint, build and test:db all pass. Every page is rendered per request, so the build never connects to Supabase or SMTP; server-only values are read at request time.

### Every environment variable

Set these in Vercel → Project → Settings → Environment Variables (Production, and Preview if you use previews). `NEXT_PUBLIC_*` values are baked in at build time, so **redeploy after changing them**; the rest take effect on the next deploy too (Vercel injects env per deployment).

| Variable | Needed | What it's for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **Required** (build + runtime) | Supabase project URL. Also decides which image host `next/image` optimises. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Required** (build + runtime) | Supabase publishable (anon) key, used by the browser and server with RLS. |
| `SUPABASE_SECRET_KEY` | **Required** (runtime) | Secret key (bypasses RLS): email queue, ID cards, audit-as, admin reads. Server only; never `NEXT_PUBLIC_`. |
| `SITE_URL` | **Required in production** | Public origin, e.g. `https://dsc.example.edu.bd`, for app redirects and ID card QR codes. Without it, `VERCEL_URL` (the per-deployment `*.vercel.app` address, set by Vercel automatically) is used, so printed QR codes would point at one deployment. Falls back to `http://localhost:3000` locally. |
| `EMAIL_SITE_URL` | Optional | Origin for every link in emails (buttons, footer, profile/dashboard/announcement links). Default `https://dsclub-diu.vercel.app`, so emails sent from localhost still link to the live site. `SITE_URL` stays for app redirects and ID card QR codes. |
| `CRON_SECRET` | **Required** for mail sending | 16+ random characters. `/api/cron/send-mail` refuses to run without it. Vercel Cron sends it automatically; the Supabase pg_cron job reads the same value from Vault (`dsc_cron_secret`). |
| `SMTP_USER` | **Required** for mail | Mailbox that sends: `dsclub@diu.edu.bd`. |
| `MAIL_FROM` | **Required** for mail | `Data Science Club DIU <dsclub@diu.edu.bd>` |
| `GMAIL_CLIENT_ID` | Mail login (preferred) | Google OAuth client (Desktop app). All three `GMAIL_*` must be set to use OAuth2. |
| `GMAIL_CLIENT_SECRET` | Mail login (preferred) | Its secret. |
| `GMAIL_REFRESH_TOKEN` | Mail login (preferred) | From `npm run gmail:token`. |
| `SMTP_PASS` | Mail login (fallback) | App password; used only when the three `GMAIL_*` values are empty. Leave empty with OAuth2. |
| `SMTP_HOST` | Optional | Default `smtp.gmail.com`. |
| `SMTP_PORT` | Optional | Default `465` (SSL). |
| `DAILY_SEND_LIMIT` | Optional | Emails per Dhaka day. Default `450` (under Gmail's limit). |
| `DIGEST_HOUR_DHAKA` | Optional | Hour (0–23) after which the daily approver digest is queued. Default `9`. |
| `PUBLIC_CACHE_SECONDS` | Optional | How long public page data (home, committee, events, gallery, public announcements) is cached. Default `60`; `0` turns caching off. Admin edits clear it immediately either way. |

Set automatically, don't add them yourself: `VERCEL_URL` (Vercel), `NODE_ENV` (Next.js). Test-only, never set in Vercel: `E2E_DIST_DIR`, `E2E_MODE`, `GMAIL_TOKEN_URL` (the e2e runner sets them; `GMAIL_TOKEN_URL` is ignored unless it's a loopback address).

Not environment variables but also needed in production (Supabase → Vault, see the mail cron section): `dsc_cron_secret` (same value as `CRON_SECRET`) and `dsc_site_url` (same as `SITE_URL`).

## Sign-in return, navbar active state, performance, Join Us + buttons (2026-12-11)

### Measured: `next build`, First Load JS per route
Measured before any change and after all of them (same machine, Next 15.5 Turbopack). Middleware unchanged at 98.4 kB.

| Route | Before | After | Change |
|---|---:|---:|---:|
| `/admin/content` | 393 kB | 208 kB | -185 kB |
| `/dashboard/profile` | 388 kB | 318 kB | -70 kB |
| `/join` | 381 kB | 311 kB | -70 kB |
| `/admin/committee` | 375 kB | 208 kB | -167 kB |
| `/admin/members` | 374 kB | 206 kB | -168 kB |
| `/dashboard/approvals` | 370 kB | 203 kB | -167 kB |
| `/dashboard/groups` | 368 kB | 297 kB | -71 kB |
| `/dashboard/groups/[id]` | 368 kB | 297 kB | -71 kB |
| `/dashboard/resources` | 367 kB | 297 kB | -70 kB |
| `/dashboard/announce` | 295 kB | 206 kB | -89 kB |
| `/dashboard/email` | 290 kB | 202 kB | -88 kB |
| `/admin/positions` | 276 kB | 205 kB | -71 kB |
| `/admin/super-admins` | 272 kB | 201 kB | -71 kB |
| `/admin/settings` | 271 kB | 201 kB | -70 kB |
| `/` | 269 kB | 200 kB | -69 kB |
| `/admin` | 269 kB | 199 kB | -70 kB |
| `/admin/audit` | 269 kB | 199 kB | -70 kB |
| `/dashboard` | 269 kB | 199 kB | -70 kB |
| `/dashboard/announcements` | 269 kB | 199 kB | -70 kB |
| `/dashboard/id-card` | 269 kB | 199 kB | -70 kB |
| `/dashboard/moderation` | 269 kB | 199 kB | -70 kB |
| `/dashboard/verify` | 269 kB | 199 kB | -70 kB |
| `/dashboard/verify/[code]` | 269 kB | 199 kB | -70 kB |
| `/committee` | 268 kB | 198 kB | -70 kB |
| `/gallery/[slug]` | 268 kB | 197 kB | -71 kB |
| `/announcements` | 265 kB | 195 kB | -70 kB |
| `/events` | 265 kB | 195 kB | -70 kB |
| `/events/[slug]` | 265 kB | 195 kB | -70 kB |
| `/gallery` | 265 kB | 195 kB | -70 kB |
| `/privacy` | 264 kB | 195 kB | -69 kB |
| `/terms` | 264 kB | 195 kB | -69 kB |
| `/_not-found` | 263 kB | 194 kB | -69 kB |
| `/auth/error` | 263 kB | 194 kB | -69 kB |
| **Shared by all** | 282 kB | 215 kB | -67 kB |

Where it came from:
- **Supabase JS in every page (−70 kB everywhere).** The only shared user was the sign-in button. It now posts to a server action (`signInWithGoogle`) that gets the Google URL server-side. The two uploaders import the browser client on first upload.
- **zod in admin/EC pages (−100 kB more on /admin/content, /admin/committee, /admin/members, /dashboard/approvals).** Client components imported constants (departments, statuses, slugify, Dhaka date helpers) from modules that also define zod schemas. These now live in zod-free `membership-data.ts`, `content-data.ts` and `profile-data.ts`.
- **marked (markdown) is no longer in /dashboard/announce and /dashboard/email** (−18 kB). The preview loads it after the editor appears.
- **Still heaviest:** /dashboard/profile (318), /join (311), /dashboard/groups + resources (297). Their forms validate with zod in the browser on purpose, so the same rules run on both sides. Dropping that would mean hand-written client checks.
- **three.js** (~290 kB raw) is only referenced by the home page's lazy chunk manifest (checked in `.next`), loaded after first paint via `next/dynamic` with `ssr: false`.

### Other changes
- **Hero:** stops its render loop once the "IN DATA we trust" handoff finishes and the page is still, and when the tab is hidden. It resumes on scroll or when the tab is shown again. Devices with ≤4 cores or ≤4 GB memory get the mobile settings (lower pixel ratio and fewer particles). Reduced motion was already handled. The look is unchanged.
- **Watermark:** the light and dark PNGs (~330 kB each) were both preloaded on every page. Now only the visible theme's file downloads.
- **Public data cache:** home sections, committee, events, gallery and public announcements are read with an anonymous client and cached for 60 s (`src/lib/public-cache.ts`). Every admin/EC action that changes them calls `revalidatePublic()`, so edits show immediately. Pages remain dynamic because the navbar reads the session cookie, so the caching happens at the data level and each request no longer hits Supabase for these reads.
- **Loading skeletons:** /dashboard/* and /admin/* now show a skeleton on every page switch. Before, the group-level boundary only showed on the first load. The ID card page streams the card behind a card-shaped skeleton, and its signed URL is cached (~50 min, keyed by the card fingerprint).
- **Event cover** goes through `next/image` optimisation with `sizes`, and is prioritised on the event page.
- **Smaller client code:** `PageSkeleton` and the shadcn table are now server components.
- **Indexes (migration `20261211000021_perf_indexes.sql`, not pushed):** every foreign key now has an index (11 were missing), plus term label, audit action and the public announcement feed. Apply it with `npx supabase db push` when you deploy. `test:db` checks that no foreign key is left unindexed.

### Remaining cost not addressed
Each signed-in request still calls `auth.getUser()` twice: once in the middleware, then again for the page (`getSession`, cached per request). Removing one call means trusting the JWT in one place (`getClaims()`), which is a security decision, so I didn't change it.


## Mobile menu + speed pass (2026-12-12)

### How it was measured
Both runs used the same setup: the e2e production build (`next build --turbopack`, `next start`) against the local Supabase stand-in, on this Windows machine.
- **Lighthouse 13.8:** run via `npx`, mobile form factor, default simulated throttling (Slow 4G, 4× CPU). Median of 2 runs per route.
- **Signed-in routes:** `/dashboard` and `/dashboard/id-card` are loaded as Rakib (GS) with a session cookie.
- **Click test:** puppeteer, 4× CPU slowdown with 40 ms latency. It measures time from a real click to the first visible feedback (progress bar, skeleton or URL change), and to the new page's content being in `<main>`. INP is the longest Event Timing entry for that click.
- **What the numbers mean:** TTFB here is local, so it shows server work, not network distance. In production, add the round trip to Vercel, and for dynamic pages the Supabase calls (Singapore).
- **INP:** Lighthouse doesn't measure INP when it only loads a page, so it comes from the click test.

### Lighthouse (mobile), before → after

| Route | Score | TTFB ms | FCP ms | LCP ms | TBT ms | JS KB (transfer) |
|---|---|---|---|---|---|---|
| / | 70 → 70 | 19 → 3 | 796 → 1055 | 7356 → 7430 | 261 → 270 | 329 → 328 |
| /committee | 87 → 94 | 7 → 3 | 1206 → 1057 | 3185 → 2963 | 3 → 2 | 201 → 208 |
| /events | 89 → 94 | 7 → 3 | 1057 → 1056 | 3035 → 2967 | 1 → 3 | 198 → 202 |
| /dashboard | 89 → 89 | 20 → 17 | 774 → 785 | 3837 → 3063 | 5 → 5 | 202 → 212 |
| /dashboard/id-card | 89 → 89 | 18 → 16 | 774 → 753 | 3757 → 3755 | 0 → 8 | 203 → 213 |

### Page switches (click test), before → after

| Navigation | Feedback ms | Content ms | INP ms |
|---|---|---|---|
| / → /committee | 85 → 7 | 362 → 108 | 88 → 88 |
| /committee → /events | 84 → 6 | 135 → 62 | 32 → 24 |
| /dashboard → /dashboard/id-card | 63 → 7 | 353 → 411 | 24 → 32 |
| /dashboard/id-card → /dashboard/profile | 63 → 11 | 482 → 474 | 24 → 40 |
| /dashboard/profile → /admin/members | 76 → 6 | 230 → 298 | 72 → 32 |

### Reading the numbers
- **Click feedback** now arrives within one frame (about 5–11 ms) everywhere. Before it took 60–85 ms.
- **Public pages** are static/ISR, so switching between them is 60–110 ms. Their TTFB no longer depends on Supabase at all.
- **Dashboard/admin switches** are about 0.3–0.5 s locally, about the same as before: the server render (getUser + queries) dominates. Hover/touch prefetch hides part of that for real users. The click test can't show it, because puppeteer hovers only milliseconds before clicking.
- **LCP on `/`** is the three.js hero after its loader. Neither change touched it.
- **FCP on `/`** went up in the simulated run (796 → 1055 ms). It now matches the other static pages; I didn't dig further.
- **JS per page:** turbopack already tree-shook Radix, so `optimizePackageImports: ["radix-ui"]` only helps webpack builds. The webpack build is not smaller in transfer: I measured it with `npm run test:e2e -- --webpack`, and it sends the same ~209 KB. The new client pieces (session store, progress bar, prefetch links) cost about 5–10 KB per page. The drawer and the idle/photo dialogs are lazy-loaded.
- **three.js** is only in a lazy chunk loaded by the hero on `/`. Checked with `ANALYZE=true npx next build` (`.next/analyze/client.html`) and the build manifest: no route lists it.

### Changes
- **Mobile menu:**
  - Under md, a hamburger next to the avatar opens `MobileNavDrawer`, a frosted panel sliding down from the top.
  - It holds all links (48 px+), the active page highlighted, the theme toggle and Sign in/Sign out. On `/dashboard` and `/admin` it also holds the side nav, so the old "Dashboard menu" button is gone.
  - It closes on link tap, outside tap, Esc and route change. Body scroll is locked while it's open, the slide takes 200 ms, and the button sets `aria-expanded`/`aria-controls`. Tested in e2e spec 12.
- **Static public pages:** the root layout, navbar and footer no longer read cookies.
  - Signed-in UI comes from `useSessionView()`: `/api/session`, or handed over by the dashboard/admin layouts. With no auth cookie there's no request at all.
  - `/`, `/committee`, `/events`, `/gallery`, `/announcements` and the `[slug]`/term pages use ISR with `revalidate = 60`.
  - `revalidatePublic()` now also revalidates the static paths. Sign-out and profile/photo/settings actions no longer call `revalidatePath("/", "layout")`, which would drop every static page.
- **Middleware:** no database calls.
  - Before, it ran `getUser()` (a network call to Supabase Auth) and the `my_access` RPC on every request, and a `site_settings` query for idle checks.
  - Now it uses `auth.getSession()` (cookie only; Supabase Auth is called just when a token needs refreshing). Visitors without an auth cookie skip Supabase entirely.
  - Permissions are checked by the layouts and pages (they already were) and by RLS.
  - The idle setting comes from a signed httpOnly cookie.
- **Feedback on click:**
  - `NavProgress` top bar.
  - A `loading.tsx` in every page folder (24 added; not `/`, the hero has its own loader).
  - `PrefetchLink` in the navbar, drawer and side nav: viewport prefetch, plus a full prefetch on hover, touchstart or focus. `staleTimes.static` is 30 s, so prefetched dashboard data is never older than that.
- **Server:**
  - `getSession()` stays one cached lookup per request. It now also starts the `members` row in parallel, which removes the guard → `getMyMember` waterfall on dashboard pages.
- **Images:**
  - AVIF/WebP formats.
  - Google photos may go through the optimiser.
  - Home gallery strip is lazy.
  - The hidden theme variant of the watermark is no longer downloaded (`loading="lazy"` on a `display:none` image).
  - `priority` stays on the logo, the event cover and the open lightbox photo only.
- **Indexes:** migration `20261212000025_hot_query_indexes.sql`.
  - Caller's terms by member + dates (has_permission / my_access).
  - Partial indexes for the mail queue's pending/sending scans.
  - Super admins.
- **Region:** the Supabase project is in **ap-southeast-1 (Singapore)**, according to `supabase/.temp/pooler-url`. Set the Vercel Function Region to `sin1` to match.
