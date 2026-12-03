-- CITE 2026 — Authoritative event fee & team-size foundation for Finance Workflow
-- Run once in Supabase -> SQL Editor after track-kind.sql. Safe to re-run.
--
-- Design goals:
--   1. Preserve all existing public.event_tracks rows and admin text overrides.
--   2. Never resurrect soft-deleted (reset-to-default) event_tracks rows.
--   3. Interpret shipped numeric fee values as per-member rates (PKR) for all
--      registration-based competitions, while excluding stalls (kind = 'stall').
--   4. Never convert ambiguous fee strings (e.g. "To be announced") into 0;
--      flag them as 'unresolved' so admins must resolve them before billing.

-- ── 1. Shipped defaults catalog (mirrors src/data/tracks.js) ───────────────
CREATE TABLE IF NOT EXISTS public.track_fee_defaults (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('competition', 'stall')),
  is_billable BOOLEAN NOT NULL,
  default_fee_pkr INTEGER CHECK (default_fee_pkr IS NULL OR default_fee_pkr >= 0),
  default_min_team_size INTEGER NOT NULL CHECK (default_min_team_size > 0),
  default_max_team_size INTEGER NOT NULL CHECK (default_max_team_size >= default_min_team_size),
  source_fee_label TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.track_fee_defaults ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.track_fee_defaults FROM public, anon, authenticated;
GRANT SELECT ON TABLE public.track_fee_defaults TO authenticated, service_role;

DROP POLICY IF EXISTS "Admins and ambassadors can view track fee defaults" ON public.track_fee_defaults;
CREATE POLICY "Admins and ambassadors can view track fee defaults" ON public.track_fee_defaults
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_ambassador());

INSERT INTO public.track_fee_defaults (
  slug, title, kind, is_billable, default_fee_pkr,
  default_min_team_size, default_max_team_size, source_fee_label
) VALUES
  -- Track A: Computer Science Competitions
  ('ai-ml', 'AI ML', 'competition', TRUE, 1500, 2, 3, 'PKR 1,500 / team'),
  ('on-spot-programming', 'On-Spot Programming', 'competition', TRUE, 1500, 1, 2, 'PKR 1,500 / team'),
  ('web-development', 'Web Development', 'competition', TRUE, 1500, 2, 3, 'PKR 1,500 / team'),
  ('mobile-application-development', 'Mobile Application Development', 'competition', TRUE, 1500, 2, 3, 'PKR 1,500 / team'),
  ('ui-ux-design', 'UI/UX Design', 'competition', TRUE, 1500, 2, 2, 'PKR 1,500 / team'),
  ('poster-designing', 'Poster Designing', 'competition', TRUE, 1000, 1, 1, 'PKR 1,000 / person'),
  ('tech-quiz', 'Tech Quiz', 'competition', TRUE, 1500, 3, 3, 'PKR 1,500 / team'),
  ('idea-pitching', 'Idea Pitching', 'competition', TRUE, 1500, 1, 3, 'PKR 1,500 / team'),
  ('reel-making', 'Thematic Reel Making', 'competition', TRUE, 1500, 2, 3, 'PKR 1,500 / team'),
  -- Track B: Fun, E-Gaming and Other Competitions
  ('gta-6', 'GTA VI Showdown', 'stall', FALSE, NULL, 1, 1, 'PKR 500 / person'),
  ('baby-shark', 'Baby Shark', 'competition', TRUE, 1500, 2, 3, 'PKR 1,500 / team'),
  ('mafia-wars', 'Mafia Wars', 'competition', TRUE, 500, 1, 1, 'PKR 500 / player'),
  ('english-debate', 'Parliamentary Debates', 'competition', TRUE, 1000, 1, 4, 'PKR 1,000 / team'),
  ('mind-over-matter', 'Mind over Matter', 'competition', TRUE, 1500, 2, 4, 'PKR 1,500 / team'),
  ('pubg', 'PUBG', 'competition', TRUE, 1500, 1, 4, 'PKR 1,500 / team'),
  ('tekken-8', 'Tekken 8', 'competition', TRUE, 1000, 1, 1, 'PKR 1,000 / player'),
  ('fc-fifa', 'FC (FIFA)', 'competition', TRUE, 1000, 1, 1, 'PKR 1,000 / player'),
  ('auto-show', 'Auto Show', 'stall', FALSE, NULL, 1, 1, 'PKR 1,000 / car')
ON CONFLICT (slug) DO UPDATE SET
  title = EXCLUDED.title,
  kind = EXCLUDED.kind,
  is_billable = EXCLUDED.is_billable,
  default_fee_pkr = EXCLUDED.default_fee_pkr,
  default_min_team_size = EXCLUDED.default_min_team_size,
  default_max_team_size = EXCLUDED.default_max_team_size,
  source_fee_label = EXCLUDED.source_fee_label,
  updated_at = NOW();

-- ── 2. Numeric fee columns on public.event_tracks ──────────────────────────
ALTER TABLE public.event_tracks
  ADD COLUMN IF NOT EXISTS fee_amount_pkr INTEGER
    CHECK (fee_amount_pkr IS NULL OR fee_amount_pkr >= 0);

ALTER TABLE public.event_tracks
  ADD COLUMN IF NOT EXISTS fee_resolution_status TEXT NOT NULL DEFAULT 'resolved';

ALTER TABLE public.event_tracks
  DROP CONSTRAINT IF EXISTS event_tracks_fee_resolution_status_check;

ALTER TABLE public.event_tracks
  ADD CONSTRAINT event_tracks_fee_resolution_status_check
  CHECK (fee_resolution_status IN ('resolved', 'unresolved', 'not_applicable'));

ALTER TABLE public.event_tracks
  ADD COLUMN IF NOT EXISTS fee_resolution_note TEXT;

-- ── 3. Strict fee-string parser (never converts ambiguous text to 0) ───────
CREATE OR REPLACE FUNCTION public.parse_track_fee_pkr(p_fee TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := btrim(coalesce(p_fee, ''));
  v_match TEXT[];
  v_digits TEXT;
  v_value BIGINT;
BEGIN
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  -- Accept only unambiguous single-amount strings such as:
  --   "PKR 1,500 / team", "Rs. 1500 / person", "1500", "PKR 1,000 per player"
  v_match := regexp_match(
    v_clean,
    '^(?:pkr|rs\.?)?\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*(?:pkr|rs\.?)?\s*(?:(?:/|per)\s*(?:team|person|player|member|members|entry|head))?$',
    'i'
  );

  IF v_match IS NULL THEN
    RETURN NULL;
  END IF;

  v_digits := replace(v_match[1], ',', '');
  IF length(v_digits) > 8 THEN
    RETURN NULL;
  END IF;

  v_value := v_digits::BIGINT;
  IF v_value <= 0 OR v_value > 10000000 THEN
    RETURN NULL;
  END IF;

  RETURN v_value::INTEGER;
END;
$$;

REVOKE ALL ON FUNCTION public.parse_track_fee_pkr(TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.parse_track_fee_pkr(TEXT) TO authenticated, service_role;

-- ── 4. Backfill existing active public.event_tracks overrides non-destructively ─
-- Stalls are excluded from billing.
UPDATE public.event_tracks et
SET
  fee_amount_pkr = NULL,
  fee_resolution_status = 'not_applicable',
  fee_resolution_note = 'Stall / non-registration track is excluded from billing.',
  updated_at = NOW()
WHERE et.deleted_at IS NULL
  AND et.kind = 'stall';

-- Competition rows with an admin text override: parse strictly; flag ambiguous
-- strings (such as "To be announced") as 'unresolved' with NULL fee_amount_pkr.
UPDATE public.event_tracks et
SET
  fee_amount_pkr = CASE
    WHEN et.fee_amount_pkr IS NOT NULL THEN et.fee_amount_pkr
    WHEN nullif(btrim(coalesce(et.fee, '')), '') IS NULL THEN NULL
    ELSE public.parse_track_fee_pkr(et.fee)
  END,
  fee_resolution_status = CASE
    WHEN et.fee_amount_pkr IS NOT NULL THEN 'resolved'
    WHEN nullif(btrim(coalesce(et.fee, '')), '') IS NULL THEN 'resolved'
    WHEN public.parse_track_fee_pkr(et.fee) IS NOT NULL THEN 'resolved'
    ELSE 'unresolved'
  END,
  fee_resolution_note = CASE
    WHEN et.fee_amount_pkr IS NOT NULL THEN et.fee_resolution_note
    WHEN nullif(btrim(coalesce(et.fee, '')), '') IS NULL THEN NULL
    WHEN public.parse_track_fee_pkr(et.fee) IS NOT NULL THEN 'Parsed from existing event_tracks.fee override.'
    ELSE 'Unresolved fee override: ' || left(btrim(et.fee), 120)
  END,
  updated_at = NOW()
WHERE et.deleted_at IS NULL
  AND et.kind = 'competition';

-- ── 5. Keep fee_amount_pkr aligned if AdminTracks edits fee/kind text ──────
CREATE OR REPLACE FUNCTION public.sync_event_track_fee_resolution()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_fee TEXT := nullif(btrim(coalesce(NEW.fee, '')), '');
  v_parsed INTEGER;
BEGIN
  -- If an explicit numeric fee was supplied directly without changing fee/kind
  -- text (e.g. future fee-management UI), respect it.
  IF TG_OP = 'UPDATE'
     AND NEW.fee_amount_pkr IS DISTINCT FROM OLD.fee_amount_pkr
     AND NEW.fee IS NOT DISTINCT FROM OLD.fee
     AND NEW.kind IS NOT DISTINCT FROM OLD.kind THEN
    RETURN NEW;
  END IF;

  IF NEW.kind = 'stall' THEN
    NEW.fee_amount_pkr := NULL;
    NEW.fee_resolution_status := 'not_applicable';
    NEW.fee_resolution_note := 'Stall / non-registration track is excluded from billing.';
    RETURN NEW;
  END IF;

  IF v_fee IS NULL THEN
    -- Cleared override falls back to track_fee_defaults at runtime.
    IF TG_OP = 'INSERT' AND NEW.fee_amount_pkr IS NOT NULL THEN
      NEW.fee_resolution_status := 'resolved';
    ELSE
      NEW.fee_amount_pkr := NULL;
      NEW.fee_resolution_status := 'resolved';
      NEW.fee_resolution_note := NULL;
    END IF;
    RETURN NEW;
  END IF;

  v_parsed := public.parse_track_fee_pkr(v_fee);
  IF v_parsed IS NOT NULL THEN
    NEW.fee_amount_pkr := v_parsed;
    NEW.fee_resolution_status := 'resolved';
    NEW.fee_resolution_note := 'Parsed from event_tracks.fee override.';
  ELSE
    NEW.fee_amount_pkr := NULL;
    NEW.fee_resolution_status := 'unresolved';
    NEW.fee_resolution_note := 'Unresolved fee override: ' || left(v_fee, 120);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_event_track_fee ON public.event_tracks;
CREATE TRIGGER trg_sync_event_track_fee
BEFORE INSERT OR UPDATE OF fee, kind, fee_amount_pkr ON public.event_tracks
FOR EACH ROW
EXECUTE FUNCTION public.sync_event_track_fee_resolution();

-- ── 6. Runtime resolver merging active event_tracks over track_fee_defaults ─
CREATE OR REPLACE FUNCTION public.resolve_track_finance_config(p_slug TEXT)
RETURNS TABLE (
  slug TEXT,
  title TEXT,
  kind TEXT,
  is_billable BOOLEAN,
  fee_amount_pkr INTEGER,
  fee_resolution_status TEXT,
  fee_resolution_note TEXT,
  min_team_size INTEGER,
  max_team_size INTEGER,
  capacity INTEGER,
  registration_open BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    coalesce(td.slug, et.slug) AS slug,
    coalesce(nullif(btrim(et.title), ''), td.title, et.slug) AS title,
    coalesce(et.kind, td.kind, 'competition') AS kind,
    (coalesce(et.kind, td.kind, 'competition') = 'competition' AND coalesce(td.is_billable, TRUE)) AS is_billable,
    CASE
      WHEN coalesce(et.kind, td.kind, 'competition') <> 'competition' THEN NULL
      WHEN et.slug IS NULL THEN td.default_fee_pkr
      WHEN et.fee_resolution_status = 'unresolved' THEN NULL
      ELSE coalesce(et.fee_amount_pkr, td.default_fee_pkr)
    END AS fee_amount_pkr,
    CASE
      WHEN coalesce(et.kind, td.kind, 'competition') <> 'competition' THEN 'not_applicable'
      WHEN et.slug IS NULL THEN CASE WHEN td.default_fee_pkr IS NOT NULL THEN 'resolved' ELSE 'unresolved' END
      WHEN et.fee_resolution_status = 'unresolved' THEN 'unresolved'
      WHEN coalesce(et.fee_amount_pkr, td.default_fee_pkr) IS NULL THEN 'unresolved'
      ELSE 'resolved'
    END AS fee_resolution_status,
    CASE
      WHEN coalesce(et.kind, td.kind, 'competition') <> 'competition' THEN 'Stall / non-registration track.'
      WHEN et.slug IS NOT NULL AND et.fee_resolution_status = 'unresolved' THEN et.fee_resolution_note
      WHEN coalesce(et.fee_amount_pkr, td.default_fee_pkr) IS NULL THEN 'No numeric fee configured for this track.'
      ELSE et.fee_resolution_note
    END AS fee_resolution_note,
    coalesce(et.min_team_size, td.default_min_team_size, 1) AS min_team_size,
    coalesce(et.max_team_size, td.default_max_team_size, 1) AS max_team_size,
    et.capacity,
    coalesce(et.registration_open, TRUE) AS registration_open
  FROM public.track_fee_defaults td
  FULL OUTER JOIN (
    SELECT t.*
    FROM public.event_tracks t
    WHERE t.deleted_at IS NULL
  ) et ON et.slug = td.slug
  WHERE coalesce(td.slug, et.slug) = p_slug
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_track_finance_config(TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.resolve_track_finance_config(TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
