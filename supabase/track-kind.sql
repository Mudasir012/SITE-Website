-- CITE 2026 — distinguish stalls/exhibitions from competitions
-- Run once in Supabase → SQL Editor after ambassador-required.sql. Safe to re-run.
--
-- Some lineup entries are stalls or showcases (for example GTA 6) rather than
-- competitions. They still have a public page with a description, but nobody
-- registers for them — so they must not look like a competition whose
-- registration is merely closed.
--
--   kind = 'competition' (default) — registration can open/close normally
--   kind = 'stall'                 — page is informational, never registers

alter table public.event_tracks
  add column if not exists kind text not null default 'competition';

alter table public.event_tracks drop constraint if exists event_tracks_kind_check;
alter table public.event_tracks add constraint event_tracks_kind_check
  check (kind in ('competition', 'stall'));

create index if not exists idx_event_tracks_kind
  on public.event_tracks(kind) where deleted_at is null;

-- ── Public read includes the kind ──────────────────────────────────────────
drop function if exists public.get_public_tracks();

create function public.get_public_tracks()
returns table (
  slug text,
  title text,
  category text,
  description text,
  venue text,
  start_date timestamptz,
  end_date timestamptz,
  registration_deadline timestamptz,
  capacity integer,
  min_team_size integer,
  max_team_size integer,
  team_size text,
  fee text,
  prize text,
  winner_prize text,
  runner_up_prize text,
  timings text,
  duration text,
  format text,
  eligibility text,
  rules text,
  registration_open boolean,
  kind text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.slug, t.title, t.category, t.description, t.venue,
    t.start_date, t.end_date, t.registration_deadline,
    t.capacity, t.min_team_size, t.max_team_size, t.team_size,
    t.fee, t.prize, t.winner_prize, t.runner_up_prize,
    t.timings, t.duration, t.format, t.eligibility, t.rules,
    t.registration_open, t.kind
  from public.event_tracks t
  where t.deleted_at is null
  order by t.slug;
$$;

revoke all on function public.get_public_tracks() from public;
grant execute on function public.get_public_tracks() to anon, authenticated;

-- ── Seed: known stalls ─────────────────────────────────────────────────────
-- Safe to re-run: only sets the kind where the column still holds the default.
-- Auto Show is intentionally NOT a stall — it is a registrable solo event (see
-- supabase/auto-show.sql).
insert into public.event_tracks (slug, kind)
values ('gta-6', 'stall')
on conflict (slug) do update
  set kind = excluded.kind, updated_at = now()
  where public.event_tracks.kind is distinct from 'stall';

-- ── Stalls can never be registered into, even via a direct RPC call ────────
-- Competitions keep their existing open/closed behaviour.
create or replace function public.assert_track_is_registerable(p_slug text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_open boolean;
begin
  select t.kind, t.registration_open into v_kind, v_open
  from public.event_tracks t
  where t.slug = p_slug and t.deleted_at is null;

  if v_kind = 'stall' then
    raise exception 'This is a stall, not a competition — no registration is required.' using errcode = '22023';
  end if;

  if v_open is false then
    raise exception 'Registration for this event is closed.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.assert_track_is_registerable(text) from public;

notify pgrst, 'reload schema';
