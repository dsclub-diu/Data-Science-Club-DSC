-- 027: all-day events (time optional in the admin form)
--
-- all_day = true: the event has a date but no time. starts_at is Dhaka
-- midnight of the first day and ends_at the last instant of the last day,
-- so "upcoming"/"past" (ends_at vs now) keep working unchanged. The app
-- then shows the date only.

alter table public.events add column all_day boolean not null default false;

comment on column public.events.all_day is 'Date only, no time: starts_at = Dhaka 00:00 of the first day, ends_at = end of the last day.';

grant insert (all_day) on public.events to authenticated;
grant update (all_day) on public.events to authenticated;
