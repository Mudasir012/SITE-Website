-- CITE 2026 — Finance & Team Management Transactional RPCs
-- Run once in Supabase -> SQL Editor after finance-workflow.sql. Safe to re-run.
--
-- Security model:
--   All functions below are SECURITY DEFINER with fixed search_path = public,
--   revoked from public/anon/authenticated, and granted ONLY to service_role.
--   The Express backend authenticates the caller (approved ambassador or admin),
--   derives identity from auth.uid(), and invokes these RPCs via supabaseAdmin.

-- ── 1. Internal helper: validate & normalize Pakistani phone / CNIC / email ─
CREATE OR REPLACE FUNCTION public._finance_validate_person(p_member JSONB)
RETURNS TABLE (
  full_name TEXT,
  user_email TEXT,
  phone TEXT,
  cnic TEXT
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_name  TEXT := btrim(coalesce(p_member->>'full_name', p_member->>'fullName', ''));
  v_email TEXT := lower(btrim(coalesce(p_member->>'email', p_member->>'user_email', '')));
  v_phone TEXT := regexp_replace(coalesce(p_member->>'phone', ''), '\D', '', 'g');
  v_cnic  TEXT := regexp_replace(coalesce(p_member->>'cnic', ''), '\D', '', 'g');
BEGIN
  IF length(v_name) < 3 THEN
    RAISE EXCEPTION 'Enter a full name (at least 3 characters).' USING ERRCODE = '22023';
  END IF;

  IF v_name ~ '[0-9]' THEN
    RAISE EXCEPTION 'Full name cannot contain numbers.' USING ERRCODE = '22023';
  END IF;

  IF v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;

  IF length(v_phone) = 14 AND v_phone LIKE '0092%' THEN
    v_phone := '0' || right(v_phone, 10);
  ELSIF length(v_phone) = 12 AND v_phone LIKE '92%' THEN
    v_phone := '0' || right(v_phone, 10);
  END IF;

  IF v_phone !~ '^03[0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a valid Pakistani mobile number (03XX-XXXXXXX).' USING ERRCODE = '22023';
  END IF;

  IF length(v_cnic) <> 13 THEN
    RAISE EXCEPTION 'Enter a valid 13-digit CNIC number.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY SELECT v_name, v_email, v_phone, v_cnic;
END;
$$;

REVOKE ALL ON FUNCTION public._finance_validate_person(JSONB) FROM public;
GRANT EXECUTE ON FUNCTION public._finance_validate_person(JSONB) TO service_role;

-- ── 2. Ambassador: read all owned teams + members + finance state ───────────
CREATE OR REPLACE FUNCTION public.get_ambassador_finance_teams(p_ambassador_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_mgmt_open BOOLEAN;
  v_teams JSONB;
BEGIN
  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id
    AND a.status = 'approved'
    AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(s.team_management_open, FALSE) INTO v_team_mgmt_open
  FROM public.site_settings s
  WHERE s.id = 1;

  SELECT coalesce(jsonb_agg(team_obj ORDER BY created_at DESC), '[]'::jsonb)
  INTO v_teams
  FROM (
    SELECT
      t.created_at,
      jsonb_build_object(
        'id', t.id,
        'reference', t.reference,
        'event_slug', t.event_slug,
        'event_name', coalesce(cfg.title, t.event_slug, 'CITE 2026 Event'),
        'university', t.university,
        'status', t.status,
        'leader_email', t.leader_email,
        'created_at', t.created_at,
        'ambassador_reviewed_at', t.ambassador_reviewed_at,
        'track', jsonb_build_object(
          'slug', cfg.slug,
          'title', cfg.title,
          'kind', cfg.kind,
          'is_billable', cfg.is_billable,
          'fee_amount_pkr', cfg.fee_amount_pkr,
          'fee_resolution_status', cfg.fee_resolution_status,
          'fee_resolution_note', cfg.fee_resolution_note,
          'min_team_size', cfg.min_team_size,
          'max_team_size', cfg.max_team_size,
          'capacity', cfg.capacity
        ),
        'members', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', r.id,
              'reference', r.reference,
              'full_name', r.full_name,
              'user_email', r.user_email,
              'phone', r.phone,
              'cnic', r.cnic,
              'is_leader', r.is_leader,
              'status', r.status,
              'ambassador_reviewed_at', r.ambassador_reviewed_at,
              'created_at', r.created_at
            )
            ORDER BY r.is_leader DESC, r.created_at ASC
          )
          FROM public.registrations r
          WHERE r.team_id = t.id
            AND r.deleted_at IS NULL
        ), '[]'::jsonb),
        'counts', (
          SELECT jsonb_build_object(
            'active_total', count(*) FILTER (WHERE r.status <> 'rejected'),
            'approved', count(*) FILTER (WHERE r.status = 'approved'),
            'pending', count(*) FILTER (WHERE r.status = 'pending'),
            'endorsed', count(*) FILTER (WHERE r.status = 'endorsed'),
            'waitlisted', count(*) FILTER (WHERE r.status = 'waitlisted'),
            'rejected', count(*) FILTER (WHERE r.status = 'rejected')
          )
          FROM public.registrations r
          WHERE r.team_id = t.id
            AND r.deleted_at IS NULL
        ),
        'finance_account', coalesce((
          SELECT jsonb_build_object(
            'team_id', tfa.team_id,
            'ambassador_id', tfa.ambassador_id,
            'current_revision_id', tfa.current_revision_id,
            'acknowledged_revision_id', tfa.acknowledged_revision_id,
            'finance_status', tfa.finance_status,
            'current_liability_pkr', tfa.current_liability_pkr,
            'total_approved_paid_pkr', tfa.total_approved_paid_pkr,
            'outstanding_balance_pkr', tfa.outstanding_balance_pkr,
            'overpaid_credit_pkr', tfa.overpaid_credit_pkr,
            'has_unacknowledged_changes', tfa.has_unacknowledged_changes,
            'updated_at', tfa.updated_at
          )
          FROM public.team_finance_accounts tfa
          WHERE tfa.team_id = t.id
        ), jsonb_build_object(
          'team_id', t.id,
          'ambassador_id', v_amb.id,
          'current_revision_id', NULL,
          'acknowledged_revision_id', NULL,
          'finance_status', 'draft',
          'current_liability_pkr', 0,
          'total_approved_paid_pkr', 0,
          'outstanding_balance_pkr', 0,
          'overpaid_credit_pkr', 0,
          'has_unacknowledged_changes', FALSE,
          'updated_at', t.updated_at
        )),
        'revisions', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', tr.id,
              'revision_number', tr.revision_number,
              'eligible_member_count', tr.eligible_member_count,
              'unit_fee_pkr', tr.unit_fee_pkr,
              'computed_liability_pkr', tr.computed_liability_pkr,
              'status', tr.status,
              'submitted_at', tr.submitted_at,
              'acknowledged_at', tr.acknowledged_at,
              'notes', tr.notes,
              'roster_snapshot', tr.roster_snapshot
            )
            ORDER BY tr.revision_number DESC
          )
          FROM public.team_revisions tr
          WHERE tr.team_id = t.id
        ), '[]'::jsonb),
        'invoices', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', fi.id,
              'invoice_number', fi.invoice_number,
              'revision_id', fi.revision_id,
              'event_slug', fi.event_slug,
              'event_title', fi.event_title,
              'member_count_snapshot', fi.member_count_snapshot,
              'unit_fee_pkr_snapshot', fi.unit_fee_pkr_snapshot,
              'total_liability_snapshot_pkr', fi.total_liability_snapshot_pkr,
              'prior_approved_paid_pkr', fi.prior_approved_paid_pkr,
              'amount_due_pkr', fi.amount_due_pkr,
              'status', fi.status,
              'issued_at', fi.issued_at,
              'paid_at', fi.paid_at,
              'voided_at', fi.voided_at,
              'void_reason', fi.void_reason
            )
            ORDER BY fi.issued_at DESC
          )
          FROM public.finance_invoices fi
          WHERE fi.team_id = t.id
        ), '[]'::jsonb),
        'payments', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', fp.id,
              'invoice_id', fp.invoice_id,
              'amount_pkr', fp.amount_pkr,
              'payment_method', fp.payment_method,
              'transaction_reference', fp.transaction_reference,
              'paid_on', fp.paid_on,
              'payer_name', fp.payer_name,
              'notes', fp.notes,
              'receipt_filename', fp.receipt_filename,
              'receipt_mime_type', fp.receipt_mime_type,
              'receipt_size_bytes', fp.receipt_size_bytes,
              'status', fp.status,
              'submitted_at', fp.submitted_at,
              'reviewed_at', fp.reviewed_at,
              'rejection_reason', fp.rejection_reason
            )
            ORDER BY fp.submitted_at DESC
          )
          FROM public.finance_payments fp
          WHERE fp.team_id = t.id
        ), '[]'::jsonb)
      ) AS team_obj
    FROM public.teams t
    LEFT JOIN LATERAL public.resolve_track_finance_config(t.event_slug) cfg ON TRUE
    WHERE t.deleted_at IS NULL
      AND upper(t.referral_code) = upper(v_amb.referral_code)
      AND coalesce(cfg.kind, 'competition') = 'competition'
  ) sub;

  RETURN jsonb_build_object(
    'team_management_open', coalesce(v_team_mgmt_open, FALSE),
    'ambassador', jsonb_build_object(
      'id', v_amb.id,
      'full_name', v_amb.full_name,
      'email', v_amb.email,
      'university', v_amb.university,
      'referral_code', v_amb.referral_code
    ),
    'teams', v_teams
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ambassador_finance_teams(UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.get_ambassador_finance_teams(UUID) TO service_role;

-- ── 3. Ambassador: add a member to an existing owned team ──────────────────
-- Newly added members ALWAYS start with status = 'pending' and must pass the
-- existing ambassador endorsement + admin approval workflow before billing.
CREATE OR REPLACE FUNCTION public.ambassador_add_team_member(
  p_ambassador_id UUID,
  p_team_id UUID,
  p_member JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_account public.team_finance_accounts%rowtype;
  v_track RECORD;
  v_person RECORD;
  v_active_count INTEGER;
  v_new_id UUID;
  v_new_ref TEXT;
BEGIN
  IF NOT coalesce((SELECT s.team_management_open FROM public.site_settings s WHERE s.id = 1), FALSE) THEN
    RAISE EXCEPTION 'Team management is currently closed by the administrator.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = p_team_id AND t.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR upper(coalesce(v_team.referral_code, '')) <> upper(v_amb.referral_code) THEN
    RAISE EXCEPTION 'That team is not linked to your ambassador account.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_track
  FROM public.resolve_track_finance_config(v_team.event_slug);

  IF NOT FOUND OR v_track.kind <> 'competition' THEN
    RAISE EXCEPTION 'Team management is not available for non-competition events.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.team_finance_accounts (team_id, ambassador_id)
  VALUES (v_team.id, v_amb.id)
  ON CONFLICT (team_id) DO NOTHING;

  SELECT * INTO v_account
  FROM public.team_finance_accounts
  WHERE team_id = v_team.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.finance_payments fp
    WHERE fp.team_id = v_team.id AND fp.status = 'pending_review'
  ) THEN
    RAISE EXCEPTION 'Cannot edit team while a payment receipt is pending admin review.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_person FROM public._finance_validate_person(p_member);

  IF EXISTS (
    SELECT 1 FROM public.registrations r
    WHERE lower(r.user_email) = v_person.user_email
      AND r.event_slug = v_team.event_slug
      AND r.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This email address is already registered for this event.' USING ERRCODE = '23505';
  END IF;

  SELECT count(*)::INTEGER INTO v_active_count
  FROM public.registrations r
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL
    AND r.status <> 'rejected';

  IF v_track.max_team_size IS NOT NULL AND v_active_count + 1 > v_track.max_team_size THEN
    RAISE EXCEPTION 'This event allows at most % team members.', v_track.max_team_size USING ERRCODE = '22023';
  END IF;

  -- Scoped transaction-local signal checked by enforce_registration_window().
  PERFORM set_config('cite.team_management_insert', 'on', TRUE);

  INSERT INTO public.registrations (
    full_name, user_email, phone, cnic, university, roll_number,
    event_slug, event_name, referral_code, status, team_id, is_leader
  ) VALUES (
    v_person.full_name,
    v_person.user_email,
    v_person.phone,
    v_person.cnic,
    v_team.university,
    NULL,
    v_team.event_slug,
    left(coalesce(v_track.title, v_team.event_slug), 160),
    v_team.referral_code,
    'pending',
    v_team.id,
    FALSE
  )
  RETURNING id, reference INTO v_new_id, v_new_ref;

  UPDATE public.teams
  SET member_count = v_active_count + 1,
      updated_at = NOW()
  WHERE id = v_team.id;

  IF v_account.acknowledged_revision_id IS NOT NULL OR v_account.finance_status <> 'draft' THEN
    UPDATE public.team_finance_accounts
    SET has_unacknowledged_changes = TRUE,
        updated_at = NOW()
    WHERE team_id = v_team.id;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_ADD_TEAM_MEMBER',
    'team_finance',
    v_team.id::text,
    jsonb_build_object(
      'team_reference', v_team.reference,
      'member_id', v_new_id,
      'member_reference', v_new_ref,
      'member_email', v_person.user_email,
      'member_status', 'pending'
    )
  );

  RETURN jsonb_build_object(
    'id', v_new_id,
    'reference', v_new_ref,
    'team_id', v_team.id,
    'full_name', v_person.full_name,
    'user_email', v_person.user_email,
    'phone', v_person.phone,
    'cnic', v_person.cnic,
    'is_leader', FALSE,
    'status', 'pending'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_add_team_member(UUID, UUID, JSONB) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_add_team_member(UUID, UUID, JSONB) TO service_role;

-- ── 4. Ambassador: update an existing team member's contact/profile details ─
CREATE OR REPLACE FUNCTION public.ambassador_update_team_member(
  p_ambassador_id UUID,
  p_team_id UUID,
  p_member_id UUID,
  p_member JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_account public.team_finance_accounts%rowtype;
  v_member public.registrations%rowtype;
  v_track RECORD;
  v_person RECORD;
BEGIN
  IF NOT coalesce((SELECT s.team_management_open FROM public.site_settings s WHERE s.id = 1), FALSE) THEN
    RAISE EXCEPTION 'Team management is currently closed by the administrator.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = p_team_id AND t.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR upper(coalesce(v_team.referral_code, '')) <> upper(v_amb.referral_code) THEN
    RAISE EXCEPTION 'That team is not linked to your ambassador account.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_track
  FROM public.resolve_track_finance_config(v_team.event_slug);

  IF NOT FOUND OR v_track.kind <> 'competition' THEN
    RAISE EXCEPTION 'Team management is not available for non-competition events.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.team_finance_accounts (team_id, ambassador_id)
  VALUES (v_team.id, v_amb.id)
  ON CONFLICT (team_id) DO NOTHING;

  SELECT * INTO v_account
  FROM public.team_finance_accounts
  WHERE team_id = v_team.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.finance_payments fp
    WHERE fp.team_id = v_team.id AND fp.status = 'pending_review'
  ) THEN
    RAISE EXCEPTION 'Cannot edit team while a payment receipt is pending admin review.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_member
  FROM public.registrations r
  WHERE r.id = p_member_id
    AND r.team_id = v_team.id
    AND r.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team member not found.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_person FROM public._finance_validate_person(p_member);

  IF EXISTS (
    SELECT 1 FROM public.registrations r
    WHERE lower(r.user_email) = v_person.user_email
      AND r.event_slug = v_team.event_slug
      AND r.deleted_at IS NULL
      AND r.id <> v_member.id
  ) THEN
    RAISE EXCEPTION 'Another registration in this event already uses that email address.' USING ERRCODE = '23505';
  END IF;

  UPDATE public.registrations
  SET full_name = v_person.full_name,
      user_email = v_person.user_email,
      phone = v_person.phone,
      cnic = v_person.cnic,
      updated_at = NOW()
  WHERE id = v_member.id;

  IF v_member.is_leader THEN
    UPDATE public.teams
    SET leader_email = v_person.user_email,
        updated_at = NOW()
    WHERE id = v_team.id;
  END IF;

  IF v_account.acknowledged_revision_id IS NOT NULL OR v_account.finance_status <> 'draft' THEN
    UPDATE public.team_finance_accounts
    SET has_unacknowledged_changes = TRUE,
        updated_at = NOW()
    WHERE team_id = v_team.id;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_UPDATE_TEAM_MEMBER',
    'team_finance',
    v_team.id::text,
    jsonb_build_object(
      'team_reference', v_team.reference,
      'member_id', v_member.id,
      'member_reference', v_member.reference,
      'is_leader', v_member.is_leader,
      'updated_email', v_person.user_email
    )
  );

  RETURN jsonb_build_object(
    'id', v_member.id,
    'reference', v_member.reference,
    'team_id', v_team.id,
    'full_name', v_person.full_name,
    'user_email', v_person.user_email,
    'phone', v_person.phone,
    'cnic', v_person.cnic,
    'is_leader', v_member.is_leader,
    'status', v_member.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_update_team_member(UUID, UUID, UUID, JSONB) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_update_team_member(UUID, UUID, UUID, JSONB) TO service_role;

-- ── 5. Ambassador: soft-delete a non-leader member ─────────────────────────
-- Leader removal/replacement is blocked. Fixed-size teams (e.g. 2-2, 3-3)
-- can remove a non-leader dropout and add a replacement before submission.
CREATE OR REPLACE FUNCTION public.ambassador_remove_team_member(
  p_ambassador_id UUID,
  p_team_id UUID,
  p_member_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_account public.team_finance_accounts%rowtype;
  v_member public.registrations%rowtype;
  v_track RECORD;
  v_active_count INTEGER;
BEGIN
  IF NOT coalesce((SELECT s.team_management_open FROM public.site_settings s WHERE s.id = 1), FALSE) THEN
    RAISE EXCEPTION 'Team management is currently closed by the administrator.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = p_team_id AND t.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR upper(coalesce(v_team.referral_code, '')) <> upper(v_amb.referral_code) THEN
    RAISE EXCEPTION 'That team is not linked to your ambassador account.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_track
  FROM public.resolve_track_finance_config(v_team.event_slug);

  IF NOT FOUND OR v_track.kind <> 'competition' THEN
    RAISE EXCEPTION 'Team management is not available for non-competition events.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.team_finance_accounts (team_id, ambassador_id)
  VALUES (v_team.id, v_amb.id)
  ON CONFLICT (team_id) DO NOTHING;

  SELECT * INTO v_account
  FROM public.team_finance_accounts
  WHERE team_id = v_team.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.finance_payments fp
    WHERE fp.team_id = v_team.id AND fp.status = 'pending_review'
  ) THEN
    RAISE EXCEPTION 'Cannot edit team while a payment receipt is pending admin review.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_member
  FROM public.registrations r
  WHERE r.id = p_member_id
    AND r.team_id = v_team.id
    AND r.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team member not found.' USING ERRCODE = '22023';
  END IF;

  IF v_member.is_leader THEN
    RAISE EXCEPTION 'The team leader cannot be removed.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.registrations
  SET deleted_at = NOW(),
      updated_at = NOW()
  WHERE id = v_member.id;

  SELECT count(*)::INTEGER INTO v_active_count
  FROM public.registrations r
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL
    AND r.status <> 'rejected';

  UPDATE public.teams
  SET member_count = greatest(v_active_count, 1),
      updated_at = NOW()
  WHERE id = v_team.id;

  IF v_account.acknowledged_revision_id IS NOT NULL OR v_account.finance_status <> 'draft' THEN
    UPDATE public.team_finance_accounts
    SET has_unacknowledged_changes = TRUE,
        updated_at = NOW()
    WHERE team_id = v_team.id;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_REMOVE_TEAM_MEMBER',
    'team_finance',
    v_team.id::text,
    jsonb_build_object(
      'team_reference', v_team.reference,
      'member_id', v_member.id,
      'member_reference', v_member.reference,
      'member_email', v_member.user_email,
      'active_count_after', v_active_count
    )
  );

  RETURN jsonb_build_object(
    'removed_member_id', v_member.id,
    'team_id', v_team.id,
    'active_count', v_active_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_remove_team_member(UUID, UUID, UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_remove_team_member(UUID, UUID, UUID) TO service_role;

-- ── 6. Ambassador: endorse or reject a newly added pending member ──────────
-- Preserves two-stage approval: ambassador can only move pending -> endorsed
-- or rejected; admin approval is still required before the member is billable.
CREATE OR REPLACE FUNCTION public.ambassador_review_team_member(
  p_ambassador_id UUID,
  p_team_id UUID,
  p_member_id UUID,
  p_decision TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_member public.registrations%rowtype;
  v_decision TEXT := lower(btrim(coalesce(p_decision, '')));
  v_target TEXT;
  v_active_count INTEGER;
BEGIN
  IF v_decision NOT IN ('approved', 'endorsed', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved/endorsed or rejected.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = p_team_id AND t.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR upper(coalesce(v_team.referral_code, '')) <> upper(v_amb.referral_code) THEN
    RAISE EXCEPTION 'That team is not linked to your ambassador account.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_member
  FROM public.registrations r
  WHERE r.id = p_member_id
    AND r.team_id = v_team.id
    AND r.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team member not found.' USING ERRCODE = '22023';
  END IF;

  IF v_member.status NOT IN ('pending', 'endorsed') THEN
    RAISE EXCEPTION 'This member has already been decided by an administrator.' USING ERRCODE = '22023';
  END IF;

  v_target := CASE WHEN v_decision = 'rejected' THEN 'rejected' ELSE 'endorsed' END;

  UPDATE public.registrations
  SET status = v_target,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = NOW(),
      updated_at = NOW()
  WHERE id = v_member.id;

  SELECT count(*)::INTEGER INTO v_active_count
  FROM public.registrations r
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL
    AND r.status <> 'rejected';

  UPDATE public.teams
  SET member_count = greatest(v_active_count, 1),
      updated_at = NOW()
  WHERE id = v_team.id;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_REVIEW_TEAM_MEMBER',
    'registration',
    v_member.id::text,
    jsonb_build_object(
      'team_id', v_team.id,
      'team_reference', v_team.reference,
      'previous_status', v_member.status,
      'resulting_status', v_target,
      'member_email', v_member.user_email
    )
  );

  RETURN jsonb_build_object(
    'id', v_member.id,
    'team_id', v_team.id,
    'status', v_target
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_review_team_member(UUID, UUID, UUID, TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_review_team_member(UUID, UUID, UUID, TEXT) TO service_role;

-- ── 7. Ambassador: submit immutable team roster revision for finance ───────
CREATE OR REPLACE FUNCTION public.ambassador_submit_team_for_finance(
  p_ambassador_id UUID,
  p_team_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_account public.team_finance_accounts%rowtype;
  v_track RECORD;
  v_awaiting_count INTEGER;
  v_eligible_count INTEGER;
  v_roster JSONB;
  v_next_rev INTEGER;
  v_rev_id UUID;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = p_team_id AND t.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR upper(coalesce(v_team.referral_code, '')) <> upper(v_amb.referral_code) THEN
    RAISE EXCEPTION 'That team is not linked to your ambassador account.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_track
  FROM public.resolve_track_finance_config(v_team.event_slug);

  IF NOT FOUND OR NOT v_track.is_billable THEN
    RAISE EXCEPTION 'This event is excluded from finance billing.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.team_finance_accounts (team_id, ambassador_id)
  VALUES (v_team.id, v_amb.id)
  ON CONFLICT (team_id) DO NOTHING;

  SELECT * INTO v_account
  FROM public.team_finance_accounts
  WHERE team_id = v_team.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.finance_payments fp
    WHERE fp.team_id = v_team.id AND fp.status = 'pending_review'
  ) THEN
    RAISE EXCEPTION 'Cannot submit a new team revision while a payment receipt is pending admin review.' USING ERRCODE = '22023';
  END IF;

  SELECT
    count(*) FILTER (WHERE r.status IN ('pending', 'endorsed'))::INTEGER,
    count(*) FILTER (WHERE r.status = 'approved')::INTEGER
  INTO v_awaiting_count, v_eligible_count
  FROM public.registrations r
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL;

  IF v_awaiting_count > 0 THEN
    RAISE EXCEPTION '% member(s) are still awaiting endorsement or admin approval. Only approved members are billable.', v_awaiting_count USING ERRCODE = '22023';
  END IF;

  IF v_eligible_count <= 0 THEN
    RAISE EXCEPTION 'No admin-approved eligible members are on this team yet.' USING ERRCODE = '22023';
  END IF;

  IF v_track.min_team_size IS NOT NULL AND v_eligible_count < v_track.min_team_size THEN
    RAISE EXCEPTION 'This event requires at least % approved members before submission (currently %).', v_track.min_team_size, v_eligible_count USING ERRCODE = '22023';
  END IF;

  IF v_track.max_team_size IS NOT NULL AND v_eligible_count > v_track.max_team_size THEN
    RAISE EXCEPTION 'This event allows at most % approved members (currently %).', v_track.max_team_size, v_eligible_count USING ERRCODE = '22023';
  END IF;

  -- Prevent duplicate identical submissions when an unacknowledged revision
  -- with the exact same approved member IDs is already waiting for admin.
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'reference', r.reference,
      'full_name', r.full_name,
      'user_email', r.user_email,
      'phone', r.phone,
      'cnic', r.cnic,
      'is_leader', r.is_leader,
      'status', r.status
    )
    ORDER BY r.is_leader DESC, r.created_at ASC
  ), '[]'::jsonb)
  INTO v_roster
  FROM public.registrations r
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL
    AND r.status = 'approved';

  IF EXISTS (
    SELECT 1 FROM public.team_revisions tr
    WHERE tr.team_id = v_team.id
      AND tr.status = 'submitted'
      AND tr.roster_snapshot = v_roster
  ) THEN
    RAISE EXCEPTION 'This exact team roster has already been submitted and is awaiting admin acknowledgement.' USING ERRCODE = '23505';
  END IF;

  -- Supersede any earlier unacknowledged submission (where roster has changed).
  UPDATE public.team_revisions
  SET status = 'superseded'
  WHERE team_id = v_team.id
    AND status = 'submitted';

  SELECT coalesce(max(tr.revision_number), 0) + 1 INTO v_next_rev
  FROM public.team_revisions tr
  WHERE tr.team_id = v_team.id;

  INSERT INTO public.team_revisions (
    team_id, revision_number, ambassador_id, event_slug, event_title,
    eligible_member_count, roster_snapshot, status, submitted_at
  ) VALUES (
    v_team.id,
    v_next_rev,
    v_amb.id,
    v_team.event_slug,
    coalesce(v_track.title, v_team.event_slug),
    v_eligible_count,
    v_roster,
    'submitted',
    v_now
  )
  RETURNING id INTO v_rev_id;

  UPDATE public.team_finance_accounts
  SET current_revision_id = v_rev_id,
      finance_status = 'submitted',
      has_unacknowledged_changes = FALSE,
      updated_at = v_now
  WHERE team_id = v_team.id;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_SUBMIT_TEAM_FINANCE',
    'team_finance',
    v_team.id::text,
    jsonb_build_object(
      'team_reference', v_team.reference,
      'revision_id', v_rev_id,
      'revision_number', v_next_rev,
      'eligible_member_count', v_eligible_count,
      'event_slug', v_team.event_slug
    )
  );

  RETURN jsonb_build_object(
    'revision_id', v_rev_id,
    'revision_number', v_next_rev,
    'team_id', v_team.id,
    'team_reference', v_team.reference,
    'eligible_member_count', v_eligible_count,
    'status', 'submitted',
    'submitted_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_submit_team_for_finance(UUID, UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_submit_team_for_finance(UUID, UUID) TO service_role;

-- ── 8. Admin: acknowledge revision, calculate liability & issue invoice ────
CREATE OR REPLACE FUNCTION public.admin_acknowledge_team_revision(
  p_admin_id UUID,
  p_admin_email TEXT,
  p_revision_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin public.admin_profiles%rowtype;
  v_rev public.team_revisions%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_amb public.ambassadors%rowtype;
  v_account public.team_finance_accounts%rowtype;
  v_track RECORD;
  v_live_awaiting INTEGER;
  v_live_eligible INTEGER;
  v_live_roster JSONB;
  v_unit_fee INTEGER;
  v_total_liability INTEGER;
  v_approved_paid INTEGER;
  v_delta INTEGER;
  v_voided_invoice_number TEXT;
  v_invoice public.finance_invoices%rowtype;
  v_has_invoice BOOLEAN := FALSE;
  v_now TIMESTAMPTZ := NOW();
  v_clean_notes TEXT := nullif(btrim(coalesce(p_notes, '')), '');
  v_rev_status TEXT;
  v_acc_status TEXT;
BEGIN
  SELECT * INTO v_admin
  FROM public.admin_profiles ap
  WHERE ap.id = p_admin_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  SELECT tr.team_id INTO v_team_id
  FROM public.team_revisions tr
  WHERE tr.id = p_revision_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team revision not found.' USING ERRCODE = '22023';
  END IF;

  -- Strict lock order: teams -> team_finance_accounts -> team_revisions
  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = v_team_id AND t.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found or deleted.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_account
  FROM public.team_finance_accounts tfa
  WHERE tfa.team_id = v_team.id
  FOR UPDATE;

  SELECT * INTO v_rev
  FROM public.team_revisions tr
  WHERE tr.id = p_revision_id
  FOR UPDATE;

  IF v_rev.status <> 'submitted' THEN
    RAISE EXCEPTION 'This revision has already been % and cannot be acknowledged again.', v_rev.status USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.finance_payments fp
    WHERE fp.team_id = v_team.id AND fp.status = 'pending_review'
  ) THEN
    RAISE EXCEPTION 'Resolve the pending payment receipt before acknowledging a new revision.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = v_rev.ambassador_id;

  SELECT * INTO v_track
  FROM public.resolve_track_finance_config(v_team.event_slug);

  IF NOT FOUND OR NOT v_track.is_billable THEN
    RAISE EXCEPTION 'This event is excluded from finance billing.' USING ERRCODE = '22023';
  END IF;

  IF v_track.fee_resolution_status <> 'resolved' OR v_track.fee_amount_pkr IS NULL OR v_track.fee_amount_pkr <= 0 THEN
    RAISE EXCEPTION 'Event fee for "%" is unresolved (%). Resolve the track fee before acknowledging.',
      coalesce(v_track.title, v_team.event_slug),
      coalesce(v_track.fee_resolution_note, 'missing numeric fee')
      USING ERRCODE = '22023';
  END IF;

  -- Re-validate live eligible roster on the server.
  SELECT
    count(*) FILTER (WHERE r.status IN ('pending', 'endorsed'))::INTEGER,
    count(*) FILTER (WHERE r.status = 'approved')::INTEGER
  INTO v_live_awaiting, v_live_eligible
  FROM public.registrations r
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL;

  IF v_live_awaiting > 0 THEN
    RAISE EXCEPTION '% team member(s) are still pending approval. Approve or reject them first.', v_live_awaiting USING ERRCODE = '22023';
  END IF;

  IF v_live_eligible <= 0 THEN
    RAISE EXCEPTION 'No approved eligible members remain on this team.' USING ERRCODE = '22023';
  END IF;

  IF v_track.min_team_size IS NOT NULL AND v_live_eligible < v_track.min_team_size THEN
    RAISE EXCEPTION 'Team has % approved member(s), below the minimum of %.', v_live_eligible, v_track.min_team_size USING ERRCODE = '22023';
  END IF;

  IF v_track.max_team_size IS NOT NULL AND v_live_eligible > v_track.max_team_size THEN
    RAISE EXCEPTION 'Team has % approved member(s), above the maximum of %.', v_live_eligible, v_track.max_team_size USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'reference', r.reference,
      'full_name', r.full_name,
      'user_email', r.user_email,
      'phone', r.phone,
      'cnic', r.cnic,
      'is_leader', r.is_leader,
      'status', r.status
    )
    ORDER BY r.is_leader DESC, r.created_at ASC
  ), '[]'::jsonb)
  INTO v_live_roster
  FROM public.registrations r
  WHERE r.team_id = v_team.id
    AND r.deleted_at IS NULL
    AND r.status = 'approved';

  IF v_live_eligible <> v_rev.eligible_member_count OR v_live_roster IS DISTINCT FROM v_rev.roster_snapshot THEN
    RAISE EXCEPTION 'The team roster changed after revision #% was submitted. Ask the ambassador to submit an updated revision.', v_rev.revision_number USING ERRCODE = '22023';
  END IF;

  v_unit_fee := v_track.fee_amount_pkr;
  v_total_liability := v_live_eligible * v_unit_fee;

  SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_approved_paid
  FROM public.finance_payments fp
  WHERE fp.team_id = v_team.id
    AND fp.status = 'approved';

  v_delta := v_total_liability - v_approved_paid;

  -- Void any superseded unpaid 'issued' invoice on this team before issuing a replacement.
  UPDATE public.finance_invoices fi
  SET status = 'voided',
      voided_at = v_now,
      void_reason = 'Superseded by acknowledged revision #' || v_rev.revision_number
  WHERE fi.team_id = v_team.id
    AND fi.status = 'issued'
  RETURNING fi.invoice_number INTO v_voided_invoice_number;

  IF v_delta > 0 THEN
    v_rev_status := 'acknowledged';
    v_acc_status := 'acknowledged';

    UPDATE public.team_revisions
    SET unit_fee_pkr = v_unit_fee,
        computed_liability_pkr = v_total_liability,
        status = v_rev_status,
        acknowledged_by = v_admin.id,
        acknowledged_at = v_now,
        notes = v_clean_notes
    WHERE id = v_rev.id;

    INSERT INTO public.finance_invoices (
      team_id, revision_id, ambassador_id, event_slug, event_title,
      member_count_snapshot, unit_fee_pkr_snapshot,
      total_liability_snapshot_pkr, prior_approved_paid_pkr,
      amount_due_pkr, status, issued_by, issued_at
    ) VALUES (
      v_team.id,
      v_rev.id,
      v_amb.id,
      v_team.event_slug,
      coalesce(v_track.title, v_team.event_slug),
      v_live_eligible,
      v_unit_fee,
      v_total_liability,
      v_approved_paid,
      v_delta,
      'issued',
      v_admin.id,
      v_now
    )
    RETURNING * INTO v_invoice;

    v_has_invoice := TRUE;

    UPDATE public.team_finance_accounts
    SET current_revision_id = v_rev.id,
        acknowledged_revision_id = v_rev.id,
        finance_status = v_acc_status,
        current_liability_pkr = v_total_liability,
        total_approved_paid_pkr = v_approved_paid,
        outstanding_balance_pkr = v_delta,
        overpaid_credit_pkr = 0,
        has_unacknowledged_changes = FALSE,
        updated_at = v_now
    WHERE team_id = v_team.id;
  ELSIF v_delta = 0 THEN
    v_rev_status := 'acknowledged';
    v_acc_status := 'settled';

    UPDATE public.team_revisions
    SET unit_fee_pkr = v_unit_fee,
        computed_liability_pkr = v_total_liability,
        status = v_rev_status,
        acknowledged_by = v_admin.id,
        acknowledged_at = v_now,
        notes = v_clean_notes
    WHERE id = v_rev.id;

    UPDATE public.team_finance_accounts
    SET current_revision_id = v_rev.id,
        acknowledged_revision_id = v_rev.id,
        finance_status = v_acc_status,
        current_liability_pkr = v_total_liability,
        total_approved_paid_pkr = v_approved_paid,
        outstanding_balance_pkr = 0,
        overpaid_credit_pkr = 0,
        has_unacknowledged_changes = FALSE,
        updated_at = v_now
    WHERE team_id = v_team.id;
  ELSE
    -- Negative delta: flag overpayment for admin review without issuing a negative invoice.
    v_rev_status := 'overpayment_review';
    v_acc_status := 'overpayment_review';

    UPDATE public.team_revisions
    SET unit_fee_pkr = v_unit_fee,
        computed_liability_pkr = v_total_liability,
        status = v_rev_status,
        acknowledged_by = v_admin.id,
        acknowledged_at = v_now,
        notes = v_clean_notes
    WHERE id = v_rev.id;

    UPDATE public.team_finance_accounts
    SET current_revision_id = v_rev.id,
        acknowledged_revision_id = v_rev.id,
        finance_status = v_acc_status,
        current_liability_pkr = v_total_liability,
        total_approved_paid_pkr = v_approved_paid,
        outstanding_balance_pkr = 0,
        overpaid_credit_pkr = abs(v_delta),
        has_unacknowledged_changes = FALSE,
        updated_at = v_now
    WHERE team_id = v_team.id;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    coalesce(nullif(btrim(p_admin_email), ''), v_admin.email),
    CASE
      WHEN v_delta < 0 THEN 'FINANCE_OVERPAYMENT_FLAGGED'
      WHEN v_has_invoice THEN 'ADMIN_ACKNOWLEDGE_AND_ISSUE_INVOICE'
      ELSE 'ADMIN_ACKNOWLEDGE_TEAM_SETTLED'
    END,
    'team_finance',
    v_team.id::text,
    jsonb_build_object(
      'team_reference', v_team.reference,
      'revision_id', v_rev.id,
      'revision_number', v_rev.revision_number,
      'eligible_member_count', v_live_eligible,
      'unit_fee_pkr', v_unit_fee,
      'total_liability_pkr', v_total_liability,
      'prior_approved_paid_pkr', v_approved_paid,
      'delta_pkr', v_delta,
      'voided_invoice_number', v_voided_invoice_number,
      'invoice_id', CASE WHEN v_has_invoice THEN v_invoice.id ELSE NULL END,
      'invoice_number', CASE WHEN v_has_invoice THEN v_invoice.invoice_number ELSE NULL END
    )
  );

  RETURN jsonb_build_object(
    'team_id', v_team.id,
    'team_reference', v_team.reference,
    'revision_id', v_rev.id,
    'revision_number', v_rev.revision_number,
    'revision_status', v_rev_status,
    'finance_status', v_acc_status,
    'eligible_member_count', v_live_eligible,
    'unit_fee_pkr', v_unit_fee,
    'total_liability_pkr', v_total_liability,
    'total_approved_paid_pkr', v_approved_paid,
    'outstanding_balance_pkr', greatest(0, v_delta),
    'overpaid_credit_pkr', CASE WHEN v_delta < 0 THEN abs(v_delta) ELSE 0 END,
    'voided_invoice_number', v_voided_invoice_number,
    'invoice', CASE WHEN v_has_invoice THEN jsonb_build_object(
      'id', v_invoice.id,
      'invoice_number', v_invoice.invoice_number,
      'event_slug', v_invoice.event_slug,
      'event_title', v_invoice.event_title,
      'member_count_snapshot', v_invoice.member_count_snapshot,
      'unit_fee_pkr_snapshot', v_invoice.unit_fee_pkr_snapshot,
      'total_liability_snapshot_pkr', v_invoice.total_liability_snapshot_pkr,
      'prior_approved_paid_pkr', v_invoice.prior_approved_paid_pkr,
      'amount_due_pkr', v_invoice.amount_due_pkr,
      'status', v_invoice.status,
      'issued_at', v_invoice.issued_at
    ) ELSE NULL END,
    'ambassador', jsonb_build_object(
      'id', v_amb.id,
      'full_name', v_amb.full_name,
      'email', v_amb.email,
      'university', v_amb.university
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_acknowledge_team_revision(UUID, TEXT, UUID, TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_acknowledge_team_revision(UUID, TEXT, UUID, TEXT) TO service_role;

-- ── 9. Ambassador: submit full-amount payment receipt against an invoice ───
CREATE OR REPLACE FUNCTION public.ambassador_submit_invoice_payment(
  p_ambassador_id UUID,
  p_invoice_id UUID,
  p_payment JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_account public.team_finance_accounts%rowtype;
  v_inv public.finance_invoices%rowtype;
  v_pay public.finance_payments%rowtype;
  v_method TEXT := lower(btrim(coalesce(p_payment->>'payment_method', '')));
  v_tx_ref TEXT := btrim(coalesce(p_payment->>'transaction_reference', ''));
  v_paid_on DATE;
  v_payer_name TEXT := nullif(btrim(coalesce(p_payment->>'payer_name', '')), '');
  v_notes TEXT := nullif(btrim(coalesce(p_payment->>'notes', '')), '');
  v_bucket TEXT := coalesce(nullif(btrim(p_payment->>'receipt_bucket'), ''), 'payment-receipts');
  v_path TEXT := btrim(coalesce(p_payment->>'receipt_path', ''));
  v_filename TEXT := btrim(coalesce(p_payment->>'receipt_filename', ''));
  v_mime TEXT := lower(btrim(coalesce(p_payment->>'receipt_mime_type', '')));
  v_size INTEGER := (p_payment->>'receipt_size_bytes')::INTEGER;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id AND a.status = 'approved' AND a.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  IF v_method NOT IN ('bank_transfer', 'jazzcash', 'easypaisa', 'cash_deposit', 'other') THEN
    RAISE EXCEPTION 'Select a valid payment method.' USING ERRCODE = '22023';
  END IF;

  IF length(v_tx_ref) < 2 OR length(v_tx_ref) > 120 THEN
    RAISE EXCEPTION 'Enter a valid transaction reference.' USING ERRCODE = '22023';
  END IF;

  BEGIN
    v_paid_on := (p_payment->>'paid_on')::DATE;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Enter a valid payment date (YYYY-MM-DD).' USING ERRCODE = '22023';
  END;

  IF v_paid_on IS NULL THEN
    RAISE EXCEPTION 'Payment date is required.' USING ERRCODE = '22023';
  END IF;

  IF v_path = '' OR v_filename = '' THEN
    RAISE EXCEPTION 'Receipt file details are missing.' USING ERRCODE = '22023';
  END IF;

  IF v_mime NOT IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf') THEN
    RAISE EXCEPTION 'Unsupported receipt file type.' USING ERRCODE = '22023';
  END IF;

  IF v_size IS NULL OR v_size <= 0 OR v_size > 3145728 THEN
    RAISE EXCEPTION 'Receipt file must be 3 MB or smaller.' USING ERRCODE = '22023';
  END IF;

  SELECT fi.team_id INTO v_team_id
  FROM public.finance_invoices fi
  WHERE fi.id = p_invoice_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.' USING ERRCODE = '22023';
  END IF;

  -- Lock in consistent order: teams -> team_finance_accounts -> finance_invoices
  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = v_team_id AND t.deleted_at IS NULL
  FOR UPDATE;

  SELECT * INTO v_account
  FROM public.team_finance_accounts tfa
  WHERE tfa.team_id = v_team.id
  FOR UPDATE;

  SELECT * INTO v_inv
  FROM public.finance_invoices fi
  WHERE fi.id = p_invoice_id
  FOR UPDATE;

  IF v_inv.ambassador_id <> v_amb.id THEN
    RAISE EXCEPTION 'You are not authorized to submit a payment for this invoice.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.status <> 'issued' THEN
    RAISE EXCEPTION 'This invoice is currently "%" and cannot accept a receipt.', v_inv.status USING ERRCODE = '22023';
  END IF;

  IF v_account.has_unacknowledged_changes OR EXISTS (
    SELECT 1 FROM public.team_revisions tr
    WHERE tr.team_id = v_team.id AND tr.status = 'submitted'
  ) THEN
    RAISE EXCEPTION 'The team was modified after this invoice was issued. Submit and acknowledge the updated team before paying.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.finance_payments (
    invoice_id, team_id, ambassador_id, amount_pkr,
    payment_method, transaction_reference, paid_on, payer_name, notes,
    receipt_bucket, receipt_path, receipt_filename, receipt_mime_type, receipt_size_bytes,
    status, submitted_at
  ) VALUES (
    v_inv.id,
    v_team.id,
    v_amb.id,
    v_inv.amount_due_pkr,
    v_method,
    v_tx_ref,
    v_paid_on,
    v_payer_name,
    v_notes,
    v_bucket,
    v_path,
    left(v_filename, 180),
    v_mime,
    v_size,
    'pending_review',
    v_now
  )
  RETURNING * INTO v_pay;

  UPDATE public.finance_invoices
  SET status = 'payment_submitted'
  WHERE id = v_inv.id;

  UPDATE public.team_finance_accounts
  SET finance_status = 'payment_submitted',
      updated_at = v_now
  WHERE team_id = v_team.id;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_SUBMIT_PAYMENT_RECEIPT',
    'finance_payment',
    v_pay.id::text,
    jsonb_build_object(
      'team_id', v_team.id,
      'team_reference', v_team.reference,
      'invoice_id', v_inv.id,
      'invoice_number', v_inv.invoice_number,
      'amount_pkr', v_pay.amount_pkr,
      'payment_method', v_pay.payment_method,
      'transaction_reference', v_pay.transaction_reference
    )
  );

  RETURN jsonb_build_object(
    'payment', jsonb_build_object(
      'id', v_pay.id,
      'invoice_id', v_pay.invoice_id,
      'team_id', v_pay.team_id,
      'amount_pkr', v_pay.amount_pkr,
      'payment_method', v_pay.payment_method,
      'transaction_reference', v_pay.transaction_reference,
      'paid_on', v_pay.paid_on,
      'payer_name', v_pay.payer_name,
      'notes', v_pay.notes,
      'receipt_filename', v_pay.receipt_filename,
      'receipt_mime_type', v_pay.receipt_mime_type,
      'receipt_size_bytes', v_pay.receipt_size_bytes,
      'status', v_pay.status,
      'submitted_at', v_pay.submitted_at
    ),
    'invoice_number', v_inv.invoice_number,
    'event_title', v_inv.event_title,
    'team_reference', v_team.reference,
    'ambassador', jsonb_build_object(
      'id', v_amb.id,
      'full_name', v_amb.full_name,
      'email', v_amb.email,
      'university', v_amb.university
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_submit_invoice_payment(UUID, UUID, JSONB) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_submit_invoice_payment(UUID, UUID, JSONB) TO service_role;

-- ── 10. Admin: approve or reject a submitted payment ───────────────────────
CREATE OR REPLACE FUNCTION public.admin_review_finance_payment(
  p_admin_id UUID,
  p_admin_email TEXT,
  p_payment_id UUID,
  p_decision TEXT,
  p_rejection_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin public.admin_profiles%rowtype;
  v_team_id UUID;
  v_team public.teams%rowtype;
  v_account public.team_finance_accounts%rowtype;
  v_inv public.finance_invoices%rowtype;
  v_pay public.finance_payments%rowtype;
  v_amb public.ambassadors%rowtype;
  v_decision TEXT := lower(btrim(coalesce(p_decision, '')));
  v_reason TEXT := nullif(btrim(coalesce(p_rejection_reason, '')), '');
  v_approved_paid INTEGER;
  v_liability INTEGER;
  v_outstanding INTEGER;
  v_overpaid INTEGER;
  v_acc_status TEXT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT * INTO v_admin
  FROM public.admin_profiles ap
  WHERE ap.id = p_admin_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Payment decision must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  IF v_decision = 'rejected' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A rejection reason is required when rejecting a payment.' USING ERRCODE = '22023';
  END IF;

  SELECT fp.team_id INTO v_team_id
  FROM public.finance_payments fp
  WHERE fp.id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found.' USING ERRCODE = '22023';
  END IF;

  -- Lock order: teams -> team_finance_accounts -> finance_invoices -> finance_payments
  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.id = v_team_id
  FOR UPDATE;

  SELECT * INTO v_account
  FROM public.team_finance_accounts tfa
  WHERE tfa.team_id = v_team.id
  FOR UPDATE;

  SELECT * INTO v_pay
  FROM public.finance_payments fp
  WHERE fp.id = p_payment_id
  FOR UPDATE;

  IF v_pay.status <> 'pending_review' THEN
    RAISE EXCEPTION 'This payment has already been %.', v_pay.status USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_inv
  FROM public.finance_invoices fi
  WHERE fi.id = v_pay.invoice_id
  FOR UPDATE;

  IF v_inv.status <> 'payment_submitted' THEN
    RAISE EXCEPTION 'Associated invoice is in "%" state and cannot be reviewed.', v_inv.status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = v_pay.ambassador_id;

  IF v_decision = 'approved' THEN
    UPDATE public.finance_payments
    SET status = 'approved',
        reviewed_by = v_admin.id,
        reviewed_at = v_now
    WHERE id = v_pay.id;

    UPDATE public.finance_invoices
    SET status = 'paid',
        paid_at = v_now
    WHERE id = v_inv.id;

    SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_approved_paid
    FROM public.finance_payments fp
    WHERE fp.team_id = v_team.id
      AND fp.status = 'approved';

    v_liability := v_account.current_liability_pkr;
    v_outstanding := greatest(0, v_liability - v_approved_paid);
    v_overpaid := greatest(0, v_approved_paid - v_liability);

    IF v_overpaid > 0 THEN
      v_acc_status := 'overpayment_review';
    ELSIF v_outstanding = 0 THEN
      v_acc_status := 'settled';
    ELSE
      v_acc_status := 'acknowledged';
    END IF;

    UPDATE public.team_finance_accounts
    SET total_approved_paid_pkr = v_approved_paid,
        outstanding_balance_pkr = v_outstanding,
        overpaid_credit_pkr = v_overpaid,
        finance_status = v_acc_status,
        updated_at = v_now
    WHERE team_id = v_team.id;
  ELSE
    UPDATE public.finance_payments
    SET status = 'rejected',
        reviewed_by = v_admin.id,
        reviewed_at = v_now,
        rejection_reason = left(v_reason, 1000)
    WHERE id = v_pay.id;

    -- Revert invoice back to 'issued' so ambassador can upload a new receipt.
    UPDATE public.finance_invoices
    SET status = 'issued'
    WHERE id = v_inv.id;

    v_approved_paid := v_account.total_approved_paid_pkr;
    v_liability := v_account.current_liability_pkr;
    v_outstanding := v_account.outstanding_balance_pkr;
    v_overpaid := v_account.overpaid_credit_pkr;
    v_acc_status := 'acknowledged';

    UPDATE public.team_finance_accounts
    SET finance_status = v_acc_status,
        updated_at = v_now
    WHERE team_id = v_team.id;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    coalesce(nullif(btrim(p_admin_email), ''), v_admin.email),
    CASE WHEN v_decision = 'approved' THEN 'ADMIN_APPROVE_PAYMENT' ELSE 'ADMIN_REJECT_PAYMENT' END,
    'finance_payment',
    v_pay.id::text,
    jsonb_build_object(
      'team_id', v_team.id,
      'team_reference', v_team.reference,
      'invoice_id', v_inv.id,
      'invoice_number', v_inv.invoice_number,
      'amount_pkr', v_pay.amount_pkr,
      'decision', v_decision,
      'rejection_reason', v_reason,
      'total_approved_paid_pkr', v_approved_paid,
      'outstanding_balance_pkr', v_outstanding
    )
  );

  RETURN jsonb_build_object(
    'payment_id', v_pay.id,
    'decision', v_decision,
    'rejection_reason', v_reason,
    'amount_pkr', v_pay.amount_pkr,
    'transaction_reference', v_pay.transaction_reference,
    'invoice_id', v_inv.id,
    'invoice_number', v_inv.invoice_number,
    'event_title', v_inv.event_title,
    'team_id', v_team.id,
    'team_reference', v_team.reference,
    'total_liability_pkr', v_liability,
    'total_approved_paid_pkr', v_approved_paid,
    'outstanding_balance_pkr', v_outstanding,
    'overpaid_credit_pkr', v_overpaid,
    'finance_status', v_acc_status,
    'ambassador', jsonb_build_object(
      'id', v_amb.id,
      'full_name', v_amb.full_name,
      'email', v_amb.email,
      'university', v_amb.university
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_finance_payment(UUID, TEXT, UUID, TEXT, TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_review_finance_payment(UUID, TEXT, UUID, TEXT, TEXT) TO service_role;

-- ── 11. Admin: overview & revision detail queries ──────────────────────────
CREATE OR REPLACE FUNCTION public.get_admin_finance_overview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team_mgmt_open BOOLEAN;
  v_unresolved_tracks JSONB;
  v_teams JSONB;
  v_summary JSONB;
  v_deliveries JSONB;
BEGIN
  SELECT coalesce(s.team_management_open, FALSE) INTO v_team_mgmt_open
  FROM public.site_settings s
  WHERE s.id = 1;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'slug', cfg.slug,
      'title', cfg.title,
      'fee_resolution_note', cfg.fee_resolution_note
    )
    ORDER BY cfg.slug
  ), '[]'::jsonb)
  INTO v_unresolved_tracks
  FROM public.track_fee_defaults td
  CROSS JOIN LATERAL public.resolve_track_finance_config(td.slug) cfg
  WHERE cfg.is_billable = TRUE
    AND cfg.fee_resolution_status = 'unresolved';

  SELECT coalesce(jsonb_agg(team_obj ORDER BY created_at DESC), '[]'::jsonb)
  INTO v_teams
  FROM (
    SELECT
      t.created_at,
      jsonb_build_object(
        'id', t.id,
        'reference', t.reference,
        'event_slug', t.event_slug,
        'event_name', coalesce(cfg.title, t.event_slug, 'CITE 2026 Event'),
        'university', t.university,
        'status', t.status,
        'leader_email', t.leader_email,
        'referral_code', t.referral_code,
        'created_at', t.created_at,
        'ambassador', CASE WHEN amb.id IS NOT NULL THEN jsonb_build_object(
          'id', amb.id,
          'full_name', amb.full_name,
          'email', amb.email,
          'university', amb.university,
          'referral_code', amb.referral_code
        ) ELSE NULL END,
        'track', jsonb_build_object(
          'slug', cfg.slug,
          'title', cfg.title,
          'kind', cfg.kind,
          'is_billable', cfg.is_billable,
          'fee_amount_pkr', cfg.fee_amount_pkr,
          'fee_resolution_status', cfg.fee_resolution_status,
          'fee_resolution_note', cfg.fee_resolution_note,
          'min_team_size', cfg.min_team_size,
          'max_team_size', cfg.max_team_size
        ),
        'members', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', r.id,
              'reference', r.reference,
              'full_name', r.full_name,
              'user_email', r.user_email,
              'phone', r.phone,
              'cnic', r.cnic,
              'is_leader', r.is_leader,
              'status', r.status
            )
            ORDER BY r.is_leader DESC, r.created_at ASC
          )
          FROM public.registrations r
          WHERE r.team_id = t.id AND r.deleted_at IS NULL
        ), '[]'::jsonb),
        'counts', (
          SELECT jsonb_build_object(
            'active_total', count(*) FILTER (WHERE r.status <> 'rejected'),
            'approved', count(*) FILTER (WHERE r.status = 'approved'),
            'pending', count(*) FILTER (WHERE r.status = 'pending'),
            'endorsed', count(*) FILTER (WHERE r.status = 'endorsed'),
            'waitlisted', count(*) FILTER (WHERE r.status = 'waitlisted'),
            'rejected', count(*) FILTER (WHERE r.status = 'rejected')
          )
          FROM public.registrations r
          WHERE r.team_id = t.id AND r.deleted_at IS NULL
        ),
        'finance_account', coalesce((
          SELECT jsonb_build_object(
            'team_id', tfa.team_id,
            'ambassador_id', tfa.ambassador_id,
            'current_revision_id', tfa.current_revision_id,
            'acknowledged_revision_id', tfa.acknowledged_revision_id,
            'finance_status', tfa.finance_status,
            'current_liability_pkr', tfa.current_liability_pkr,
            'total_approved_paid_pkr', tfa.total_approved_paid_pkr,
            'outstanding_balance_pkr', tfa.outstanding_balance_pkr,
            'overpaid_credit_pkr', tfa.overpaid_credit_pkr,
            'has_unacknowledged_changes', tfa.has_unacknowledged_changes,
            'updated_at', tfa.updated_at
          )
          FROM public.team_finance_accounts tfa
          WHERE tfa.team_id = t.id
        ), jsonb_build_object(
          'team_id', t.id,
          'ambassador_id', amb.id,
          'current_revision_id', NULL,
          'acknowledged_revision_id', NULL,
          'finance_status', 'draft',
          'current_liability_pkr', 0,
          'total_approved_paid_pkr', 0,
          'outstanding_balance_pkr', 0,
          'overpaid_credit_pkr', 0,
          'has_unacknowledged_changes', FALSE,
          'updated_at', t.updated_at
        )),
        'revisions', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', tr.id,
              'revision_number', tr.revision_number,
              'eligible_member_count', tr.eligible_member_count,
              'unit_fee_pkr', tr.unit_fee_pkr,
              'computed_liability_pkr', tr.computed_liability_pkr,
              'status', tr.status,
              'submitted_at', tr.submitted_at,
              'acknowledged_at', tr.acknowledged_at,
              'notes', tr.notes,
              'roster_snapshot', tr.roster_snapshot
            )
            ORDER BY tr.revision_number DESC
          )
          FROM public.team_revisions tr
          WHERE tr.team_id = t.id
        ), '[]'::jsonb),
        'invoices', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', fi.id,
              'invoice_number', fi.invoice_number,
              'revision_id', fi.revision_id,
              'event_slug', fi.event_slug,
              'event_title', fi.event_title,
              'member_count_snapshot', fi.member_count_snapshot,
              'unit_fee_pkr_snapshot', fi.unit_fee_pkr_snapshot,
              'total_liability_snapshot_pkr', fi.total_liability_snapshot_pkr,
              'prior_approved_paid_pkr', fi.prior_approved_paid_pkr,
              'amount_due_pkr', fi.amount_due_pkr,
              'status', fi.status,
              'issued_at', fi.issued_at,
              'paid_at', fi.paid_at,
              'voided_at', fi.voided_at,
              'void_reason', fi.void_reason
            )
            ORDER BY fi.issued_at DESC
          )
          FROM public.finance_invoices fi
          WHERE fi.team_id = t.id
        ), '[]'::jsonb),
        'payments', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', fp.id,
              'invoice_id', fp.invoice_id,
              'amount_pkr', fp.amount_pkr,
              'payment_method', fp.payment_method,
              'transaction_reference', fp.transaction_reference,
              'paid_on', fp.paid_on,
              'payer_name', fp.payer_name,
              'notes', fp.notes,
              'receipt_filename', fp.receipt_filename,
              'receipt_mime_type', fp.receipt_mime_type,
              'receipt_size_bytes', fp.receipt_size_bytes,
              'status', fp.status,
              'submitted_at', fp.submitted_at,
              'reviewed_at', fp.reviewed_at,
              'rejection_reason', fp.rejection_reason
            )
            ORDER BY fp.submitted_at DESC
          )
          FROM public.finance_payments fp
          WHERE fp.team_id = t.id
        ), '[]'::jsonb)
      ) AS team_obj
    FROM public.teams t
    LEFT JOIN LATERAL public.resolve_track_finance_config(t.event_slug) cfg ON TRUE
    LEFT JOIN public.ambassadors amb
      ON upper(amb.referral_code) = upper(t.referral_code)
     AND amb.deleted_at IS NULL
    WHERE t.deleted_at IS NULL
      AND coalesce(cfg.kind, 'competition') = 'competition'
  ) sub;

  SELECT jsonb_build_object(
    'total_liability_pkr', coalesce(sum(tfa.current_liability_pkr), 0),
    'total_collected_pkr', coalesce(sum(tfa.total_approved_paid_pkr), 0),
    'total_outstanding_pkr', coalesce(sum(tfa.outstanding_balance_pkr), 0),
    'pending_acknowledgements', (SELECT count(*) FROM public.team_revisions tr WHERE tr.status = 'submitted'),
    'pending_payment_reviews', (SELECT count(*) FROM public.finance_payments fp WHERE fp.status = 'pending_review'),
    'overpayment_cases', count(*) FILTER (WHERE tfa.finance_status = 'overpayment_review')
  )
  INTO v_summary
  FROM public.team_finance_accounts tfa;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', ed.id,
      'recipient', ed.recipient,
      'subject', ed.subject,
      'status', ed.status,
      'error_message', ed.error_message,
      'related_type', ed.related_type,
      'related_id', ed.related_id,
      'created_at', ed.created_at
    )
    ORDER BY ed.created_at DESC
  ), '[]'::jsonb)
  INTO v_deliveries
  FROM (
    SELECT * FROM public.email_deliveries
    WHERE related_type LIKE 'finance_%'
    ORDER BY created_at DESC
    LIMIT 50
  ) ed;

  RETURN jsonb_build_object(
    'team_management_open', coalesce(v_team_mgmt_open, FALSE),
    'unresolved_tracks', v_unresolved_tracks,
    'summary', v_summary,
    'teams', v_teams,
    'email_deliveries', v_deliveries
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_finance_overview() FROM public;
GRANT EXECUTE ON FUNCTION public.get_admin_finance_overview() TO service_role;

CREATE OR REPLACE FUNCTION public.get_admin_finance_revision_detail(p_revision_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rev public.team_revisions%rowtype;
  v_team public.teams%rowtype;
  v_amb public.ambassadors%rowtype;
  v_track RECORD;
  v_account public.team_finance_accounts%rowtype;
  v_approved_paid INTEGER;
BEGIN
  SELECT * INTO v_rev
  FROM public.team_revisions tr
  WHERE tr.id = p_revision_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team revision not found.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_team FROM public.teams t WHERE t.id = v_rev.team_id;
  SELECT * INTO v_amb FROM public.ambassadors a WHERE a.id = v_rev.ambassador_id;
  SELECT * INTO v_track FROM public.resolve_track_finance_config(v_team.event_slug);
  SELECT * INTO v_account FROM public.team_finance_accounts tfa WHERE tfa.team_id = v_rev.team_id;

  SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_approved_paid
  FROM public.finance_payments fp
  WHERE fp.team_id = v_rev.team_id
    AND fp.status = 'approved';

  RETURN jsonb_build_object(
    'revision', row_to_json(v_rev)::jsonb,
    'team', jsonb_build_object(
      'id', v_team.id,
      'reference', v_team.reference,
      'event_slug', v_team.event_slug,
      'university', v_team.university,
      'status', v_team.status,
      'leader_email', v_team.leader_email
    ),
    'ambassador', jsonb_build_object(
      'id', v_amb.id,
      'full_name', v_amb.full_name,
      'email', v_amb.email,
      'university', v_amb.university,
      'referral_code', v_amb.referral_code
    ),
    'track', jsonb_build_object(
      'slug', v_track.slug,
      'title', v_track.title,
      'kind', v_track.kind,
      'is_billable', v_track.is_billable,
      'fee_amount_pkr', v_track.fee_amount_pkr,
      'fee_resolution_status', v_track.fee_resolution_status,
      'fee_resolution_note', v_track.fee_resolution_note,
      'min_team_size', v_track.min_team_size,
      'max_team_size', v_track.max_team_size
    ),
    'live_members', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'reference', r.reference,
          'full_name', r.full_name,
          'user_email', r.user_email,
          'phone', r.phone,
          'cnic', r.cnic,
          'is_leader', r.is_leader,
          'status', r.status
        )
        ORDER BY r.is_leader DESC, r.created_at ASC
      )
      FROM public.registrations r
      WHERE r.team_id = v_rev.team_id AND r.deleted_at IS NULL
    ), '[]'::jsonb),
    'finance_account', row_to_json(v_account)::jsonb,
    'approved_paid_pkr', v_approved_paid,
    'projected_liability_pkr', CASE WHEN v_track.fee_amount_pkr IS NOT NULL THEN v_rev.eligible_member_count * v_track.fee_amount_pkr ELSE NULL END,
    'projected_delta_pkr', CASE WHEN v_track.fee_amount_pkr IS NOT NULL THEN (v_rev.eligible_member_count * v_track.fee_amount_pkr) - v_approved_paid ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_finance_revision_detail(UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.get_admin_finance_revision_detail(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
