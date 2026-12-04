-- CITE Hackathon 2026 - Supabase Database Schema
-- Run this script in the Supabase SQL Editor (https://supabase.com/dashboard/project/_/sql)

-- 1. Create Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. User Roles & Admin Profiles
CREATE TABLE IF NOT EXISTS public.admin_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
    invited_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Events Table
CREATE TABLE IF NOT EXISTS public.events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL DEFAULT 'Hackathon',
    description TEXT,
    venue TEXT DEFAULT 'COMSATS Abbottabad',
    start_date TIMESTAMPTZ NOT NULL,
    end_date TIMESTAMPTZ NOT NULL,
    registration_deadline TIMESTAMPTZ NOT NULL,
    capacity INTEGER NOT NULL DEFAULT 100,
    min_team_size INTEGER NOT NULL DEFAULT 1,
    max_team_size INTEGER NOT NULL DEFAULT 4,
    rules TEXT,
    registration_open BOOLEAN DEFAULT TRUE,
    is_archived BOOLEAN DEFAULT FALSE,
    deleted_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Human-readable references (see supabase/human-references.sql)
CREATE SEQUENCE IF NOT EXISTS public.teams_reference_seq;
CREATE SEQUENCE IF NOT EXISTS public.registrations_reference_seq;

-- 4. Teams Table
CREATE TABLE IF NOT EXISTS public.teams (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_id UUID REFERENCES public.events(id) ON DELETE CASCADE,
    reference TEXT DEFAULT ('T-' || lpad(nextval('public.teams_reference_seq')::text, 3, '0')),
    name TEXT,
    leader_email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'endorsed', 'approved', 'rejected', 'waitlisted', 'disqualified')),
    notes TEXT,
    deleted_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Team registration columns (see supabase/teams-registration.sql).
-- Teams are keyed by event_slug because public registrations never set event_id.
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS event_slug TEXT;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS university TEXT;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS leader_registration_id UUID;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS member_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.teams ALTER COLUMN event_id DROP NOT NULL;

-- 5. Registrations Table
CREATE TABLE IF NOT EXISTS public.registrations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_id UUID REFERENCES public.events(id) ON DELETE RESTRICT,
    team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
    reference TEXT DEFAULT ('P-' || lpad(nextval('public.registrations_reference_seq')::text, 3, '0')),
    full_name TEXT NOT NULL,
    user_email TEXT NOT NULL,
    phone TEXT NOT NULL,
    cnic TEXT,
    university TEXT,
    roll_number TEXT,
    event_slug TEXT,
    event_name TEXT,
    gender TEXT DEFAULT 'other',
    is_leader BOOLEAN DEFAULT FALSE,
    referral_code TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'endorsed', 'approved', 'rejected', 'waitlisted')),
    deleted_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Auto Show vehicle payload (see supabase/auto-show.sql).
ALTER TABLE public.registrations ADD COLUMN IF NOT EXISTS vehicle_details JSONB;

-- 6. Campus Ambassadors Table
CREATE TABLE IF NOT EXISTS public.ambassadors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL,
    university TEXT NOT NULL,
    cnic TEXT,
    referral_code TEXT NOT NULL UNIQUE,
    referral_count INTEGER DEFAULT 0,
    portal_invited_at TIMESTAMPTZ,
    signup_completed_at TIMESTAMPTZ,
    invited_by TEXT,
    reviewed_at TIMESTAMPTZ,
    reviewed_by TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('invited', 'pending', 'approved', 'rejected')),
    notes TEXT,
    deleted_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Team review columns live here because they reference the ambassadors table.
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS ambassador_reviewed_by UUID
    REFERENCES public.ambassadors(id) ON DELETE SET NULL;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS ambassador_reviewed_at TIMESTAMPTZ;

-- 7. Announcements / Email Log Table
CREATE TABLE IF NOT EXISTS public.announcements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    target_group TEXT NOT NULL,
    recipient_count INTEGER DEFAULT 0,
    sent_by TEXT NOT NULL,
    is_test BOOLEAN DEFAULT FALSE,
    test_recipient TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Audit Logs Table (Safety & Accountability)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. Public Site Settings (admin-controlled registration window)
CREATE TABLE IF NOT EXISTS public.site_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    registration_open BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.site_settings (id, registration_open)
VALUES (1, FALSE)
ON CONFLICT (id) DO NOTHING;

-- 10. Email Delivery Audit Trail (backend service role writes; admins read)
CREATE TABLE IF NOT EXISTS public.email_deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('submitted', 'sent', 'failed', 'captured')),
    error_message TEXT,
    related_type TEXT,
    related_id TEXT,
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_deliveries_created_at
    ON public.email_deliveries(created_at DESC);

-- 11. Microsoft Graph delegated refresh-token store
-- One backend-managed row. The refresh token is encrypted by the backend with
-- AES-256-GCM before it is written. RLS has no anon/authenticated policies.
CREATE TABLE IF NOT EXISTS public.microsoft_graph_token_store (
    id TEXT PRIMARY KEY DEFAULT 'default',
    provider TEXT NOT NULL DEFAULT 'microsoft_graph'
        CHECK (provider = 'microsoft_graph'),
    sender_email TEXT NOT NULL DEFAULT 'cite@cuiatd.edu.pk',
    refresh_token_encrypted TEXT NOT NULL,
    token_fingerprint TEXT NOT NULL
        CHECK (token_fingerprint ~ '^[0-9a-f]{64}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for high performance
CREATE INDEX IF NOT EXISTS idx_reg_event_status ON public.registrations(event_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_reg_event_slug ON public.registrations(event_slug) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_reg_email ON public.registrations(user_email);
CREATE INDEX IF NOT EXISTS idx_reg_referral_code_upper
  ON public.registrations(upper(referral_code))
  WHERE deleted_at IS NULL AND referral_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ambassadors_email_lower
  ON public.ambassadors(lower(email));
CREATE INDEX IF NOT EXISTS idx_teams_event ON public.teams(event_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_audit_time ON public.audit_logs(created_at DESC);

-- Capacity Auto-Waitlist Trigger:
-- Automatically moves a new pending registration to 'waitlisted' if the event's approved count >= capacity
CREATE OR REPLACE FUNCTION check_capacity_and_auto_waitlist()
RETURNS TRIGGER AS $$
DECLARE
    cur_capacity INTEGER;
    approved_count INTEGER;
BEGIN
    SELECT capacity INTO cur_capacity FROM public.events WHERE id = NEW.event_id;
    
    SELECT count(*) INTO approved_count 
    FROM public.registrations 
    WHERE event_id = NEW.event_id 
      AND status = 'approved' 
      AND deleted_at IS NULL;

    IF approved_count >= cur_capacity AND NEW.status = 'approved' THEN
        NEW.status := 'waitlisted';
        NEW.notes := COALESCE(NEW.notes, '') || ' [Auto-waitlisted: Event reached maximum capacity (' || cur_capacity || ')]';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_capacity_check ON public.registrations;
CREATE TRIGGER trg_capacity_check
BEFORE INSERT OR UPDATE OF status ON public.registrations
FOR EACH ROW
EXECUTE FUNCTION check_capacity_and_auto_waitlist();

-- Row Level Security (RLS) setup
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambassadors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.microsoft_graph_token_store ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.microsoft_graph_token_store FROM public, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.microsoft_graph_token_store TO service_role;

-- Helper functions (fixed search_path prevents function hijacking)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.admin_profiles WHERE id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_profiles
    WHERE id = auth.uid() AND role = 'super_admin'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO anon, authenticated, service_role;

-- Policies (dropped first so this script can be run more than once)
DROP POLICY IF EXISTS "Admins have full access to admin_profiles" ON public.admin_profiles;
DROP POLICY IF EXISTS "Admins can read own profile" ON public.admin_profiles;
DROP POLICY IF EXISTS "Super Admins can insert admin profiles" ON public.admin_profiles;
DROP POLICY IF EXISTS "Super Admins can update admin profiles" ON public.admin_profiles;
DROP POLICY IF EXISTS "Super Admins can delete admin profiles" ON public.admin_profiles;

DROP POLICY IF EXISTS "Admins have full access to events" ON public.events;
DROP POLICY IF EXISTS "Public can view active non-archived events" ON public.events;
DROP POLICY IF EXISTS "Admins have full access to teams" ON public.teams;
DROP POLICY IF EXISTS "Admins have full access to registrations" ON public.registrations;
DROP POLICY IF EXISTS "Admins have full access to ambassadors" ON public.ambassadors;
DROP POLICY IF EXISTS "Admins have full access to announcements" ON public.announcements;
DROP POLICY IF EXISTS "Admins have full access to audit_logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Admins have full access to site_settings" ON public.site_settings;
DROP POLICY IF EXISTS "Ambassadors can view own approved profile" ON public.ambassadors;
DROP POLICY IF EXISTS "Admins can view email deliveries" ON public.email_deliveries;

-- Only super admins may change admin accounts; admins can read their own row.
CREATE POLICY "Admins can read own profile" ON public.admin_profiles
  FOR SELECT USING (id = auth.uid() OR public.is_super_admin());

CREATE POLICY "Super Admins can insert admin profiles" ON public.admin_profiles
  FOR INSERT WITH CHECK (public.is_super_admin());

CREATE POLICY "Super Admins can update admin profiles" ON public.admin_profiles
  FOR UPDATE USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY "Super Admins can delete admin profiles" ON public.admin_profiles
  FOR DELETE USING (public.is_super_admin());

CREATE POLICY "Admins have full access to events" ON public.events
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Public can view active non-archived events" ON public.events
  FOR SELECT USING (is_archived = FALSE AND deleted_at IS NULL);

CREATE POLICY "Admins have full access to teams" ON public.teams
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Admins have full access to registrations" ON public.registrations
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Admins have full access to ambassadors" ON public.ambassadors
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Ambassadors can view own approved profile" ON public.ambassadors
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    AND status = 'approved'
    AND deleted_at IS NULL
  );

CREATE POLICY "Admins have full access to announcements" ON public.announcements
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Admins have full access to audit_logs" ON public.audit_logs
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Admins have full access to site_settings" ON public.site_settings
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Admins can view email deliveries" ON public.email_deliveries
  FOR SELECT USING (public.is_admin());

GRANT SELECT ON public.email_deliveries TO authenticated;

-- Public registration functions (see supabase/registration-form.sql for the
-- standalone migration). The anon key can list approved ambassadors and
-- submit one validated registration without direct table access.
CREATE OR REPLACE FUNCTION public.list_public_ambassadors()
RETURNS TABLE (id UUID, full_name TEXT, university TEXT, referral_code TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.id, a.full_name, a.university, a.referral_code
  FROM public.ambassadors a
  WHERE a.status = 'approved' AND a.deleted_at IS NULL
  ORDER BY a.full_name;
$$;

REVOKE ALL ON FUNCTION public.list_public_ambassadors() FROM public;
GRANT EXECUTE ON FUNCTION public.list_public_ambassadors() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.register_for_event(
  p_full_name TEXT,
  p_user_email TEXT,
  p_phone TEXT,
  p_cnic TEXT,
  p_referral_code TEXT,
  p_event_slug TEXT,
  p_event_name TEXT,
  p_university TEXT DEFAULT NULL,
  p_vehicle_details JSONB DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name  TEXT := btrim(coalesce(p_full_name, ''));
  v_email TEXT := lower(btrim(coalesce(p_user_email, '')));
  v_phone TEXT := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_cnic  TEXT := regexp_replace(coalesce(p_cnic, ''), '\D', '', 'g');
  v_code  TEXT := nullif(upper(btrim(coalesce(p_referral_code, ''))), '');
  v_slug  TEXT := nullif(btrim(coalesce(p_event_slug, '')), '');
  v_event TEXT := nullif(btrim(coalesce(p_event_name, '')), '');
  v_uni   TEXT := nullif(btrim(coalesce(p_university, '')), '');
  v_vehicle JSONB := CASE
    WHEN jsonb_typeof(p_vehicle_details) = 'object' THEN p_vehicle_details
    ELSE NULL
  END;
  v_capacity INTEGER;
  v_taken INTEGER;
  v_status TEXT := 'pending';
  v_ref   TEXT;
BEGIN
  IF length(v_name) < 3 THEN
    RAISE EXCEPTION 'Please enter your full name.' USING ERRCODE = '22023';
  END IF;

  IF v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'Please enter a valid email address.' USING ERRCODE = '22023';
  END IF;

  IF length(v_phone) = 12 AND v_phone LIKE '92%' THEN
    v_phone := '0' || right(v_phone, 10);
  END IF;

  IF v_phone !~ '^03[0-9]{9}$' THEN
    RAISE EXCEPTION 'Please enter a valid Pakistani mobile number (03XX-XXXXXXX).' USING ERRCODE = '22023';
  END IF;

  IF length(v_cnic) <> 13 THEN
    RAISE EXCEPTION 'Please enter a valid 13-digit CNIC number.' USING ERRCODE = '22023';
  END IF;

  IF v_slug IS NULL OR v_event IS NULL THEN
    RAISE EXCEPTION 'Event information is missing.' USING ERRCODE = '22023';
  END IF;

  IF v_uni IS NULL THEN
    RAISE EXCEPTION 'Please select your institution.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.ambassadors a
    WHERE a.status = 'approved' AND a.deleted_at IS NULL
      AND lower(btrim(a.university)) = lower(v_uni)
  ) THEN
    RAISE EXCEPTION 'Please select an institution from the list.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.event_tracks t
    WHERE t.slug = v_slug AND t.deleted_at IS NULL AND t.registration_open = FALSE
  ) THEN
    RAISE EXCEPTION 'Registration for this event is closed.' USING ERRCODE = '22023';
  END IF;

  -- An ambassador is mandatory: every entry must be reviewable by a person.
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'Please select your ambassador.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.ambassadors
    WHERE upper(referral_code) = v_code AND status = 'approved' AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'That ambassador is not available. Please pick another.' USING ERRCODE = '22023';
  END IF;

  -- The Auto Show requires a vehicle; any supplied vehicle must be complete.
  IF v_slug = 'auto-show' AND v_vehicle IS NULL THEN
    RAISE EXCEPTION 'Enter your vehicle details to register for the Auto Show.' USING ERRCODE = '22023';
  END IF;

  IF v_vehicle IS NOT NULL THEN
    IF btrim(coalesce(v_vehicle->>'model', '')) = ''
       OR btrim(coalesce(v_vehicle->>'registrationNumber', '')) = '' THEN
      RAISE EXCEPTION 'Enter the vehicle model and registration number.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.registrations
    WHERE lower(user_email) = v_email AND event_slug = v_slug AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This email is already registered for this event.' USING ERRCODE = '23505';
  END IF;

  -- A track-level capacity edited by the admin auto-waitlists new entries once
  -- its approved count reaches the limit.
  SELECT t.capacity INTO v_capacity
  FROM public.event_tracks t
  WHERE t.slug = v_slug AND t.deleted_at IS NULL;

  IF v_capacity IS NOT NULL THEN
    SELECT count(*) INTO v_taken
    FROM public.registrations r
    WHERE r.event_slug = v_slug AND r.status = 'approved' AND r.deleted_at IS NULL;

    IF v_taken >= v_capacity THEN
      v_status := 'waitlisted';
    END IF;
  END IF;

  INSERT INTO public.registrations (
    full_name, user_email, phone, cnic, university, roll_number,
    event_slug, event_name, referral_code, status, vehicle_details
  ) VALUES (
    v_name, v_email, v_phone, v_cnic, v_uni, NULL,
    v_slug, left(v_event, 160), v_code, v_status, v_vehicle
  )
  RETURNING registrations.reference INTO v_ref;

  RETURN v_ref;
END;
$$;

REVOKE ALL ON FUNCTION public.register_for_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM public;
GRANT EXECUTE ON FUNCTION public.register_for_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO anon, authenticated;

-- Team registration: one team row + lead + members as registrations. Returns the
-- human-readable team reference the public success screen displays.
CREATE OR REPLACE FUNCTION public.register_team_for_event(p_payload JSONB)
RETURNS TABLE (team_id UUID, lead_registration_id UUID, reference TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_slug   TEXT := nullif(btrim(coalesce(p_payload->>'event_slug', '')), '');
  v_event  TEXT := nullif(btrim(coalesce(p_payload->>'event_name', '')), '');
  v_code   TEXT := nullif(upper(btrim(coalesce(p_payload->>'referral_code', ''))), '');
  v_uni    TEXT := nullif(btrim(coalesce(p_payload->>'university', '')), '');
  v_lead   JSONB := p_payload->'lead';
  v_members JSONB := coalesce(p_payload->'members', '[]'::jsonb);
  v_max    INTEGER;
  v_min    INTEGER;
  v_capacity INTEGER;
  v_taken  INTEGER;
  v_status TEXT := 'pending';
  v_count  INTEGER;
  v_team_id UUID;
  v_team_ref TEXT;
  v_lead_id UUID;
  v_member JSONB;
  v_email  TEXT;
  v_phone  TEXT;
  v_cnic   TEXT;
BEGIN
  IF v_slug IS NULL OR v_event IS NULL THEN
    RAISE EXCEPTION 'Event information is missing.' USING ERRCODE = '22023';
  END IF;

  IF v_lead IS NULL OR jsonb_typeof(v_lead) <> 'object' THEN
    RAISE EXCEPTION 'Team lead details are required.' USING ERRCODE = '22023';
  END IF;

  IF v_uni IS NULL THEN
    RAISE EXCEPTION 'Please select your institution.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.ambassadors a
    WHERE a.status = 'approved' AND a.deleted_at IS NULL
      AND lower(btrim(a.university)) = lower(v_uni)
  ) THEN
    RAISE EXCEPTION 'Please select an institution from the list.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.event_tracks t
    WHERE t.slug = v_slug AND t.deleted_at IS NULL AND t.registration_open = FALSE
  ) THEN
    RAISE EXCEPTION 'Registration for this event is closed.' USING ERRCODE = '22023';
  END IF;

  SELECT t.min_team_size, t.max_team_size, t.capacity
  INTO v_min, v_max, v_capacity
  FROM public.event_tracks t
  WHERE t.slug = v_slug AND t.deleted_at IS NULL;

  v_count := jsonb_array_length(v_members) + 1;

  IF v_max IS NOT NULL AND v_count > v_max THEN
    RAISE EXCEPTION 'This event allows at most % team members.', v_max USING ERRCODE = '22023';
  END IF;

  IF v_min IS NOT NULL AND v_count < v_min THEN
    RAISE EXCEPTION 'This event requires at least % team members.', v_min USING ERRCODE = '22023';
  END IF;

  -- Validate the lead before creating anything.
  v_email := lower(btrim(coalesce(v_lead->>'email', '')));
  v_phone := regexp_replace(coalesce(v_lead->>'phone', ''), '\D', '', 'g');
  v_cnic  := regexp_replace(coalesce(v_lead->>'cnic', ''), '\D', '', 'g');

  IF length(btrim(coalesce(v_lead->>'full_name', ''))) < 3 THEN
    RAISE EXCEPTION 'Enter the team lead''s full name.' USING ERRCODE = '22023';
  END IF;
  IF v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid email address for the team lead.' USING ERRCODE = '22023';
  END IF;
  IF length(v_phone) = 12 AND v_phone LIKE '92%' THEN
    v_phone := '0' || right(v_phone, 10);
  END IF;
  IF v_phone !~ '^03[0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a valid mobile number for the team lead.' USING ERRCODE = '22023';
  END IF;
  IF length(v_cnic) <> 13 THEN
    RAISE EXCEPTION 'Enter a valid 13-digit CNIC for the team lead.' USING ERRCODE = '22023';
  END IF;

  -- An ambassador is mandatory for teams as well.
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'Please select your ambassador.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.ambassadors
    WHERE upper(referral_code) = v_code AND status = 'approved' AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'That ambassador is not available. Please pick another.' USING ERRCODE = '22023';
  END IF;

  IF v_capacity IS NOT NULL THEN
    SELECT count(*) INTO v_taken
    FROM public.registrations r
    WHERE r.event_slug = v_slug AND r.status = 'approved' AND r.deleted_at IS NULL;

    IF v_taken + v_count > v_capacity THEN
      v_status := 'waitlisted';
    END IF;
  END IF;

  INSERT INTO public.teams (
    leader_email, event_slug, referral_code, university, member_count, status
  ) VALUES (
    v_email, v_slug, v_code, v_uni, v_count, v_status
  )
  RETURNING id, teams.reference INTO v_team_id, v_team_ref;

  INSERT INTO public.registrations (
    full_name, user_email, phone, cnic, university, roll_number,
    event_slug, event_name, referral_code, status, team_id, is_leader
  ) VALUES (
    btrim(v_lead->>'full_name'), v_email, v_phone, v_cnic, v_uni, NULL,
    v_slug, left(v_event, 160), v_code, v_status, v_team_id, TRUE
  )
  RETURNING id INTO v_lead_id;

  UPDATE public.teams
  SET leader_registration_id = v_lead_id
  WHERE id = v_team_id;

  FOR v_member IN SELECT * FROM jsonb_array_elements(v_members)
  LOOP
    v_email := lower(btrim(coalesce(v_member->>'email', '')));
    v_phone := regexp_replace(coalesce(v_member->>'phone', ''), '\D', '', 'g');
    v_cnic  := regexp_replace(coalesce(v_member->>'cnic', ''), '\D', '', 'g');

    IF length(btrim(coalesce(v_member->>'full_name', ''))) < 3 THEN
      RAISE EXCEPTION 'Enter a full name for every team member.' USING ERRCODE = '22023';
    END IF;
    IF v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
      RAISE EXCEPTION 'Enter a valid email for every team member.' USING ERRCODE = '22023';
    END IF;
    IF length(v_phone) = 12 AND v_phone LIKE '92%' THEN
      v_phone := '0' || right(v_phone, 10);
    END IF;
    IF v_phone !~ '^03[0-9]{9}$' THEN
      RAISE EXCEPTION 'Enter a valid mobile number for every team member.' USING ERRCODE = '22023';
    END IF;
    IF length(v_cnic) <> 13 THEN
      RAISE EXCEPTION 'Enter a valid 13-digit CNIC for every team member.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.registrations (
      full_name, user_email, phone, cnic, university, roll_number,
      event_slug, event_name, referral_code, status, team_id, is_leader
    ) VALUES (
      btrim(v_member->>'full_name'), v_email, v_phone, v_cnic, v_uni, NULL,
      v_slug, left(v_event, 160), v_code, v_status, v_team_id, FALSE
    );
  END LOOP;

  RETURN QUERY SELECT v_team_id, v_lead_id, v_team_ref;
END;
$$;

REVOKE ALL ON FUNCTION public.register_team_for_event(JSONB) FROM public;
GRANT EXECUTE ON FUNCTION public.register_team_for_event(JSONB) TO anon, authenticated;

-- Public read of the admin-controlled registration window.
CREATE OR REPLACE FUNCTION public.get_public_settings()
RETURNS TABLE (registration_open BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT s.registration_open FROM public.site_settings s WHERE s.id = 1),
    FALSE
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_settings() FROM public;
GRANT EXECUTE ON FUNCTION public.get_public_settings() TO anon, authenticated;

-- Reject public inserts while registration is closed. Admins are exempt.
CREATE OR REPLACE FUNCTION public.enforce_registration_window()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin()
     AND NOT coalesce(
       (SELECT s.registration_open FROM public.site_settings s WHERE s.id = 1),
       FALSE
     ) THEN
    RAISE EXCEPTION 'Registration is not open yet.' USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_registration_window ON public.registrations;
CREATE TRIGGER trg_registration_window
BEFORE INSERT ON public.registrations
FOR EACH ROW
EXECUTE FUNCTION public.enforce_registration_window();

-- Campus Ambassador portal (see supabase/ambassador-portal.sql for the
-- standalone migration). All reads are scoped to auth.uid().
CREATE OR REPLACE FUNCTION public.is_ambassador()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ambassadors a
    WHERE a.user_id = auth.uid()
      AND a.status = 'approved'
      AND a.deleted_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION public.is_ambassador() FROM public;
GRANT EXECUTE ON FUNCTION public.is_ambassador() TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_ambassador_profile()
RETURNS TABLE (id UUID, full_name TEXT, email TEXT, university TEXT, referral_code TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT := lower(coalesce(auth.email(), ''));
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to access the ambassador portal.' USING ERRCODE = '42501';
  END IF;

  IF v_email = '' THEN
    RAISE EXCEPTION 'Your session has no email address.' USING ERRCODE = '42501';
  END IF;

  SELECT a.id INTO v_id
  FROM public.ambassadors a
  WHERE lower(a.email) = v_email
    AND a.status = 'approved'
    AND a.deleted_at IS NULL
    AND (a.user_id IS NULL OR a.user_id = auth.uid())
  ORDER BY (a.user_id = auth.uid()) DESC, a.created_at ASC
  LIMIT 1;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'No approved ambassador application was found for this email.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.ambassadors a
  SET user_id = auth.uid(), updated_at = NOW()
  WHERE a.id = v_id
    AND (a.user_id IS NULL OR a.user_id = auth.uid());

  RETURN QUERY
  SELECT a.id, a.full_name, a.email, a.university, a.referral_code
  FROM public.ambassadors a
  WHERE a.id = v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_ambassador_profile() FROM public;
GRANT EXECUTE ON FUNCTION public.claim_ambassador_profile() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_ambassador_dashboard()
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  email TEXT,
  university TEXT,
  referral_code TEXT,
  total_referrals BIGINT,
  pending_referrals BIGINT,
  approved_referrals BIGINT,
  rejected_referrals BIGINT,
  waitlisted_referrals BIGINT,
  rank_position INTEGER
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to access the ambassador portal.' USING ERRCODE = '42501';
  END IF;

  SELECT a.* INTO v_amb
  FROM public.ambassadors a
  WHERE a.user_id = auth.uid()
    AND a.status = 'approved'
    AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No approved ambassador profile is linked to this account.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH counts AS (
    SELECT
      upper(r.referral_code) AS code,
      count(*)::BIGINT AS total,
      count(*) FILTER (WHERE r.status = 'pending')::BIGINT AS pending,
      count(*) FILTER (WHERE r.status = 'approved')::BIGINT AS approved,
      count(*) FILTER (WHERE r.status = 'rejected')::BIGINT AS rejected,
      count(*) FILTER (WHERE r.status = 'waitlisted')::BIGINT AS waitlisted
    FROM public.registrations r
    WHERE r.deleted_at IS NULL
      AND r.referral_code IS NOT NULL
    GROUP BY upper(r.referral_code)
  ),
  ranked AS (
    SELECT
      a.id,
      (rank() OVER (ORDER BY coalesce(c.total, 0) DESC, a.full_name ASC))::INTEGER AS rank_pos
    FROM public.ambassadors a
    LEFT JOIN counts c ON c.code = upper(a.referral_code)
    WHERE a.status = 'approved'
      AND a.deleted_at IS NULL
  )
  SELECT
    v_amb.id,
    v_amb.full_name,
    v_amb.email,
    v_amb.university,
    v_amb.referral_code,
    coalesce(c.total, 0)::BIGINT,
    coalesce(c.pending, 0)::BIGINT,
    coalesce(c.approved, 0)::BIGINT,
    coalesce(c.rejected, 0)::BIGINT,
    coalesce(c.waitlisted, 0)::BIGINT,
    coalesce(rk.rank_pos, 0)
  FROM (SELECT 1) one
  LEFT JOIN counts c ON c.code = upper(v_amb.referral_code)
  LEFT JOIN ranked rk ON rk.id = v_amb.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_ambassador_dashboard() FROM public;
GRANT EXECUTE ON FUNCTION public.get_ambassador_dashboard() TO authenticated;

-- Ambassador decisions on referred registrations. A registration that names an
-- approved ambassador starts as pending in that ambassador's portal; the
-- ambassador can approve (participant) or reject it.
ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS ambassador_reviewed_by UUID
    REFERENCES public.ambassadors(id) ON DELETE SET NULL;
ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS ambassador_reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_reg_amb_review
  ON public.registrations(ambassador_reviewed_by)
  WHERE ambassador_reviewed_by IS NOT NULL AND deleted_at IS NULL;

DROP FUNCTION IF EXISTS public.get_ambassador_referrals();

CREATE OR REPLACE FUNCTION public.get_ambassador_referrals()
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  user_email TEXT,
  phone TEXT,
  cnic TEXT,
  event_name TEXT,
  event_slug TEXT,
  status TEXT,
  created_at TIMESTAMPTZ,
  ambassador_reviewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to access the ambassador portal.' USING ERRCODE = '42501';
  END IF;

  SELECT a.* INTO v_amb
  FROM public.ambassadors a
  WHERE a.user_id = auth.uid()
    AND a.status = 'approved'
    AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No approved ambassador profile is linked to this account.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.full_name,
    r.user_email,
    r.phone,
    r.cnic,
    coalesce(nullif(r.event_name, ''), e.title, r.event_slug, 'CITE 2026 Event') AS event_name,
    r.event_slug,
    r.status,
    r.created_at,
    r.ambassador_reviewed_at
  FROM public.registrations r
  LEFT JOIN public.events e ON e.id = r.event_id
  WHERE r.deleted_at IS NULL
    AND upper(r.referral_code) = upper(v_amb.referral_code)
  ORDER BY r.created_at DESC
  LIMIT 500;
END;
$$;

REVOKE ALL ON FUNCTION public.get_ambassador_referrals() FROM public;
GRANT EXECUTE ON FUNCTION public.get_ambassador_referrals() TO authenticated;

CREATE OR REPLACE FUNCTION public.ambassador_review_referral(
  p_registration_id UUID,
  p_decision TEXT
)
RETURNS TABLE (id UUID, status TEXT, ambassador_reviewed_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_reg public.registrations%rowtype;
  v_decision TEXT := lower(btrim(coalesce(p_decision, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to review referrals.' USING ERRCODE = '42501';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Review decision must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  SELECT a.* INTO v_amb
  FROM public.ambassadors a
  WHERE a.user_id = auth.uid()
    AND a.status = 'approved'
    AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No approved ambassador profile is linked to this account.' USING ERRCODE = '42501';
  END IF;

  SELECT r.* INTO v_reg
  FROM public.registrations r
  WHERE r.id = p_registration_id
    AND r.deleted_at IS NULL
    AND upper(r.referral_code) = upper(v_amb.referral_code)
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That registration is not linked to your referral code.' USING ERRCODE = '42501';
  END IF;

  IF v_reg.status <> 'pending' THEN
    RAISE EXCEPTION 'This referral has already been reviewed.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.registrations r
  SET status = v_decision,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = NOW(),
      updated_at = NOW()
  WHERE r.id = v_reg.id;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_REVIEW_REFERRAL',
    'registration',
    v_reg.id::text,
    jsonb_build_object(
      'decision', v_decision,
      'participant', v_reg.full_name,
      'participant_email', v_reg.user_email,
      'event', coalesce(v_reg.event_name, v_reg.event_slug),
      'ambassador', v_amb.full_name,
      'ambassador_code', v_amb.referral_code
    )
  );

  RETURN QUERY
  SELECT r.id, r.status, r.ambassador_reviewed_at
  FROM public.registrations r
  WHERE r.id = v_reg.id;
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_review_referral(UUID, TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_review_referral(UUID, TEXT) TO authenticated;

-- Ambassador account creation from an admin email invitation.
CREATE OR REPLACE FUNCTION public.complete_ambassador_setup(
  p_full_name TEXT,
  p_phone TEXT,
  p_cnic TEXT,
  p_university TEXT
)
RETURNS TABLE (id UUID, full_name TEXT, email TEXT, university TEXT, referral_code TEXT, status TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT := lower(coalesce(auth.email(), ''));
  v_id UUID;
  v_phone TEXT := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_cnic TEXT := regexp_replace(coalesce(p_cnic, ''), '\D', '', 'g');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Open your invitation link before completing this form.' USING ERRCODE = '42501';
  END IF;
  IF v_email = '' THEN
    RAISE EXCEPTION 'Your session has no email address. Please open the invitation link again.' USING ERRCODE = '42501';
  END IF;
  IF coalesce(length(trim(p_full_name)), 0) < 2 THEN
    RAISE EXCEPTION 'Enter your full name.' USING ERRCODE = '22023';
  END IF;
  IF length(v_phone) < 11 THEN
    RAISE EXCEPTION 'Enter a valid 11-digit phone number.' USING ERRCODE = '22023';
  END IF;
  IF length(v_cnic) <> 13 THEN
    RAISE EXCEPTION 'Enter a valid 13-digit CNIC.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(length(trim(p_university)), 0) < 2 THEN
    RAISE EXCEPTION 'Enter your university name.' USING ERRCODE = '22023';
  END IF;

  SELECT a.id INTO v_id
  FROM public.ambassadors a
  WHERE lower(a.email) = v_email
    AND a.deleted_at IS NULL
    AND (a.user_id IS NULL OR a.user_id = auth.uid())
    AND a.status IN ('invited', 'pending')
  ORDER BY (a.user_id = auth.uid()) DESC, a.created_at ASC
  LIMIT 1;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'No invitation is waiting for this email. Ask the admin to send one.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.ambassadors a
  SET user_id = auth.uid(),
      full_name = trim(p_full_name),
      phone = v_phone,
      cnic = v_cnic,
      university = trim(p_university),
      status = 'pending',
      signup_completed_at = NOW(),
      updated_at = NOW()
  WHERE a.id = v_id AND (a.user_id IS NULL OR a.user_id = auth.uid());

  RETURN QUERY
  SELECT a.id, a.full_name, a.email, a.university, a.referral_code, a.status
  FROM public.ambassadors a WHERE a.id = v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_ambassador_setup(TEXT, TEXT, TEXT, TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.complete_ambassador_setup(TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_ambassador_account()
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  email TEXT,
  phone TEXT,
  cnic TEXT,
  university TEXT,
  referral_code TEXT,
  status TEXT,
  signup_completed_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to access the ambassador portal.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT a.id, a.full_name, a.email, a.phone, a.cnic, a.university,
         a.referral_code, a.status, a.signup_completed_at
  FROM public.ambassadors a
  WHERE a.user_id = auth.uid() AND a.deleted_at IS NULL
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.get_ambassador_account() FROM public;
GRANT EXECUTE ON FUNCTION public.get_ambassador_account() TO authenticated;

-- Admin-authored overrides for the 18 public event-page tracks
-- (see supabase/event-tracks.sql for the standalone migration).
CREATE TABLE IF NOT EXISTS public.event_tracks (
  slug TEXT PRIMARY KEY,
  title TEXT,
  category TEXT,
  description TEXT,
  venue TEXT,
  start_date TIMESTAMPTZ,
  end_date TIMESTAMPTZ,
  registration_deadline TIMESTAMPTZ,
  capacity INTEGER CHECK (capacity IS NULL OR capacity > 0),
  min_team_size INTEGER CHECK (min_team_size IS NULL OR min_team_size > 0),
  max_team_size INTEGER CHECK (max_team_size IS NULL OR max_team_size > 0),
  team_size TEXT,
  fee TEXT,
  prize TEXT,
  winner_prize TEXT,
  runner_up_prize TEXT,
  timings TEXT,
  duration TEXT,
  format TEXT,
  eligibility TEXT,
  rules TEXT,
  registration_open BOOLEAN NOT NULL DEFAULT TRUE,
  kind TEXT NOT NULL DEFAULT 'competition',
  deleted_at TIMESTAMPTZ DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.event_tracks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins have full access to event_tracks" ON public.event_tracks;
CREATE POLICY "Admins have full access to event_tracks" ON public.event_tracks
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_tracks TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_tracks()
RETURNS TABLE (
  slug TEXT,
  title TEXT,
  category TEXT,
  description TEXT,
  venue TEXT,
  start_date TIMESTAMPTZ,
  end_date TIMESTAMPTZ,
  registration_deadline TIMESTAMPTZ,
  capacity INTEGER,
  min_team_size INTEGER,
  max_team_size INTEGER,
  team_size TEXT,
  fee TEXT,
  prize TEXT,
  winner_prize TEXT,
  runner_up_prize TEXT,
  timings TEXT,
  duration TEXT,
  format TEXT,
  eligibility TEXT,
  rules TEXT,
  registration_open BOOLEAN,
  kind TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    t.slug, t.title, t.category, t.description, t.venue,
    t.start_date, t.end_date, t.registration_deadline,
    t.capacity, t.min_team_size, t.max_team_size, t.team_size,
    t.fee, t.prize, t.winner_prize, t.runner_up_prize,
    t.timings, t.duration, t.format, t.eligibility, t.rules,
    t.registration_open, t.kind
  FROM public.event_tracks t
  WHERE t.deleted_at IS NULL
  ORDER BY t.slug;
$$;

REVOKE ALL ON FUNCTION public.get_public_tracks() FROM public;
GRANT EXECUTE ON FUNCTION public.get_public_tracks() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_track_stats()
RETURNS TABLE (
  slug TEXT,
  total BIGINT,
  pending BIGINT,
  approved BIGINT,
  rejected BIGINT,
  waitlisted BIGINT,
  last_registered_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    r.event_slug,
    count(*)::BIGINT,
    count(*) FILTER (WHERE r.status = 'pending')::BIGINT,
    count(*) FILTER (WHERE r.status = 'approved')::BIGINT,
    count(*) FILTER (WHERE r.status = 'rejected')::BIGINT,
    count(*) FILTER (WHERE r.status = 'waitlisted')::BIGINT,
    max(r.created_at)
  FROM public.registrations r
  WHERE r.deleted_at IS NULL
    AND r.event_slug IS NOT NULL
  GROUP BY r.event_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_track_stats() FROM public;
GRANT EXECUTE ON FUNCTION public.admin_track_stats() TO authenticated;

-- Teams are identified by a stable short reference derived from the row id.
CREATE OR REPLACE FUNCTION public.team_reference(p_id UUID)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT 'TM-' || upper(substr(replace(p_id::text, '-', ''), 1, 8));
$$;

REVOKE ALL ON FUNCTION public.team_reference(UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.team_reference(UUID) TO anon, authenticated;

-- Institutions come only from approved ambassadors (see supabase/teams-registration.sql).
CREATE OR REPLACE FUNCTION public.list_public_institutions()
RETURNS TABLE (university TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT btrim(a.university)
  FROM public.ambassadors a
  WHERE a.status = 'approved'
    AND a.deleted_at IS NULL
    AND coalesce(btrim(a.university), '') <> ''
  ORDER BY 1;
$$;

REVOKE ALL ON FUNCTION public.list_public_institutions() FROM public;
GRANT EXECUTE ON FUNCTION public.list_public_institutions() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_ambassador_teams()
RETURNS TABLE (
  id UUID, reference TEXT, event_slug TEXT, event_name TEXT, university TEXT,
  status TEXT, member_count INTEGER, leader_name TEXT, leader_email TEXT,
  leader_phone TEXT, created_at TIMESTAMPTZ, ambassador_reviewed_at TIMESTAMPTZ,
  members JSONB
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to access the ambassador portal.' USING ERRCODE = '42501';
  END IF;

  SELECT a.* INTO v_amb FROM public.ambassadors a
  WHERE a.user_id = auth.uid() AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No approved ambassador profile is linked to this account.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    t.id, public.team_reference(t.id), t.event_slug,
    coalesce(e.title, t.event_slug, 'CITE 2026 Event')::TEXT,
    t.university, t.status, t.member_count,
    lead.full_name, t.leader_email, lead.phone,
    t.created_at, t.ambassador_reviewed_at,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'full_name', r.full_name, 'user_email', r.user_email,
        'phone', r.phone, 'cnic', r.cnic, 'is_leader', r.is_leader, 'status', r.status
      ) ORDER BY r.is_leader DESC, r.created_at ASC)
      FROM public.registrations r
      WHERE r.team_id = t.id AND r.deleted_at IS NULL
    ), '[]'::jsonb)
  FROM public.teams t
  LEFT JOIN public.registrations lead ON lead.id = t.leader_registration_id
  LEFT JOIN public.event_tracks e ON e.slug = t.event_slug AND e.deleted_at IS NULL
  WHERE t.deleted_at IS NULL
    AND upper(t.referral_code) = upper(v_amb.referral_code)
  ORDER BY t.created_at DESC
  LIMIT 300;
END;
$$;

REVOKE ALL ON FUNCTION public.get_ambassador_teams() FROM public;
GRANT EXECUTE ON FUNCTION public.get_ambassador_teams() TO authenticated;

-- Seed Initial Hackathon Events
INSERT INTO public.events (title, slug, category, description, venue, start_date, end_date, registration_deadline, capacity, min_team_size, max_team_size, rules, registration_open)
VALUES 
(
  'CITE Flagship Hackathon 2026',
  'flagship-hackathon',
  'Software Development',
  '36-hour intense hackathon addressing real-world challenges in AI, FinTech, Green Tech, and Healthcare.',
  'CS Complex Auditorium, COMSATS Abbottabad',
  NOW() + INTERVAL '30 days',
  NOW() + INTERVAL '32 days',
  NOW() + INTERVAL '20 days',
  150,
  2,
  4,
  '1. All code must be written during the event. 2. Open source libraries allowed. 3. Originality is paramount.',
  TRUE
),
(
  'Speed Coding Championship',
  'speed-coding',
  'Competitive Programming',
  'High-velocity algorithmic problem solving across 3 elimination rounds.',
  'Computer Lab 3, Department of CS',
  NOW() + INTERVAL '31 days',
  NOW() + INTERVAL '31 days',
  NOW() + INTERVAL '22 days',
  60,
  1,
  1,
  'Standard ICPC rules apply. No external internet or AI assistants during the rounds.',
  TRUE
),
(
  'RoboQuest Robotics Arena',
  'robo-quest',
  'Robotics & Hardware',
  'Autonomous line follower and maze solving robotics competition.',
  'Mechanical Engineering Arena',
  NOW() + INTERVAL '31 days',
  NOW() + INTERVAL '32 days',
  NOW() + INTERVAL '18 days',
  30,
  2,
  3,
  'Bot dimensions must not exceed 25x25x25 cm. Maximum weight 3.5kg.',
  TRUE
)
ON CONFLICT (slug) DO NOTHING;

-- -- Admin registrations: server-side list, facets, atomic review -------------
-- Keep in sync with supabase/admin-registrations.sql.
-- CITE 2026 — Admin registrations: server-side list, facets, and atomic review.
-- Run once in the Supabase SQL Editor after the existing migrations.
-- Safe to re-run: indexes use IF NOT EXISTS and functions use CREATE OR REPLACE.

-- ── Indexes for the admin list ──────────────────────────────────────────────
create index if not exists idx_reg_admin_created
  on public.registrations (created_at desc, id)
  where deleted_at is null;

create index if not exists idx_reg_admin_university
  on public.registrations (university, created_at desc)
  where deleted_at is null;

create index if not exists idx_reg_admin_status
  on public.registrations (status, created_at desc)
  where deleted_at is null;

create index if not exists idx_reg_admin_event_status
  on public.registrations (event_slug, status, created_at desc)
  where deleted_at is null;

-- ── List: one row per entry (solo or team lead) ─────────────────────────────
-- Search, filters, sorting, counting and pagination all happen in Postgres so
-- the browser never filters a page after the fact. `total_participants` counts
-- every person (team members included) for the same filters, which lets the UI
-- say "12 entries · 30 participants".
create or replace function public.admin_list_registrations(
  p_search text default '',
  p_status text default 'all',
  p_event_slug text default 'all',
  p_university text default 'all',
  p_entry text default 'all',
  p_sort_by text default 'created_at',
  p_sort_order text default 'desc',
  p_page integer default 1,
  p_limit integer default 10
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_search text := btrim(coalesce(p_search, ''));
  v_status text := lower(coalesce(nullif(btrim(p_status), ''), 'all'));
  v_event text := coalesce(nullif(btrim(p_event_slug), ''), 'all');
  v_university text := coalesce(nullif(btrim(p_university), ''), 'all');
  v_entry text := lower(coalesce(nullif(btrim(p_entry), ''), 'all'));
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 200));
  v_offset integer;
  v_sort_col text;
  v_sort_dir text;
  v_order text;
  v_digits text;
  v_team_ref text;
  v_person_ref text;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  if v_entry not in ('all', 'solo', 'team') then
    v_entry := 'all';
  end if;

  -- "t1", "T-1" and "T-001" all resolve to the stored T-001 form. An
  -- unprefixed number is ambiguous, so it is tried as both a team and a person.
  if v_search ~* '^[tp]\s*-?\s*[0-9]{1,4}$' then
    v_digits := lpad((regexp_replace(v_search, '[^0-9]', '', 'g'))::integer::text, 3, '0');
    if v_search ~* '^t' then
      v_team_ref := 'T-' || v_digits;
    else
      v_person_ref := 'P-' || v_digits;
    end if;
  elsif v_search ~ '^[0-9]{1,4}$' then
    v_digits := lpad(v_search::integer::text, 3, '0');
    v_team_ref := 'T-' || v_digits;
    v_person_ref := 'P-' || v_digits;
  end if;

  v_offset := (v_page - 1) * v_limit;

  v_sort_col := case lower(coalesce(p_sort_by, 'created_at'))
    when 'full_name' then 'full_name'
    when 'university' then 'university'
    when 'status' then 'status'
    when 'event_name' then 'event_name'
    else 'created_at'
  end;
  v_sort_dir := case when lower(coalesce(p_sort_order, 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_order := format('e.%I %s nulls last, e.id %s', v_sort_col, v_sort_dir, v_sort_dir);

  execute format($query$
    with team_matches as (
      -- Searching a member's name should still surface the team's one entry.
      select distinct m.team_id
      from public.registrations m
      where m.deleted_at is null
        and m.team_id is not null
        and $5 <> ''
        and (
          m.full_name ilike '%%' || $5 || '%%'
          or m.user_email ilike '%%' || $5 || '%%'
          or coalesce(m.reference, '') ilike '%%' || $5 || '%%'
        )
    ),
    base as (
      select
        r.*,
        t.reference as team_reference,
        t.leader_registration_id as team_leader_registration_id,
        case
          when r.team_id is null then 1
          else (
            select count(*)::integer
            from public.registrations m
            where m.team_id = r.team_id
              and m.deleted_at is null
          )
        end as team_member_count,
        a.full_name as reviewer_name,
        a.referral_code as reviewer_referral
      from public.registrations r
      left join public.teams t
        on t.id = r.team_id and t.deleted_at is null
      left join public.ambassadors a
        on a.id = r.ambassador_reviewed_by
      where r.deleted_at is null
        and ($1 = 'all' or r.status = $1)
        and ($2 = 'all' or r.event_slug = $2)
        and ($3 = 'all' or btrim(coalesce(r.university, '')) = $3)
        and (
          $4 = 'all'
          or ($4 = 'solo' and r.team_id is null)
          or ($4 = 'team' and r.team_id is not null)
        )
        and (
          $5 = ''
          or r.full_name ilike '%%' || $5 || '%%'
          or r.user_email ilike '%%' || $5 || '%%'
          or coalesce(r.university, '') ilike '%%' || $5 || '%%'
          or coalesce(r.roll_number, '') ilike '%%' || $5 || '%%'
          or coalesce(r.cnic, '') ilike '%%' || $5 || '%%'
          or coalesce(r.event_name, '') ilike '%%' || $5 || '%%'
          or coalesce(r.reference, '') ilike '%%' || $5 || '%%'
          or coalesce(t.reference, '') ilike '%%' || $5 || '%%'
          or coalesce(t.leader_email, '') ilike '%%' || $5 || '%%'
          or ($9 is not null and t.reference = $9)
          or ($10 is not null and r.reference = $10)
          or r.team_id in (select team_id from team_matches)
        )
    ),
    entries as (
      -- One row per entry: a solo registration, or the best available team
      -- representative (leader flag first, then the team's stored leader id).
      select distinct on (
        case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end
      ) *
      from base
      order by
        case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end,
        (is_leader is true) desc,
        (id = team_leader_registration_id) desc,
        created_at,
        id
    ),
    entry_total as (
      select count(*)::bigint as total from entries
    ),
    participant_total as (
      select count(*)::bigint as total from base
    ),
    paged as (
      select
        e.*,
        row_number() over (order by %s) as row_num
      from entries e
      order by %s
      limit $6 offset $7
    )
    select jsonb_build_object(
      'items', coalesce(
        (select jsonb_agg(
          to_jsonb(p) - 'row_num' - 'team_leader_registration_id'
          order by p.row_num
        ) from paged p),
        '[]'::jsonb
      ),
      'total_entries', (select total from entry_total),
      'total_participants', (select total from participant_total),
      'page', $8,
      'limit', $6,
      'total_pages', greatest(1, ceil((select total from entry_total)::numeric / $6)::integer)
    )
  $query$, v_order, v_order)
  into v_result
  using v_status, v_event, v_university, v_entry, v_search, v_limit, v_offset, v_page,
        v_team_ref, v_person_ref;

  return v_result;
end;
$$;

revoke all on function public.admin_list_registrations(text, text, text, text, text, text, text, integer, integer) from public;
grant execute on function public.admin_list_registrations(text, text, text, text, text, text, text, integer, integer) to authenticated;

-- ── Facets: full institution list + status counts ──────────────────────────
create or replace function public.admin_registration_facets()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  with base as (
    select
      r.id,
      r.team_id,
      r.status,
      btrim(coalesce(r.university, '')) as university,
      r.is_leader,
      t.leader_registration_id,
      r.created_at
    from public.registrations r
    left join public.teams t
      on t.id = r.team_id and t.deleted_at is null
    where r.deleted_at is null
  ),
  entries as (
    -- Match the list: one representative row per entry.
    select distinct on (
      case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end
    ) status, university
    from base
    order by
      case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end,
      (is_leader is true) desc,
      (id = leader_registration_id) desc,
      created_at,
      id
  ),
  universities as (
    select university, count(*)::bigint as entry_count
    from entries
    where university <> ''
    group by university
    order by university
  ),
  statuses as (
    select status, count(*)::bigint as entry_count
    from entries
    group by status
  )
  select jsonb_build_object(
    'universities', coalesce(
      (select jsonb_agg(
        jsonb_build_object('name', university, 'count', entry_count)
        order by university
      ) from universities),
      '[]'::jsonb
    ),
    'status_counts', coalesce(
      (select jsonb_object_agg(status, entry_count) from statuses),
      '{}'::jsonb
    ),
    'total_entries', (select count(*) from entries)
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_registration_facets() from public;
grant execute on function public.admin_registration_facets() to authenticated;

-- ── Atomic review: one registration ────────────────────────────────────────
-- Capacity check + status update + audit log in one transaction. The advisory
-- lock serialises approvals for the same event so two admins cannot take the
-- last seats at the same time.
create or replace function public.admin_review_registration(
  p_id uuid,
  p_status text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_email text;
  v_reg public.registrations%rowtype;
  v_requested text := lower(coalesce(nullif(btrim(p_status), ''), ''));
  v_final text;
  v_note text := nullif(btrim(coalesce(p_notes, '')), '');
  v_capacity integer;
  v_approved bigint;
  v_auto boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  v_final := v_requested;

  if v_final not in ('approved', 'rejected', 'waitlisted') then
    raise exception 'Status must be approved, rejected or waitlisted.' using errcode = '22023';
  end if;

  select email into v_admin_email
  from public.admin_profiles
  where id = auth.uid();

  select * into v_reg
  from public.registrations
  where id = p_id and deleted_at is null
  for update;

  if not found then
    raise exception 'Registration not found.' using errcode = 'P0002';
  end if;

  -- Team rows normally go through admin_review_team. This function still
  -- supports a single member so a newly added member can be reviewed alone.
  if v_final = 'approved' and v_reg.event_slug is not null then
    perform pg_advisory_xact_lock(hashtext('cite-capacity:' || v_reg.event_slug)::bigint);

    select capacity into v_capacity
    from public.event_tracks
    where slug = v_reg.event_slug and deleted_at is null;

    if v_capacity is not null then
      select count(*) into v_approved
      from public.registrations
      where event_slug = v_reg.event_slug
        and status = 'approved'
        and deleted_at is null
        and id <> v_reg.id;

      if v_approved >= v_capacity then
        v_final := 'waitlisted';
        v_auto := true;
        v_note := concat_ws(
          E'\n',
          v_note,
          format('[Auto-waitlisted: Event reached maximum capacity (%s)]', v_capacity)
        );
      end if;
    end if;
  end if;

  update public.registrations
  set
    status = v_final,
    notes = case when v_note is not null then v_note else notes end,
    updated_at = now()
  where id = v_reg.id
  returning status, notes into v_final, v_note;

  -- A legacy event trigger may have moved an approved row to the waitlist.
  if v_final = 'waitlisted' and v_requested = 'approved' then
    v_auto := true;
  end if;

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    coalesce(v_admin_email, 'admin@cite.org'),
    'UPDATE_REGISTRATION_STATUS',
    'registration',
    v_reg.id::text,
    jsonb_build_object(
      'newStatus', v_final,
      'requestedStatus', v_requested,
      'notes', v_note,
      'autoWaitlisted', v_auto
    )
  );

  return jsonb_build_object(
    'id', v_reg.id,
    'status', v_final,
    'auto_waitlisted', v_auto,
    'notes', v_note
  );
end;
$$;

revoke all on function public.admin_review_registration(uuid, text, text) from public;
grant execute on function public.admin_review_registration(uuid, text, text) to authenticated;

-- ── Atomic review: whole team ──────────────────────────────────────────────
create or replace function public.admin_review_team(
  p_team_id uuid,
  p_status text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_email text;
  v_team public.teams%rowtype;
  v_requested text := lower(coalesce(nullif(btrim(p_status), ''), ''));
  v_final text;
  v_note text := nullif(btrim(coalesce(p_notes, '')), '');
  v_capacity integer;
  v_approved bigint;
  v_members integer;
  v_lead_id uuid;
  v_auto boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  v_final := v_requested;

  if v_final not in ('approved', 'rejected', 'waitlisted') then
    raise exception 'Status must be approved, rejected or waitlisted.' using errcode = '22023';
  end if;

  select email into v_admin_email
  from public.admin_profiles
  where id = auth.uid();

  select * into v_team
  from public.teams
  where id = p_team_id and deleted_at is null
  for update;

  if not found then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;

  select count(*) into v_members
  from public.registrations
  where team_id = p_team_id and deleted_at is null;

  v_members := greatest(v_members, 1);

  if v_final = 'approved' and v_team.event_slug is not null then
    perform pg_advisory_xact_lock(hashtext('cite-capacity:' || v_team.event_slug)::bigint);

    select capacity into v_capacity
    from public.event_tracks
    where slug = v_team.event_slug and deleted_at is null;

    if v_capacity is not null then
      select count(*) into v_approved
      from public.registrations
      where event_slug = v_team.event_slug
        and status = 'approved'
        and deleted_at is null
        and (team_id is null or team_id <> p_team_id);

      if v_approved + v_members > v_capacity then
        v_final := 'waitlisted';
        v_auto := true;
        v_note := concat_ws(
          E'\n',
          v_note,
          format('[Auto-waitlisted: Event reached maximum capacity (%s)]', v_capacity)
        );
      end if;
    end if;
  end if;

  update public.teams
  set
    status = v_final,
    member_count = v_members,
    notes = case when v_note is not null then v_note else notes end,
    updated_at = now()
  where id = p_team_id;

  update public.registrations
  set status = v_final, updated_at = now()
  where team_id = p_team_id and deleted_at is null;

  select id into v_lead_id
  from public.registrations
  where team_id = p_team_id and is_leader = true and deleted_at is null
  order by created_at
  limit 1;

  if v_lead_id is null then
    select id into v_lead_id
    from public.registrations
    where team_id = p_team_id and deleted_at is null
    order by created_at
    limit 1;
  end if;

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    coalesce(v_admin_email, 'admin@cite.org'),
    'UPDATE_TEAM_STATUS',
    'team',
    p_team_id::text,
    jsonb_build_object(
      'status', v_final,
      'requestedStatus', v_requested,
      'memberCount', v_members,
      'autoWaitlisted', v_auto
    )
  );

  return jsonb_build_object(
    'team_id', p_team_id,
    'status', v_final,
    'member_count', v_members,
    'lead_registration_id', v_lead_id,
    'auto_waitlisted', v_auto,
    'notes', v_note
  );
end;
$$;

revoke all on function public.admin_review_team(uuid, text, text) from public;
grant execute on function public.admin_review_team(uuid, text, text) to authenticated;

-- ── Bulk review: expands team leads to every member ─────────────────────────
create or replace function public.admin_bulk_review_registrations(
  p_ids uuid[],
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_email text;
  v_final text := lower(coalesce(nullif(btrim(p_status), ''), ''));
  v_id uuid;
  v_team_id uuid;
  v_is_leader boolean;
  v_seen_teams uuid[] := '{}';
  v_result jsonb;
  v_teams integer := 0;
  v_solos integer := 0;
  v_members integer := 0;
  v_approved integer := 0;
  v_waitlisted integer := 0;
  v_rejected integer := 0;
  v_skipped integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  if v_final not in ('approved', 'rejected', 'waitlisted') then
    raise exception 'Status must be approved, rejected or waitlisted.' using errcode = '22023';
  end if;

  select email into v_admin_email
  from public.admin_profiles
  where id = auth.uid();

  if p_ids is null or cardinality(p_ids) = 0 then
    return jsonb_build_object(
      'requested', 0,
      'teams', 0,
      'solos', 0,
      'members', 0,
      'approved', 0,
      'waitlisted', 0,
      'rejected', 0,
      'skipped', 0
    );
  end if;

  for v_id in select distinct unnest(p_ids)
  loop
    select team_id, is_leader
    into v_team_id, v_is_leader
    from public.registrations
    where id = v_id and deleted_at is null;

    if not found then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    if v_team_id is not null then
      -- Only a team lead can move a whole team. Duplicate leads in the same
      -- selection are ignored.
      if not coalesce(v_is_leader, false) or v_team_id = any(v_seen_teams) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      v_seen_teams := array_append(v_seen_teams, v_team_id);
      v_result := public.admin_review_team(v_team_id, v_final, null);
      v_teams := v_teams + 1;
      v_members := v_members + coalesce((v_result->>'member_count')::integer, 0);
    else
      v_result := public.admin_review_registration(v_id, v_final, null);
      v_solos := v_solos + 1;
    end if;

    if v_result->>'status' = 'approved' then
      v_approved := v_approved + 1;
    elsif v_result->>'status' = 'waitlisted' then
      v_waitlisted := v_waitlisted + 1;
    elsif v_result->>'status' = 'rejected' then
      v_rejected := v_rejected + 1;
    end if;
  end loop;

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    coalesce(v_admin_email, 'admin@cite.org'),
    'BULK_UPDATE_REGISTRATIONS',
    'registration',
    'bulk',
    jsonb_build_object(
      'requested', cardinality(p_ids),
      'teams', v_teams,
      'solos', v_solos,
      'members', v_members,
      'approved', v_approved,
      'waitlisted', v_waitlisted,
      'rejected', v_rejected,
      'skipped', v_skipped
    )
  );

  return jsonb_build_object(
    'requested', cardinality(p_ids),
    'teams', v_teams,
    'solos', v_solos,
    'members', v_members,
    'approved', v_approved,
    'waitlisted', v_waitlisted,
    'rejected', v_rejected,
    'skipped', v_skipped
  );
end;
$$;

revoke all on function public.admin_bulk_review_registrations(uuid[], text) from public;
grant execute on function public.admin_bulk_review_registrations(uuid[], text) to authenticated;

-- ── Admin endorsement queue count (see supabase/two-stage-approval.sql) ─────
CREATE OR REPLACE FUNCTION public.admin_endorsed_count()
RETURNS BIGINT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT count(*)
    FROM public.registrations r
    WHERE r.deleted_at IS NULL
      AND r.status = 'endorsed'
      AND (r.team_id IS NULL OR r.is_leader = TRUE)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_endorsed_count() FROM public;
GRANT EXECUTE ON FUNCTION public.admin_endorsed_count() TO authenticated;

-- ── Ambassador team review (see supabase/teams-review.sql) ─────────────────
CREATE OR REPLACE FUNCTION public.ambassador_review_team(p_team_id UUID, p_decision TEXT)
RETURNS TABLE (id UUID, status TEXT, ambassador_reviewed_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team public.teams%rowtype;
  v_decision TEXT := lower(btrim(coalesce(p_decision, '')));
  v_capacity INTEGER;
  v_taken INTEGER;
  v_size INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to review teams.' USING ERRCODE = '42501';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Review decision must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  SELECT a.* INTO v_amb
  FROM public.ambassadors a
  WHERE a.user_id = auth.uid() AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No approved ambassador profile is linked to this account.' USING ERRCODE = '42501';
  END IF;

  SELECT t.* INTO v_team
  FROM public.teams t
  WHERE t.id = p_team_id
    AND t.deleted_at IS NULL
    AND upper(t.referral_code) = upper(v_amb.referral_code)
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That team is not linked to your referral code.' USING ERRCODE = '42501';
  END IF;

  IF v_team.status NOT IN ('pending') THEN
    RAISE EXCEPTION 'This team has already been reviewed.' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_size
  FROM public.registrations r
  WHERE r.team_id = v_team.id AND r.deleted_at IS NULL;

  -- Team approval must respect the track capacity.
  IF v_decision = 'approved' THEN
    SELECT t.capacity INTO v_capacity
    FROM public.event_tracks t
    WHERE t.slug = v_team.event_slug AND t.deleted_at IS NULL;

    IF v_capacity IS NOT NULL THEN
      SELECT count(*) INTO v_taken
      FROM public.registrations r
      WHERE r.event_slug = v_team.event_slug
        AND r.status = 'approved'
        AND r.deleted_at IS NULL;

      IF v_taken + v_size > v_capacity THEN
        v_decision := 'waitlisted';
      END IF;
    END IF;
  END IF;

  UPDATE public.teams t
  SET status = v_decision,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = now(),
      updated_at = now()
  WHERE t.id = v_team.id;

  UPDATE public.registrations r
  SET status = v_decision,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = now(),
      updated_at = now()
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL
    AND r.status = 'pending';

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_REVIEW_TEAM',
    'team',
    v_team.id::text,
    jsonb_build_object(
      'decision', v_decision,
      'team', v_team.name,
      'event', v_team.event_slug,
      'members', v_size,
      'ambassador', v_amb.full_name,
      'ambassador_code', v_amb.referral_code
    )
  );

  RETURN QUERY
  SELECT t.id, t.status, t.ambassador_reviewed_at
  FROM public.teams t
  WHERE t.id = v_team.id;
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_review_team(UUID, TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_review_team(UUID, TEXT) TO authenticated;

notify pgrst, 'reload schema';
