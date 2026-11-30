-- CITE 2026 — real schedule and venue for every track
--
-- Run after event-tracks.sql (and track-kind.sql if it is in use). Safe to
-- re-run: only empty values are filled, admin edits are never overwritten.
--
-- The participant confirmation email reads these columns directly. While they
-- were NULL the backend fell back to placeholder text ("CS Complex",
-- "December 2026"), which is what participants were receiving.

update public.event_tracks
set
  start_date = coalesce(start_date, timestamptz '2026-12-12 09:00:00+05'),
  end_date   = coalesce(end_date,   timestamptz '2026-12-12 17:00:00+05'),
  venue      = coalesce(
    nullif(btrim(venue), ''),
    'COMSATS University Islamabad, Abbottabad Campus'
  ),
  updated_at = now()
where deleted_at is null;

notify pgrst, 'reload schema';
