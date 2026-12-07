-- CITE 2026 — Event Lead Portal: read-only approved participant list per event
-- Run once in Supabase → SQL Editor. Safe to re-run.

DROP FUNCTION IF EXISTS public.get_event_lead_participants(TEXT);

CREATE FUNCTION public.get_event_lead_participants(p_event_slug TEXT)
RETURNS TABLE (
  id            UUID,
  reference     TEXT,
  full_name     TEXT,
  user_email    TEXT,
  phone         TEXT,
  university    TEXT,
  team_id       UUID,
  is_leader     BOOLEAN,
  created_at    TIMESTAMPTZ,
  team_members  JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH approved_entries AS (
    -- One row per entry: solo registration or the best available team
    -- representative (matching admin_list_registrations: is_leader first,
    -- then teams.leader_registration_id, then earliest approved member).
    SELECT DISTINCT ON (
      CASE WHEN r.team_id IS NULL THEN 'solo:' || r.id::text ELSE 'team:' || r.team_id::text END
    )
      r.id,
      r.reference,
      r.full_name,
      r.user_email,
      r.phone,
      r.university,
      r.team_id,
      r.is_leader,
      r.created_at
    FROM public.registrations r
    LEFT JOIN public.teams t
      ON t.id = r.team_id AND t.deleted_at IS NULL
    WHERE r.event_slug = p_event_slug
      AND r.status     = 'approved'
      AND r.deleted_at IS NULL
    ORDER BY
      CASE WHEN r.team_id IS NULL THEN 'solo:' || r.id::text ELSE 'team:' || r.team_id::text END,
      (r.is_leader IS TRUE) DESC,
      (r.id = t.leader_registration_id) DESC,
      r.created_at ASC,
      r.id ASC
  )
  SELECT
    e.id,
    e.reference,
    e.full_name,
    e.user_email,
    e.phone,
    e.university,
    e.team_id,
    e.is_leader,
    e.created_at,
    CASE
      WHEN e.team_id IS NOT NULL THEN (
        SELECT jsonb_agg(
          jsonb_build_object('full_name', m.full_name, 'reference', m.reference, 'phone', m.phone)
          ORDER BY (m.is_leader IS TRUE) DESC, m.created_at ASC, m.id ASC
        )
        FROM public.registrations m
        WHERE m.team_id = e.team_id
          AND m.event_slug = p_event_slug
          AND m.deleted_at IS NULL
          AND m.status = 'approved'
      )
      ELSE NULL
    END AS team_members
  FROM approved_entries e
  ORDER BY e.created_at ASC, e.id ASC;
$$;

REVOKE ALL ON FUNCTION public.get_event_lead_participants(TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.get_event_lead_participants(TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
