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
  SELECT
    r.id,
    r.reference,
    r.full_name,
    r.user_email,
    r.phone,
    r.university,
    r.team_id,
    r.is_leader,
    r.created_at,
    CASE
      WHEN r.team_id IS NOT NULL THEN (
        SELECT jsonb_agg(
          jsonb_build_object('full_name', m.full_name, 'reference', m.reference, 'phone', m.phone)
          ORDER BY m.is_leader DESC, m.created_at ASC
        )
        FROM public.registrations m
        WHERE m.team_id = r.team_id
          AND m.deleted_at IS NULL
          AND m.status = 'approved'
      )
      ELSE NULL
    END AS team_members
  FROM public.registrations r
  WHERE r.event_slug = p_event_slug
    AND r.status     = 'approved'
    AND r.deleted_at IS NULL
    AND (
      -- Solo entries
      r.team_id IS NULL
      OR
      -- Team lead (is_leader = true)
      r.is_leader = TRUE
      OR
      -- Fallback: leader_registration_id on the team points to this row
      -- (handles teams where is_leader was not set correctly)
      EXISTS (
        SELECT 1 FROM public.teams t
        WHERE t.id = r.team_id
          AND t.leader_registration_id = r.id
          AND t.deleted_at IS NULL
      )
    )
    -- Deduplicate: if a row matches both is_leader AND leader_registration_id, show once
    AND NOT (
      r.is_leader = FALSE
      AND r.team_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.registrations leader
        WHERE leader.team_id = r.team_id
          AND leader.is_leader = TRUE
          AND leader.deleted_at IS NULL
          AND leader.status = 'approved'
      )
    )
  ORDER BY r.created_at ASC;
$$;

REVOKE ALL ON FUNCTION public.get_event_lead_participants(TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.get_event_lead_participants(TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
