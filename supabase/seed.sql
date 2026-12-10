-- Local development seed. Runs after migrations on `supabase db reset`
-- (local only; `supabase db push` never runs this file).
--
-- Positions and default permissions are seeded by migration 002 so that
-- production gets them too.
--
-- Profiles are created by the on_auth_user_created trigger, so sign in once
-- with Google locally, then make yourself a super admin:
--
--   update public.profiles set is_super_admin = true where email = 'you@example.com';
--
-- Or give someone a committee position:
--
--   insert into public.committee_terms (member_id, position_id, term_label)
--   select p.id, pos.id, '2026-27'
--   from public.profiles p, public.positions pos
--   where p.email = 'someone@example.com' and pos.name = 'General Secretary';

-- Sample events (relative to now so there is always something upcoming).
insert into public.events (slug, title, summary, description, starts_at, ends_at, location, online_url, registration_url, status) values
  ('intro-to-pandas', 'Intro to pandas', 'Hands-on workshop: load, clean and explore real data with pandas.',
   E'Bring a laptop with Python 3.11+.\nWe will work through a public dataset together.',
   now() + interval '3 days', now() + interval '3 days 2 hours', 'DIU Smart City, Room 712', null, 'https://forms.gle/example', 'published'),
  ('kaggle-night', 'Kaggle Night', 'Team up and tackle a Kaggle competition in one evening.', null,
   now() + interval '10 days', now() + interval '10 days 4 hours', 'DIU Smart City, Lab 3', null, null, 'published'),
  ('ml-paper-club', 'ML Paper Club (online)', 'We read and discuss one ML paper.', null,
   now() + interval '6 days', now() + interval '6 days 1 hour', null, 'https://meet.google.com/example', null, 'published'),
  ('sql-bootcamp', 'SQL Bootcamp', 'Postponed to next semester.', null,
   now() + interval '1 day', now() + interval '1 day 3 hours', 'DIU Smart City, Room 501', null, null, 'cancelled'),
  ('viz-draft', 'Data Viz Workshop (draft)', 'Not public yet.', null,
   now() + interval '20 days', now() + interval '20 days 2 hours', null, null, null, 'draft'),
  ('orientation-2026', 'DSC Orientation 2026', 'Welcome session for new members.', null,
   now() - interval '40 days', now() - interval '40 days' + interval '2 hours', 'DIU Auditorium', null, null, 'published');
