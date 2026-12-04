-- CITE 2026 — Campus Delegation Finance Extension (Teams + Solo Registrations)
-- Run once in Supabase -> SQL Editor after finance-rpcs.sql. Safe to re-run.
--
-- Extends the finance model from individual teams to the complete campus
-- delegation (all active teams + solo registrations linked to an ambassador's
-- referral code), while preserving all historical team-level invoices & payments.

-- ── 1. Delegation Finance Accounts (1 row per approved ambassador) ─────────
CREATE TABLE IF NOT EXISTS public.delegation_finance_accounts (
  ambassador_id UUID PRIMARY KEY REFERENCES public.ambassadors(id) ON DELETE RESTRICT,
  university TEXT NOT NULL,
  current_revision_id UUID,
  acknowledged_revision_id UUID,
  finance_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (finance_status IN (
      'draft',
      'submitted',
      'acknowledged',
      'payment_submitted',
      'settled',
      'overpayment_review'
    )),
  current_liability_pkr INTEGER NOT NULL DEFAULT 0 CHECK (current_liability_pkr >= 0),
  total_approved_paid_pkr INTEGER NOT NULL DEFAULT 0 CHECK (total_approved_paid_pkr >= 0),
  outstanding_balance_pkr INTEGER NOT NULL DEFAULT 0 CHECK (outstanding_balance_pkr >= 0),
  overpaid_credit_pkr INTEGER NOT NULL DEFAULT 0 CHECK (overpaid_credit_pkr >= 0),
  has_unacknowledged_changes BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT delegation_finance_accounts_balance_consistency CHECK (
    (
      current_liability_pkr >= total_approved_paid_pkr
      AND outstanding_balance_pkr = current_liability_pkr - total_approved_paid_pkr
      AND overpaid_credit_pkr = 0
    )
    OR
    (
      current_liability_pkr < total_approved_paid_pkr
      AND outstanding_balance_pkr = 0
      AND overpaid_credit_pkr = total_approved_paid_pkr - current_liability_pkr
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_delegation_finance_accounts_status
  ON public.delegation_finance_accounts(finance_status);

-- ── 2. Delegation Revisions (immutable roster + per-track fee snapshots) ────
CREATE TABLE IF NOT EXISTS public.delegation_revisions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ambassador_id UUID NOT NULL REFERENCES public.ambassadors(id) ON DELETE RESTRICT,
  revision_number INTEGER NOT NULL CHECK (revision_number > 0),
  university TEXT NOT NULL,
  team_count INTEGER NOT NULL DEFAULT 0 CHECK (team_count >= 0),
  eligible_team_member_count INTEGER NOT NULL DEFAULT 0 CHECK (eligible_team_member_count >= 0),
  eligible_solo_count INTEGER NOT NULL DEFAULT 0 CHECK (eligible_solo_count >= 0),
  eligible_member_count INTEGER NOT NULL CHECK (
    eligible_member_count > 0
    AND eligible_member_count = eligible_team_member_count + eligible_solo_count
  ),
  roster_snapshot JSONB NOT NULL,
  fee_breakdown_snapshot JSONB,
  computed_liability_pkr INTEGER CHECK (computed_liability_pkr IS NULL OR computed_liability_pkr >= 0),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'superseded', 'acknowledged', 'overpayment_review')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_by UUID REFERENCES public.admin_profiles(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ,
  notes TEXT,
  CONSTRAINT uq_delegation_revisions_number UNIQUE (ambassador_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_delegation_revisions_ambassador
  ON public.delegation_revisions(ambassador_id, revision_number DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_pending_delegation_revision
  ON public.delegation_revisions(ambassador_id)
  WHERE status = 'submitted';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_dfa_current_revision'
  ) THEN
    ALTER TABLE public.delegation_finance_accounts
      ADD CONSTRAINT fk_dfa_current_revision
      FOREIGN KEY (current_revision_id) REFERENCES public.delegation_revisions(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_dfa_acknowledged_revision'
  ) THEN
    ALTER TABLE public.delegation_finance_accounts
      ADD CONSTRAINT fk_dfa_acknowledged_revision
      FOREIGN KEY (acknowledged_revision_id) REFERENCES public.delegation_revisions(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ── 3. Extend finance_invoices & finance_payments non-destructively ────────
ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'team';

ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS delegation_revision_id UUID
    REFERENCES public.delegation_revisions(id) ON DELETE RESTRICT;

ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS fee_breakdown_snapshot JSONB;

ALTER TABLE public.finance_invoices
  ALTER COLUMN team_id DROP NOT NULL;

ALTER TABLE public.finance_invoices
  ALTER COLUMN revision_id DROP NOT NULL;

ALTER TABLE public.finance_invoices
  ALTER COLUMN unit_fee_pkr_snapshot DROP NOT NULL;

ALTER TABLE public.finance_invoices
  DROP CONSTRAINT IF EXISTS finance_invoices_scope_check;
ALTER TABLE public.finance_invoices
  ADD CONSTRAINT finance_invoices_scope_check
  CHECK (
    (scope = 'team' AND team_id IS NOT NULL AND revision_id IS NOT NULL AND delegation_revision_id IS NULL)
    OR
    (scope = 'delegation' AND team_id IS NULL AND revision_id IS NULL AND delegation_revision_id IS NOT NULL)
  );

ALTER TABLE public.finance_invoices
  DROP CONSTRAINT IF EXISTS finance_invoices_liability_math;
ALTER TABLE public.finance_invoices
  ADD CONSTRAINT finance_invoices_liability_math CHECK (
    (scope = 'team' AND unit_fee_pkr_snapshot IS NOT NULL AND total_liability_snapshot_pkr = unit_fee_pkr_snapshot)
    OR
    (scope = 'delegation' AND total_liability_snapshot_pkr > 0)
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_invoice_per_delegation_rev
  ON public.finance_invoices(delegation_revision_id)
  WHERE delegation_revision_id IS NOT NULL AND status <> 'voided';

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_delegation_invoice_per_ambassador
  ON public.finance_invoices(ambassador_id)
  WHERE scope = 'delegation' AND status IN ('issued', 'payment_submitted');

ALTER TABLE public.finance_payments
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'team';

ALTER TABLE public.finance_payments
  ALTER COLUMN team_id DROP NOT NULL;

ALTER TABLE public.finance_payments
  DROP CONSTRAINT IF EXISTS finance_payments_scope_check;
ALTER TABLE public.finance_payments
  ADD CONSTRAINT finance_payments_scope_check
  CHECK (
    (scope = 'team' AND team_id IS NOT NULL)
    OR
    (scope = 'delegation' AND team_id IS NULL)
  );

-- ── 4. RLS & strict privilege isolation on new tables ──────────────────────
ALTER TABLE public.delegation_finance_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delegation_revisions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.delegation_finance_accounts FROM public, anon, authenticated;
REVOKE ALL ON TABLE public.delegation_revisions FROM public, anon, authenticated;

GRANT SELECT ON TABLE public.delegation_finance_accounts TO authenticated, service_role;
GRANT SELECT ON TABLE public.delegation_revisions TO authenticated, service_role;

GRANT INSERT, UPDATE, DELETE ON TABLE public.delegation_finance_accounts TO service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.delegation_revisions TO service_role;

DROP POLICY IF EXISTS "Admins can view delegation finance accounts" ON public.delegation_finance_accounts;
CREATE POLICY "Admins can view delegation finance accounts" ON public.delegation_finance_accounts
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Ambassadors can view own delegation finance accounts" ON public.delegation_finance_accounts;
CREATE POLICY "Ambassadors can view own delegation finance accounts" ON public.delegation_finance_accounts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.ambassadors a
      WHERE a.id = ambassador_id
        AND a.user_id = auth.uid()
        AND a.status = 'approved'
        AND a.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Admins can view delegation revisions" ON public.delegation_revisions;
CREATE POLICY "Admins can view delegation revisions" ON public.delegation_revisions
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Ambassadors can view own delegation revisions" ON public.delegation_revisions;
CREATE POLICY "Ambassadors can view own delegation revisions" ON public.delegation_revisions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.ambassadors a
      WHERE a.id = ambassador_id
        AND a.user_id = auth.uid()
        AND a.status = 'approved'
        AND a.deleted_at IS NULL
    )
  );

-- ── 5. Internal helper: build authoritative delegation roster & liability ──
CREATE OR REPLACE FUNCTION public._build_delegation_snapshot(p_ambassador_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_roster JSONB;
  v_billable_roster JSONB;
  v_breakdown JSONB;
  v_unresolved JSONB;
  v_team_count INTEGER := 0;
  v_solo_count INTEGER := 0;
  v_approved_team_members INTEGER := 0;
  v_approved_solos INTEGER := 0;
  v_total_endorsed INTEGER := 0;
  v_pending_count INTEGER := 0;
  v_rejected_waitlisted INTEGER := 0;
  v_live_liability INTEGER := 0;
  v_has_unresolved BOOLEAN := FALSE;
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

  WITH raw_rows AS (
    SELECT
      r.id,
      r.reference,
      r.full_name,
      r.user_email,
      r.phone,
      r.cnic,
      r.university,
      r.event_slug,
      coalesce(cfg.title, nullif(btrim(r.event_name), ''), r.event_slug, 'CITE 2026 Event') AS event_title,
      r.status,
      r.team_id,
      CASE WHEN r.team_id IS NOT NULL THEN 'team' ELSE 'solo' END AS registration_type,
      t.reference AS team_reference,
      r.is_leader,
      r.ambassador_reviewed_by,
      r.ambassador_reviewed_at,
      r.created_at,
      coalesce(cfg.kind, 'competition') AS track_kind,
      coalesce(cfg.is_billable, TRUE) AS track_is_billable,
      cfg.fee_amount_pkr,
      coalesce(cfg.fee_resolution_status, 'unresolved') AS fee_resolution_status,
      cfg.fee_resolution_note,
      (
        r.status = 'approved'
        AND coalesce(cfg.kind, 'competition') = 'competition'
        AND coalesce(cfg.is_billable, TRUE) = TRUE
      ) AS is_billable,
      CASE
        WHEN r.status = 'endorsed' THEN 'Endorsed (Awaiting Admin)'
        WHEN r.status = 'approved' AND r.ambassador_reviewed_at IS NOT NULL THEN 'Endorsed & Admin Approved'
        WHEN r.status = 'approved' THEN 'Admin Approved'
        WHEN r.status = 'rejected' AND r.ambassador_reviewed_at IS NOT NULL THEN 'Rejected by Ambassador'
        WHEN r.status = 'rejected' THEN 'Rejected'
        WHEN r.status = 'waitlisted' THEN 'Waitlisted'
        ELSE 'Pending Endorsement'
      END AS endorsement_label
    FROM public.registrations r
    LEFT JOIN public.teams t ON t.id = r.team_id
    LEFT JOIN LATERAL public.resolve_track_finance_config(r.event_slug) cfg ON TRUE
    WHERE r.deleted_at IS NULL
      AND (
        (r.team_id IS NULL AND upper(coalesce(r.referral_code, '')) = upper(v_amb.referral_code))
        OR
        (r.team_id IS NOT NULL AND t.id IS NOT NULL AND t.deleted_at IS NULL
         AND upper(coalesce(t.referral_code, '')) = upper(v_amb.referral_code))
      )
  )
  SELECT
    coalesce(jsonb_agg(
      jsonb_build_object(
        'id', rw.id,
        'reference', rw.reference,
        'full_name', rw.full_name,
        'user_email', rw.user_email,
        'phone', rw.phone,
        'cnic', rw.cnic,
        'university', rw.university,
        'event_slug', rw.event_slug,
        'event_title', rw.event_title,
        'status', rw.status,
        'registration_type', rw.registration_type,
        'team_id', rw.team_id,
        'team_reference', rw.team_reference,
        'is_leader', rw.is_leader,
        'endorsement_status', rw.endorsement_label,
        'endorsed', (rw.status IN ('endorsed', 'approved') OR (rw.ambassador_reviewed_at IS NOT NULL AND rw.status <> 'rejected')),
        'ambassador_reviewed_at', rw.ambassador_reviewed_at,
        'track_kind', rw.track_kind,
        'unit_fee_pkr', CASE WHEN rw.track_is_billable AND rw.fee_resolution_status = 'resolved' THEN rw.fee_amount_pkr ELSE NULL END,
        'fee_resolution_status', rw.fee_resolution_status,
        'fee_resolution_note', rw.fee_resolution_note,
        'is_billable', rw.is_billable,
        'billable_amount_pkr', CASE
          WHEN NOT rw.is_billable THEN 0
          WHEN rw.registration_type = 'team' AND rw.is_leader = FALSE THEN 0
          WHEN rw.fee_resolution_status = 'resolved' AND rw.fee_amount_pkr IS NOT NULL THEN rw.fee_amount_pkr
          ELSE NULL
        END,
        'created_at', rw.created_at
      )
      ORDER BY rw.registration_type ASC, rw.team_reference ASC NULLS LAST, rw.is_leader DESC, rw.created_at ASC
    ), '[]'::jsonb),
    coalesce(jsonb_agg(
      jsonb_build_object(
        'id', rw.id,
        'reference', rw.reference,
        'full_name', rw.full_name,
        'user_email', rw.user_email,
        'phone', rw.phone,
        'cnic', rw.cnic,
        'event_slug', rw.event_slug,
        'event_title', rw.event_title,
        'registration_type', rw.registration_type,
        'team_id', rw.team_id,
        'team_reference', rw.team_reference,
        'is_leader', rw.is_leader,
        'status', rw.status,
        'unit_fee_pkr', rw.fee_amount_pkr
      )
      ORDER BY rw.registration_type ASC, rw.team_reference ASC NULLS LAST, rw.is_leader DESC, rw.created_at ASC
    ) FILTER (WHERE rw.is_billable), '[]'::jsonb),
    count(DISTINCT rw.team_id) FILTER (WHERE rw.team_id IS NOT NULL)::INTEGER,
    count(*) FILTER (WHERE rw.registration_type = 'solo')::INTEGER,
    count(*) FILTER (WHERE rw.is_billable AND rw.registration_type = 'team')::INTEGER,
    count(*) FILTER (WHERE rw.is_billable AND rw.registration_type = 'solo')::INTEGER,
    count(*) FILTER (WHERE rw.status IN ('endorsed', 'approved'))::INTEGER,
    count(*) FILTER (WHERE rw.status IN ('pending', 'endorsed'))::INTEGER,
    count(*) FILTER (WHERE rw.status IN ('rejected', 'waitlisted'))::INTEGER,
    coalesce(sum(rw.fee_amount_pkr) FILTER (WHERE rw.is_billable AND rw.fee_resolution_status = 'resolved'
      AND (rw.registration_type = 'solo' OR rw.is_leader = TRUE)), 0)::INTEGER,
    bool_or(rw.is_billable AND (rw.fee_resolution_status <> 'resolved' OR rw.fee_amount_pkr IS NULL OR rw.fee_amount_pkr <= 0))
  INTO
    v_roster,
    v_billable_roster,
    v_team_count,
    v_solo_count,
    v_approved_team_members,
    v_approved_solos,
    v_total_endorsed,
    v_pending_count,
    v_rejected_waitlisted,
    v_live_liability,
    v_has_unresolved
  FROM raw_rows rw;

  WITH billable_rows AS (
    SELECT
      elem->>'event_slug' AS event_slug,
      elem->>'event_title' AS event_title,
      (elem->>'unit_fee_pkr')::INTEGER AS unit_fee_pkr,
      elem->>'registration_type' AS registration_type,
      elem->>'team_id' AS team_id,
      (elem->>'is_leader')::BOOLEAN AS is_leader
    FROM jsonb_array_elements(v_billable_roster) elem
  )
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'event_slug', grp.event_slug,
      'event_title', grp.event_title,
      'unit_fee_pkr', grp.unit_fee_pkr,
      'team_members', grp.team_members,
      'solo_members', grp.solo_members,
      'approved_count', grp.billing_units,
      'subtotal_pkr', CASE WHEN grp.unit_fee_pkr IS NOT NULL THEN grp.billing_units * grp.unit_fee_pkr ELSE NULL END
    )
    ORDER BY grp.event_title
  ), '[]'::jsonb)
  INTO v_breakdown
  FROM (
    SELECT
      br.event_slug,
      max(br.event_title) AS event_title,
      max(br.unit_fee_pkr) AS unit_fee_pkr,
      count(*) FILTER (WHERE br.registration_type = 'team')::INTEGER AS team_members,
      count(*) FILTER (WHERE br.registration_type = 'solo')::INTEGER AS solo_members,
      -- Billing units: 1 per team (counted via distinct team_id) + 1 per solo person
      (count(DISTINCT br.team_id) FILTER (WHERE br.registration_type = 'team' AND br.team_id IS NOT NULL)
       + count(*) FILTER (WHERE br.registration_type = 'solo'))::INTEGER AS billing_units
    FROM billable_rows br
    GROUP BY br.event_slug
  ) grp;

  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object(
    'event_slug', elem->>'event_slug',
    'event_title', elem->>'event_title',
    'note', coalesce(elem->>'fee_resolution_note', 'Missing numeric fee')
  )), '[]'::jsonb)
  INTO v_unresolved
  FROM jsonb_array_elements(v_roster) elem
  WHERE (elem->>'is_billable')::BOOLEAN = TRUE
    AND (
      elem->>'fee_resolution_status' <> 'resolved'
      OR elem->>'unit_fee_pkr' IS NULL
    );

  RETURN jsonb_build_object(
    'roster', v_roster,
    'billable_roster', v_billable_roster,
    'fee_breakdown', v_breakdown,
    'unresolved_tracks', v_unresolved,
    'has_unresolved_fees', coalesce(v_has_unresolved, FALSE),
    'counts', jsonb_build_object(
      'team_count', v_team_count,
      'solo_registrations', v_solo_count,
      'approved_team_members', v_approved_team_members,
      'approved_solos', v_approved_solos,
      'approved_billable_total', v_approved_team_members + v_approved_solos,
      'total_endorsed', v_total_endorsed,
      'pending_approval', v_pending_count,
      'rejected_or_waitlisted', v_rejected_waitlisted
    ),
    'live_liability_pkr', CASE WHEN coalesce(v_has_unresolved, FALSE) THEN NULL ELSE v_live_liability END
  );
END;
$$;

REVOKE ALL ON FUNCTION public._build_delegation_snapshot(UUID) FROM public;
GRANT EXECUTE ON FUNCTION public._build_delegation_snapshot(UUID) TO service_role;

-- ── 6. Ambassador: read complete campus delegation + teams + finance ───────
CREATE OR REPLACE FUNCTION public.get_ambassador_delegation_finance(p_ambassador_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_team_mgmt_open BOOLEAN;
  v_snapshot JSONB;
  v_account public.delegation_finance_accounts%rowtype;
  v_has_account BOOLEAN := FALSE;
  v_ack_rev public.delegation_revisions%rowtype;
  v_approved_paid INTEGER := 0;
  v_has_changes BOOLEAN := FALSE;
  v_teams_payload JSONB;
  v_revisions JSONB;
  v_invoices JSONB;
  v_payments JSONB;
  v_live_liability INTEGER;
  v_ack_liability INTEGER;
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

  v_snapshot := public._build_delegation_snapshot(v_amb.id);

  SELECT * INTO v_account
  FROM public.delegation_finance_accounts dfa
  WHERE dfa.ambassador_id = v_amb.id;
  v_has_account := FOUND;

  SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_approved_paid
  FROM public.finance_payments fp
  WHERE fp.ambassador_id = v_amb.id
    AND fp.status = 'approved';

  IF v_has_account AND v_account.acknowledged_revision_id IS NOT NULL THEN
    SELECT * INTO v_ack_rev
    FROM public.delegation_revisions dr
    WHERE dr.id = v_account.acknowledged_revision_id;

    v_has_changes := v_account.has_unacknowledged_changes
      OR (v_snapshot->'billable_roster') IS DISTINCT FROM v_ack_rev.roster_snapshot;
  END IF;

  -- Also return existing team-level details so team editing continues working seamlessly.
  v_teams_payload := public.get_ambassador_finance_teams(v_amb.id);

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', dr.id,
      'revision_number', dr.revision_number,
      'university', dr.university,
      'team_count', dr.team_count,
      'eligible_team_member_count', dr.eligible_team_member_count,
      'eligible_solo_count', dr.eligible_solo_count,
      'eligible_member_count', dr.eligible_member_count,
      'computed_liability_pkr', dr.computed_liability_pkr,
      'status', dr.status,
      'submitted_at', dr.submitted_at,
      'acknowledged_at', dr.acknowledged_at,
      'notes', dr.notes,
      'roster_snapshot', dr.roster_snapshot,
      'fee_breakdown_snapshot', dr.fee_breakdown_snapshot
    )
    ORDER BY dr.revision_number DESC
  ), '[]'::jsonb)
  INTO v_revisions
  FROM public.delegation_revisions dr
  WHERE dr.ambassador_id = v_amb.id;

  -- Preserve BOTH historical team invoices and new delegation invoices.
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', fi.id,
      'invoice_number', fi.invoice_number,
      'scope', fi.scope,
      'team_id', fi.team_id,
      'team_reference', t.reference,
      'revision_id', fi.revision_id,
      'delegation_revision_id', fi.delegation_revision_id,
      'event_slug', fi.event_slug,
      'event_title', fi.event_title,
      'member_count_snapshot', fi.member_count_snapshot,
      'unit_fee_pkr_snapshot', fi.unit_fee_pkr_snapshot,
      'fee_breakdown_snapshot', fi.fee_breakdown_snapshot,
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
  ), '[]'::jsonb)
  INTO v_invoices
  FROM public.finance_invoices fi
  LEFT JOIN public.teams t ON t.id = fi.team_id
  WHERE fi.ambassador_id = v_amb.id;

  -- Preserve BOTH historical team payments and new delegation payments.
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', fp.id,
      'invoice_id', fp.invoice_id,
      'invoice_number', fi.invoice_number,
      'scope', fp.scope,
      'team_id', fp.team_id,
      'team_reference', t.reference,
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
  ), '[]'::jsonb)
  INTO v_payments
  FROM public.finance_payments fp
  LEFT JOIN public.finance_invoices fi ON fi.id = fp.invoice_id
  LEFT JOIN public.teams t ON t.id = fp.team_id
  WHERE fp.ambassador_id = v_amb.id;

  v_live_liability := (v_snapshot->>'live_liability_pkr')::INTEGER;
  v_ack_liability := CASE WHEN v_has_account THEN v_account.current_liability_pkr ELSE 0 END;

  RETURN jsonb_build_object(
    'team_management_open', coalesce(v_team_mgmt_open, FALSE),
    'ambassador', jsonb_build_object(
      'id', v_amb.id,
      'full_name', v_amb.full_name,
      'email', v_amb.email,
      'university', v_amb.university,
      'referral_code', v_amb.referral_code
    ),
    'delegation', jsonb_build_object(
      'university', v_amb.university,
      'counts', v_snapshot->'counts',
      'roster', v_snapshot->'roster',
      'fee_breakdown', v_snapshot->'fee_breakdown',
      'unresolved_tracks', v_snapshot->'unresolved_tracks',
      'has_unresolved_fees', (v_snapshot->>'has_unresolved_fees')::BOOLEAN,
      'live_billable_liability_pkr', v_live_liability,
      'finance_account', jsonb_build_object(
        'ambassador_id', v_amb.id,
        'university', v_amb.university,
        'current_revision_id', CASE WHEN v_has_account THEN v_account.current_revision_id ELSE NULL END,
        'acknowledged_revision_id', CASE WHEN v_has_account THEN v_account.acknowledged_revision_id ELSE NULL END,
        'finance_status', CASE WHEN v_has_account THEN v_account.finance_status ELSE 'draft' END,
        'current_liability_pkr', v_ack_liability,
        'total_approved_paid_pkr', v_approved_paid,
        'outstanding_balance_pkr', CASE WHEN v_has_account THEN v_account.outstanding_balance_pkr ELSE 0 END,
        'overpaid_credit_pkr', CASE WHEN v_has_account THEN v_account.overpaid_credit_pkr ELSE 0 END,
        'projected_outstanding_pkr', CASE WHEN v_live_liability IS NOT NULL THEN greatest(0, v_live_liability - v_approved_paid) ELSE NULL END,
        'has_unacknowledged_changes', v_has_changes,
        'updated_at', CASE WHEN v_has_account THEN v_account.updated_at ELSE NULL END
      ),
      'revisions', v_revisions,
      'invoices', v_invoices,
      'payments', v_payments
    ),
    'teams', v_teams_payload->'teams'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ambassador_delegation_finance(UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.get_ambassador_delegation_finance(UUID) TO service_role;

-- ── 7. Ambassador: submit complete delegation revision for finance ─────────
CREATE OR REPLACE FUNCTION public.ambassador_submit_delegation_for_finance(p_ambassador_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amb public.ambassadors%rowtype;
  v_account public.delegation_finance_accounts%rowtype;
  v_snapshot JSONB;
  v_billable_roster JSONB;
  v_team_count INTEGER;
  v_approved_team_members INTEGER;
  v_approved_solos INTEGER;
  v_eligible_total INTEGER;
  v_next_rev INTEGER;
  v_rev_id UUID;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = p_ambassador_id
    AND a.status = 'approved'
    AND a.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved ambassador profile not found.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.delegation_finance_accounts (ambassador_id, university)
  VALUES (v_amb.id, v_amb.university)
  ON CONFLICT (ambassador_id) DO NOTHING;

  SELECT * INTO v_account
  FROM public.delegation_finance_accounts dfa
  WHERE dfa.ambassador_id = v_amb.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.finance_payments fp
    WHERE fp.ambassador_id = v_amb.id AND fp.status = 'pending_review'
  ) THEN
    RAISE EXCEPTION 'Cannot submit delegation while a payment receipt is pending admin review.' USING ERRCODE = '22023';
  END IF;

  v_snapshot := public._build_delegation_snapshot(v_amb.id);

  IF (v_snapshot->>'has_unresolved_fees')::BOOLEAN THEN
    RAISE EXCEPTION 'One or more tracks in your approved delegation have unresolved fees and cannot be billed yet.' USING ERRCODE = '22023';
  END IF;

  v_team_count := (v_snapshot->'counts'->>'team_count')::INTEGER;
  v_approved_team_members := (v_snapshot->'counts'->>'approved_team_members')::INTEGER;
  v_approved_solos := (v_snapshot->'counts'->>'approved_solos')::INTEGER;
  v_eligible_total := v_approved_team_members + v_approved_solos;
  v_billable_roster := v_snapshot->'billable_roster';

  IF v_eligible_total <= 0 THEN
    RAISE EXCEPTION 'No admin-approved billable students are in your delegation yet.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.delegation_revisions dr
    WHERE dr.ambassador_id = v_amb.id
      AND dr.status = 'submitted'
      AND dr.roster_snapshot = v_billable_roster
  ) THEN
    RAISE EXCEPTION 'This exact delegation roster has already been submitted and is awaiting admin acknowledgement.' USING ERRCODE = '23505';
  END IF;

  UPDATE public.delegation_revisions
  SET status = 'superseded'
  WHERE ambassador_id = v_amb.id
    AND status = 'submitted';

  SELECT coalesce(max(dr.revision_number), 0) + 1 INTO v_next_rev
  FROM public.delegation_revisions dr
  WHERE dr.ambassador_id = v_amb.id;

  INSERT INTO public.delegation_revisions (
    ambassador_id, revision_number, university,
    team_count, eligible_team_member_count, eligible_solo_count, eligible_member_count,
    roster_snapshot, fee_breakdown_snapshot, status, submitted_at
  ) VALUES (
    v_amb.id,
    v_next_rev,
    v_amb.university,
    v_team_count,
    v_approved_team_members,
    v_approved_solos,
    v_eligible_total,
    v_billable_roster,
    v_snapshot->'fee_breakdown',
    'submitted',
    v_now
  )
  RETURNING id INTO v_rev_id;

  UPDATE public.delegation_finance_accounts
  SET current_revision_id = v_rev_id,
      finance_status = 'submitted',
      has_unacknowledged_changes = FALSE,
      updated_at = v_now
  WHERE ambassador_id = v_amb.id;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_SUBMIT_DELEGATION_FINANCE',
    'delegation_finance',
    v_amb.id::text,
    jsonb_build_object(
      'university', v_amb.university,
      'revision_id', v_rev_id,
      'revision_number', v_next_rev,
      'eligible_team_member_count', v_approved_team_members,
      'eligible_solo_count', v_approved_solos,
      'eligible_member_count', v_eligible_total
    )
  );

  RETURN jsonb_build_object(
    'revision_id', v_rev_id,
    'revision_number', v_next_rev,
    'ambassador_id', v_amb.id,
    'university', v_amb.university,
    'eligible_team_member_count', v_approved_team_members,
    'eligible_solo_count', v_approved_solos,
    'eligible_member_count', v_eligible_total,
    'status', 'submitted',
    'submitted_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ambassador_submit_delegation_for_finance(UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.ambassador_submit_delegation_for_finance(UUID) TO service_role;

-- ── 8. Admin: acknowledge delegation revision & issue consolidated invoice ─
CREATE OR REPLACE FUNCTION public.admin_acknowledge_delegation_revision(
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
  v_amb_id UUID;
  v_amb public.ambassadors%rowtype;
  v_account public.delegation_finance_accounts%rowtype;
  v_rev public.delegation_revisions%rowtype;
  v_snapshot JSONB;
  v_live_eligible INTEGER;
  v_total_liability INTEGER;
  v_approved_paid INTEGER;
  v_delta INTEGER;
  v_voided_invoice_number TEXT;
  v_invoice public.finance_invoices%rowtype;
  v_has_invoice BOOLEAN := FALSE;
  v_rev_status TEXT;
  v_acc_status TEXT;
  v_clean_notes TEXT := nullif(btrim(coalesce(p_notes, '')), '');
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT * INTO v_admin
  FROM public.admin_profiles ap
  WHERE ap.id = p_admin_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  SELECT dr.ambassador_id INTO v_amb_id
  FROM public.delegation_revisions dr
  WHERE dr.id = p_revision_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delegation revision not found.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambassadors a
  WHERE a.id = v_amb_id
  FOR UPDATE;

  SELECT * INTO v_account
  FROM public.delegation_finance_accounts dfa
  WHERE dfa.ambassador_id = v_amb_id
  FOR UPDATE;

  SELECT * INTO v_rev
  FROM public.delegation_revisions dr
  WHERE dr.id = p_revision_id
  FOR UPDATE;

  IF v_rev.status <> 'submitted' THEN
    RAISE EXCEPTION 'This delegation revision has already been %.', v_rev.status USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.finance_payments fp
    WHERE fp.ambassador_id = v_amb_id AND fp.status = 'pending_review'
  ) THEN
    RAISE EXCEPTION 'Resolve the pending payment receipt before acknowledging a new delegation revision.' USING ERRCODE = '22023';
  END IF;

  v_snapshot := public._build_delegation_snapshot(v_amb_id);

  IF (v_snapshot->>'has_unresolved_fees')::BOOLEAN THEN
    RAISE EXCEPTION 'Cannot acknowledge: one or more billable tracks have unresolved fees.' USING ERRCODE = '22023';
  END IF;

  v_live_eligible := (v_snapshot->'counts'->>'approved_billable_total')::INTEGER;
  IF v_live_eligible <= 0 THEN
    RAISE EXCEPTION 'No approved billable students remain in this delegation.' USING ERRCODE = '22023';
  END IF;

  IF (v_snapshot->'billable_roster') IS DISTINCT FROM v_rev.roster_snapshot THEN
    RAISE EXCEPTION 'The delegation roster changed after revision #% was submitted. Ask the ambassador to submit an updated revision.', v_rev.revision_number USING ERRCODE = '22023';
  END IF;

  v_total_liability := (v_snapshot->>'live_liability_pkr')::INTEGER;

  -- Sum ALL approved payments for this ambassador (both historical team + delegation payments).
  SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_approved_paid
  FROM public.finance_payments fp
  WHERE fp.ambassador_id = v_amb_id
    AND fp.status = 'approved';

  v_delta := v_total_liability - v_approved_paid;

  -- Void any prior unpaid 'issued' invoices for this ambassador before issuing replacement.
  WITH voided AS (
    UPDATE public.finance_invoices fi
    SET status = 'voided',
        voided_at = v_now,
        void_reason = 'Superseded by delegation revision #' || v_rev.revision_number
    WHERE fi.ambassador_id = v_amb_id
      AND fi.status = 'issued'
    RETURNING fi.invoice_number
  )
  SELECT string_agg(invoice_number, ', ') INTO v_voided_invoice_number FROM voided;

  IF v_delta > 0 THEN
    v_rev_status := 'acknowledged';
    v_acc_status := 'acknowledged';

    UPDATE public.delegation_revisions
    SET computed_liability_pkr = v_total_liability,
        fee_breakdown_snapshot = v_snapshot->'fee_breakdown',
        status = v_rev_status,
        acknowledged_by = v_admin.id,
        acknowledged_at = v_now,
        notes = v_clean_notes
    WHERE id = v_rev.id;

    INSERT INTO public.finance_invoices (
      scope, team_id, revision_id, delegation_revision_id, ambassador_id,
      event_slug, event_title, member_count_snapshot, unit_fee_pkr_snapshot,
      fee_breakdown_snapshot, total_liability_snapshot_pkr, prior_approved_paid_pkr,
      amount_due_pkr, status, issued_by, issued_at
    ) VALUES (
      'delegation',
      NULL,
      NULL,
      v_rev.id,
      v_amb.id,
      'campus-delegation',
      coalesce(nullif(btrim(v_amb.university), ''), 'Campus') || ' Delegation',
      v_live_eligible,
      NULL,
      v_snapshot->'fee_breakdown',
      v_total_liability,
      v_approved_paid,
      v_delta,
      'issued',
      v_admin.id,
      v_now
    )
    RETURNING * INTO v_invoice;

    v_has_invoice := TRUE;

    UPDATE public.delegation_finance_accounts
    SET current_revision_id = v_rev.id,
        acknowledged_revision_id = v_rev.id,
        finance_status = v_acc_status,
        current_liability_pkr = v_total_liability,
        total_approved_paid_pkr = v_approved_paid,
        outstanding_balance_pkr = v_delta,
        overpaid_credit_pkr = 0,
        has_unacknowledged_changes = FALSE,
        updated_at = v_now
    WHERE ambassador_id = v_amb_id;
  ELSIF v_delta = 0 THEN
    v_rev_status := 'acknowledged';
    v_acc_status := 'settled';

    UPDATE public.delegation_revisions
    SET computed_liability_pkr = v_total_liability,
        fee_breakdown_snapshot = v_snapshot->'fee_breakdown',
        status = v_rev_status,
        acknowledged_by = v_admin.id,
        acknowledged_at = v_now,
        notes = v_clean_notes
    WHERE id = v_rev.id;

    UPDATE public.delegation_finance_accounts
    SET current_revision_id = v_rev.id,
        acknowledged_revision_id = v_rev.id,
        finance_status = v_acc_status,
        current_liability_pkr = v_total_liability,
        total_approved_paid_pkr = v_approved_paid,
        outstanding_balance_pkr = 0,
        overpaid_credit_pkr = 0,
        has_unacknowledged_changes = FALSE,
        updated_at = v_now
    WHERE ambassador_id = v_amb_id;
  ELSE
    v_rev_status := 'overpayment_review';
    v_acc_status := 'overpayment_review';

    UPDATE public.delegation_revisions
    SET computed_liability_pkr = v_total_liability,
        fee_breakdown_snapshot = v_snapshot->'fee_breakdown',
        status = v_rev_status,
        acknowledged_by = v_admin.id,
        acknowledged_at = v_now,
        notes = v_clean_notes
    WHERE id = v_rev.id;

    UPDATE public.delegation_finance_accounts
    SET current_revision_id = v_rev.id,
        acknowledged_revision_id = v_rev.id,
        finance_status = v_acc_status,
        current_liability_pkr = v_total_liability,
        total_approved_paid_pkr = v_approved_paid,
        outstanding_balance_pkr = 0,
        overpaid_credit_pkr = abs(v_delta),
        has_unacknowledged_changes = FALSE,
        updated_at = v_now
    WHERE ambassador_id = v_amb_id;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    coalesce(nullif(btrim(p_admin_email), ''), v_admin.email),
    CASE
      WHEN v_delta < 0 THEN 'DELEGATION_OVERPAYMENT_FLAGGED'
      WHEN v_has_invoice THEN 'ADMIN_ACKNOWLEDGE_DELEGATION_INVOICE'
      ELSE 'ADMIN_ACKNOWLEDGE_DELEGATION_SETTLED'
    END,
    'delegation_finance',
    v_amb_id::text,
    jsonb_build_object(
      'university', v_amb.university,
      'revision_id', v_rev.id,
      'revision_number', v_rev.revision_number,
      'eligible_member_count', v_live_eligible,
      'total_liability_pkr', v_total_liability,
      'prior_approved_paid_pkr', v_approved_paid,
      'delta_pkr', v_delta,
      'voided_invoice_number', v_voided_invoice_number,
      'invoice_id', CASE WHEN v_has_invoice THEN v_invoice.id ELSE NULL END,
      'invoice_number', CASE WHEN v_has_invoice THEN v_invoice.invoice_number ELSE NULL END
    )
  );

  RETURN jsonb_build_object(
    'scope', 'delegation',
    'ambassador_id', v_amb.id,
    'university', v_amb.university,
    'team_reference', v_amb.university || ' Delegation',
    'revision_id', v_rev.id,
    'revision_number', v_rev.revision_number,
    'revision_status', v_rev_status,
    'finance_status', v_acc_status,
    'eligible_member_count', v_live_eligible,
    'total_liability_pkr', v_total_liability,
    'total_approved_paid_pkr', v_approved_paid,
    'outstanding_balance_pkr', greatest(0, v_delta),
    'overpaid_credit_pkr', CASE WHEN v_delta < 0 THEN abs(v_delta) ELSE 0 END,
    'voided_invoice_number', v_voided_invoice_number,
    'invoice', CASE WHEN v_has_invoice THEN jsonb_build_object(
      'id', v_invoice.id,
      'scope', v_invoice.scope,
      'invoice_number', v_invoice.invoice_number,
      'event_slug', v_invoice.event_slug,
      'event_title', v_invoice.event_title,
      'member_count_snapshot', v_invoice.member_count_snapshot,
      'unit_fee_pkr_snapshot', v_invoice.unit_fee_pkr_snapshot,
      'fee_breakdown_snapshot', v_invoice.fee_breakdown_snapshot,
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

REVOKE ALL ON FUNCTION public.admin_acknowledge_delegation_revision(UUID, TEXT, UUID, TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_acknowledge_delegation_revision(UUID, TEXT, UUID, TEXT) TO service_role;

-- ── 9. Update payment submission & review RPCs to support both scopes ──────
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
  v_inv public.finance_invoices%rowtype;
  v_team public.teams%rowtype;
  v_team_acc public.team_finance_accounts%rowtype;
  v_del_acc public.delegation_finance_accounts%rowtype;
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

  SELECT * INTO v_inv
  FROM public.finance_invoices fi
  WHERE fi.id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.' USING ERRCODE = '22023';
  END IF;

  IF v_inv.ambassador_id <> v_amb.id THEN
    RAISE EXCEPTION 'You are not authorized to submit a payment for this invoice.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.status <> 'issued' THEN
    RAISE EXCEPTION 'This invoice is currently "%" and cannot accept a receipt.', v_inv.status USING ERRCODE = '22023';
  END IF;

  IF v_inv.scope = 'delegation' THEN
    SELECT * INTO v_del_acc
    FROM public.delegation_finance_accounts dfa
    WHERE dfa.ambassador_id = v_amb.id
    FOR UPDATE;

    IF v_del_acc.has_unacknowledged_changes OR EXISTS (
      SELECT 1 FROM public.delegation_revisions dr
      WHERE dr.ambassador_id = v_amb.id AND dr.status = 'submitted'
    ) THEN
      RAISE EXCEPTION 'The delegation changed after this invoice was issued. Submit and acknowledge the updated delegation before paying.' USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT * INTO v_team
    FROM public.teams t
    WHERE t.id = v_inv.team_id AND t.deleted_at IS NULL
    FOR UPDATE;

    SELECT * INTO v_team_acc
    FROM public.team_finance_accounts tfa
    WHERE tfa.team_id = v_inv.team_id
    FOR UPDATE;

    IF v_team_acc.has_unacknowledged_changes OR EXISTS (
      SELECT 1 FROM public.team_revisions tr
      WHERE tr.team_id = v_inv.team_id AND tr.status = 'submitted'
    ) THEN
      RAISE EXCEPTION 'The team was modified after this invoice was issued. Submit and acknowledge the updated team before paying.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.finance_payments (
    scope, invoice_id, team_id, ambassador_id, amount_pkr,
    payment_method, transaction_reference, paid_on, payer_name, notes,
    receipt_bucket, receipt_path, receipt_filename, receipt_mime_type, receipt_size_bytes,
    status, submitted_at
  ) VALUES (
    v_inv.scope,
    v_inv.id,
    v_inv.team_id,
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

  IF v_inv.scope = 'delegation' THEN
    UPDATE public.delegation_finance_accounts
    SET finance_status = 'payment_submitted',
        updated_at = v_now
    WHERE ambassador_id = v_amb.id;
  ELSE
    UPDATE public.team_finance_accounts
    SET finance_status = 'payment_submitted',
        updated_at = v_now
    WHERE team_id = v_inv.team_id;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    v_amb.email,
    'AMBASSADOR_SUBMIT_PAYMENT_RECEIPT',
    'finance_payment',
    v_pay.id::text,
    jsonb_build_object(
      'scope', v_inv.scope,
      'team_id', v_inv.team_id,
      'team_reference', coalesce(v_team.reference, v_amb.university || ' Delegation'),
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
      'scope', v_pay.scope,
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
    'team_reference', coalesce(v_team.reference, v_amb.university || ' Delegation'),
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
  v_pay public.finance_payments%rowtype;
  v_inv public.finance_invoices%rowtype;
  v_team public.teams%rowtype;
  v_team_acc public.team_finance_accounts%rowtype;
  v_del_acc public.delegation_finance_accounts%rowtype;
  v_has_del_acc BOOLEAN := FALSE;
  v_amb public.ambassadors%rowtype;
  v_decision TEXT := lower(btrim(coalesce(p_decision, '')));
  v_reason TEXT := nullif(btrim(coalesce(p_rejection_reason, '')), '');
  v_approved_paid INTEGER := 0;
  v_liability INTEGER := 0;
  v_outstanding INTEGER := 0;
  v_overpaid INTEGER := 0;
  v_acc_status TEXT;
  v_team_paid INTEGER := 0;
  v_team_out INTEGER := 0;
  v_team_over INTEGER := 0;
  v_team_status TEXT;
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

  SELECT * INTO v_pay
  FROM public.finance_payments fp
  WHERE fp.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found.' USING ERRCODE = '22023';
  END IF;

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
  WHERE a.id = v_pay.ambassador_id
  FOR UPDATE;

  IF v_pay.team_id IS NOT NULL THEN
    SELECT * INTO v_team FROM public.teams t WHERE t.id = v_pay.team_id FOR UPDATE;
    SELECT * INTO v_team_acc FROM public.team_finance_accounts tfa WHERE tfa.team_id = v_pay.team_id FOR UPDATE;
  END IF;

  SELECT * INTO v_del_acc
  FROM public.delegation_finance_accounts dfa
  WHERE dfa.ambassador_id = v_pay.ambassador_id
  FOR UPDATE;
  v_has_del_acc := FOUND;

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

    -- Keep team_finance_accounts updated for team-scoped invoices.
    IF v_pay.scope = 'team' AND v_team_acc.team_id IS NOT NULL THEN
      SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_team_paid
      FROM public.finance_payments fp
      WHERE fp.team_id = v_pay.team_id AND fp.status = 'approved';

      v_team_out := greatest(0, v_team_acc.current_liability_pkr - v_team_paid);
      v_team_over := greatest(0, v_team_paid - v_team_acc.current_liability_pkr);
      v_team_status := CASE
        WHEN v_team_over > 0 THEN 'overpayment_review'
        WHEN v_team_out = 0 THEN 'settled'
        ELSE 'acknowledged'
      END;

      UPDATE public.team_finance_accounts
      SET total_approved_paid_pkr = v_team_paid,
          outstanding_balance_pkr = v_team_out,
          overpaid_credit_pkr = v_team_over,
          finance_status = v_team_status,
          updated_at = v_now
      WHERE team_id = v_pay.team_id;
    END IF;

    -- Always recalculate cumulative delegation payments across ALL approved payments for this ambassador.
    SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_approved_paid
    FROM public.finance_payments fp
    WHERE fp.ambassador_id = v_pay.ambassador_id
      AND fp.status = 'approved';

    IF v_has_del_acc THEN
      v_liability := v_del_acc.current_liability_pkr;
      v_outstanding := greatest(0, v_liability - v_approved_paid);
      v_overpaid := greatest(0, v_approved_paid - v_liability);
      v_acc_status := CASE
        WHEN v_del_acc.acknowledged_revision_id IS NULL THEN v_del_acc.finance_status
        WHEN v_overpaid > 0 THEN 'overpayment_review'
        WHEN v_outstanding = 0 THEN 'settled'
        ELSE 'acknowledged'
      END;

      UPDATE public.delegation_finance_accounts
      SET total_approved_paid_pkr = v_approved_paid,
          outstanding_balance_pkr = v_outstanding,
          overpaid_credit_pkr = v_overpaid,
          finance_status = v_acc_status,
          updated_at = v_now
      WHERE ambassador_id = v_pay.ambassador_id;
    ELSIF v_pay.scope = 'team' THEN
      v_liability := v_team_acc.current_liability_pkr;
      v_outstanding := v_team_out;
      v_overpaid := v_team_over;
      v_acc_status := v_team_status;
    END IF;
  ELSE
    UPDATE public.finance_payments
    SET status = 'rejected',
        reviewed_by = v_admin.id,
        reviewed_at = v_now,
        rejection_reason = left(v_reason, 1000)
    WHERE id = v_pay.id;

    UPDATE public.finance_invoices
    SET status = 'issued'
    WHERE id = v_inv.id;

    IF v_pay.scope = 'team' AND v_team_acc.team_id IS NOT NULL THEN
      UPDATE public.team_finance_accounts
      SET finance_status = 'acknowledged',
          updated_at = v_now
      WHERE team_id = v_pay.team_id;
    END IF;

    IF v_has_del_acc THEN
      UPDATE public.delegation_finance_accounts
      SET finance_status = CASE WHEN v_del_acc.acknowledged_revision_id IS NULL THEN v_del_acc.finance_status ELSE 'acknowledged' END,
          updated_at = v_now
      WHERE ambassador_id = v_pay.ambassador_id;

      v_approved_paid := v_del_acc.total_approved_paid_pkr;
      v_liability := v_del_acc.current_liability_pkr;
      v_outstanding := v_del_acc.outstanding_balance_pkr;
      v_overpaid := v_del_acc.overpaid_credit_pkr;
      v_acc_status := CASE WHEN v_del_acc.acknowledged_revision_id IS NULL THEN v_del_acc.finance_status ELSE 'acknowledged' END;
    ELSIF v_pay.scope = 'team' THEN
      v_approved_paid := v_team_acc.total_approved_paid_pkr;
      v_liability := v_team_acc.current_liability_pkr;
      v_outstanding := v_team_acc.outstanding_balance_pkr;
      v_overpaid := v_team_acc.overpaid_credit_pkr;
      v_acc_status := 'acknowledged';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, details)
  VALUES (
    coalesce(nullif(btrim(p_admin_email), ''), v_admin.email),
    CASE WHEN v_decision = 'approved' THEN 'ADMIN_APPROVE_PAYMENT' ELSE 'ADMIN_REJECT_PAYMENT' END,
    'finance_payment',
    v_pay.id::text,
    jsonb_build_object(
      'scope', v_pay.scope,
      'team_id', v_pay.team_id,
      'team_reference', coalesce(v_team.reference, v_amb.university || ' Delegation'),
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
    'scope', v_pay.scope,
    'decision', v_decision,
    'rejection_reason', v_reason,
    'amount_pkr', v_pay.amount_pkr,
    'transaction_reference', v_pay.transaction_reference,
    'invoice_id', v_inv.id,
    'invoice_number', v_inv.invoice_number,
    'event_title', v_inv.event_title,
    'team_id', v_pay.team_id,
    'team_reference', coalesce(v_team.reference, v_amb.university || ' Delegation'),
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

-- ── 10. Admin: delegation finance overview & revision detail ───────────────
CREATE OR REPLACE FUNCTION public.get_admin_delegation_finance_overview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team_mgmt_open BOOLEAN;
  v_unresolved_tracks JSONB;
  v_delegations JSONB;
  v_deliveries JSONB;
  v_total_liability BIGINT := 0;
  v_total_collected BIGINT := 0;
  v_total_outstanding BIGINT := 0;
  v_pending_acks BIGINT := 0;
  v_pending_payments BIGINT := 0;
  v_overpayments BIGINT := 0;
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

  SELECT coalesce(jsonb_agg(
    (public.get_ambassador_delegation_finance(a.id))
    ORDER BY a.university ASC, a.full_name ASC
  ), '[]'::jsonb)
  INTO v_delegations
  FROM public.ambassadors a
  WHERE a.status = 'approved'
    AND a.deleted_at IS NULL;

  SELECT
    coalesce(sum((d->'delegation'->'finance_account'->>'current_liability_pkr')::BIGINT), 0),
    coalesce(sum((d->'delegation'->'finance_account'->>'total_approved_paid_pkr')::BIGINT), 0),
    coalesce(sum((d->'delegation'->'finance_account'->>'outstanding_balance_pkr')::BIGINT), 0),
    count(*) FILTER (WHERE (d->'delegation'->'finance_account'->>'finance_status') = 'overpayment_review')
  INTO v_total_liability, v_total_collected, v_total_outstanding, v_overpayments
  FROM jsonb_array_elements(v_delegations) d;

  SELECT count(*) INTO v_pending_acks
  FROM public.delegation_revisions dr
  WHERE dr.status = 'submitted';

  SELECT count(*) INTO v_pending_payments
  FROM public.finance_payments fp
  WHERE fp.status = 'pending_review';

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
    'summary', jsonb_build_object(
      'total_liability_pkr', v_total_liability,
      'total_collected_pkr', v_total_collected,
      'total_outstanding_pkr', v_total_outstanding,
      'pending_acknowledgements', v_pending_acks,
      'pending_payment_reviews', v_pending_payments,
      'overpayment_cases', v_overpayments
    ),
    'delegations', v_delegations,
    'email_deliveries', v_deliveries
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_delegation_finance_overview() FROM public;
GRANT EXECUTE ON FUNCTION public.get_admin_delegation_finance_overview() TO service_role;

CREATE OR REPLACE FUNCTION public.get_admin_delegation_revision_detail(p_revision_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rev public.delegation_revisions%rowtype;
  v_amb public.ambassadors%rowtype;
  v_account public.delegation_finance_accounts%rowtype;
  v_snapshot JSONB;
  v_approved_paid INTEGER;
  v_projected_liability INTEGER;
BEGIN
  SELECT * INTO v_rev
  FROM public.delegation_revisions dr
  WHERE dr.id = p_revision_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delegation revision not found.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_amb FROM public.ambassadors a WHERE a.id = v_rev.ambassador_id;
  SELECT * INTO v_account FROM public.delegation_finance_accounts dfa WHERE dfa.ambassador_id = v_rev.ambassador_id;
  v_snapshot := public._build_delegation_snapshot(v_rev.ambassador_id);

  SELECT coalesce(sum(fp.amount_pkr), 0)::INTEGER INTO v_approved_paid
  FROM public.finance_payments fp
  WHERE fp.ambassador_id = v_rev.ambassador_id
    AND fp.status = 'approved';

  v_projected_liability := (v_snapshot->>'live_liability_pkr')::INTEGER;

  RETURN jsonb_build_object(
    'revision', row_to_json(v_rev)::jsonb,
    'ambassador', jsonb_build_object(
      'id', v_amb.id,
      'full_name', v_amb.full_name,
      'email', v_amb.email,
      'university', v_amb.university,
      'referral_code', v_amb.referral_code
    ),
    'live_delegation', v_snapshot,
    'finance_account', row_to_json(v_account)::jsonb,
    'approved_paid_pkr', v_approved_paid,
    'projected_liability_pkr', v_projected_liability,
    'projected_delta_pkr', CASE WHEN v_projected_liability IS NOT NULL THEN v_projected_liability - v_approved_paid ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_delegation_revision_detail(UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.get_admin_delegation_revision_detail(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
