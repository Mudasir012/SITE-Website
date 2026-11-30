-- CITE 2026 — Finance & Team Management Database Foundation
-- Run once in Supabase -> SQL Editor after finance-event-fees.sql. Safe to re-run.
--
-- Creates:
--   1. public.site_settings.team_management_open (separate from registration_open)
--   2. Scoped trg_registration_window update allowing authorized team-management
--      inserts while keeping public registration gated strictly by registration_open
--   3. Cumulative finance tables:
--        - public.team_finance_accounts
--        - public.team_revisions
--        - public.finance_invoices (with sequence finance_invoices_seq)
--        - public.finance_payments
--   4. Concurrency / idempotency partial unique indexes & financial CHECK rules
--   5. Strict RLS policies (no direct client writes; service_role mutates via RPCs)
--   6. Private Supabase Storage bucket `payment-receipts` (3 MB max, image/PDF only)

-- ── 1. Separate admin-controlled Team Management window ────────────────────
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS team_management_open BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.enforce_registration_window()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  -- Authorized ambassador team-management member additions set a transaction-local
  -- flag inside a service_role SECURITY DEFINER RPC and require team_management_open.
  IF NEW.team_id IS NOT NULL
     AND current_setting('cite.team_management_insert', true) = 'on'
     AND coalesce(
       (SELECT s.team_management_open FROM public.site_settings s WHERE s.id = 1),
       FALSE
     ) THEN
    RETURN NEW;
  END IF;

  IF coalesce(
    (SELECT s.registration_open FROM public.site_settings s WHERE s.id = 1),
    FALSE
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Registration is not open yet.' USING ERRCODE = '22023';
END;
$$;

-- ── 2. Sequence for race-free invoice numbers ──────────────────────────────
CREATE SEQUENCE IF NOT EXISTS public.finance_invoices_seq;

-- ── 3. Team Finance Accounts (1 row per team; lock anchor & cumulative ledger) ─
CREATE TABLE IF NOT EXISTS public.team_finance_accounts (
  team_id UUID PRIMARY KEY REFERENCES public.teams(id) ON DELETE RESTRICT,
  ambassador_id UUID NOT NULL REFERENCES public.ambassadors(id) ON DELETE RESTRICT,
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
  CONSTRAINT team_finance_accounts_balance_consistency CHECK (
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

CREATE INDEX IF NOT EXISTS idx_team_finance_accounts_ambassador
  ON public.team_finance_accounts(ambassador_id);

CREATE INDEX IF NOT EXISTS idx_team_finance_accounts_status
  ON public.team_finance_accounts(finance_status);

-- ── 4. Team Revisions (immutable roster & fee snapshots per submission) ────
CREATE TABLE IF NOT EXISTS public.team_revisions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  revision_number INTEGER NOT NULL CHECK (revision_number > 0),
  ambassador_id UUID NOT NULL REFERENCES public.ambassadors(id) ON DELETE RESTRICT,
  event_slug TEXT NOT NULL,
  event_title TEXT NOT NULL,
  eligible_member_count INTEGER NOT NULL CHECK (eligible_member_count > 0),
  roster_snapshot JSONB NOT NULL,
  unit_fee_pkr INTEGER CHECK (unit_fee_pkr IS NULL OR unit_fee_pkr >= 0),
  computed_liability_pkr INTEGER CHECK (computed_liability_pkr IS NULL OR computed_liability_pkr >= 0),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'superseded', 'acknowledged', 'overpayment_review')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_by UUID REFERENCES public.admin_profiles(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ,
  notes TEXT,
  CONSTRAINT uq_team_revisions_number UNIQUE (team_id, revision_number),
  CONSTRAINT team_revisions_liability_math CHECK (
    unit_fee_pkr IS NULL
    OR computed_liability_pkr IS NULL
    OR computed_liability_pkr = eligible_member_count * unit_fee_pkr
  )
);

CREATE INDEX IF NOT EXISTS idx_team_revisions_team
  ON public.team_revisions(team_id, revision_number DESC);

-- At most one active unacknowledged submission per team.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_pending_revision_per_team
  ON public.team_revisions(team_id)
  WHERE status = 'submitted';

-- Link current/acknowledged revision FKs on team_finance_accounts safely.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_tfa_current_revision'
  ) THEN
    ALTER TABLE public.team_finance_accounts
      ADD CONSTRAINT fk_tfa_current_revision
      FOREIGN KEY (current_revision_id) REFERENCES public.team_revisions(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_tfa_acknowledged_revision'
  ) THEN
    ALTER TABLE public.team_finance_accounts
      ADD CONSTRAINT fk_tfa_acknowledged_revision
      FOREIGN KEY (acknowledged_revision_id) REFERENCES public.team_revisions(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ── 5. Finance Invoices (immutable historical bills) ───────────────────────
CREATE TABLE IF NOT EXISTS public.finance_invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_number TEXT NOT NULL UNIQUE
    DEFAULT ('INV-2026-' || lpad(nextval('public.finance_invoices_seq')::text, 4, '0')),
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  revision_id UUID NOT NULL REFERENCES public.team_revisions(id) ON DELETE RESTRICT,
  ambassador_id UUID NOT NULL REFERENCES public.ambassadors(id) ON DELETE RESTRICT,
  event_slug TEXT NOT NULL,
  event_title TEXT NOT NULL,
  member_count_snapshot INTEGER NOT NULL CHECK (member_count_snapshot > 0),
  unit_fee_pkr_snapshot INTEGER NOT NULL CHECK (unit_fee_pkr_snapshot >= 0),
  total_liability_snapshot_pkr INTEGER NOT NULL CHECK (total_liability_snapshot_pkr >= 0),
  prior_approved_paid_pkr INTEGER NOT NULL CHECK (prior_approved_paid_pkr >= 0),
  amount_due_pkr INTEGER NOT NULL CHECK (amount_due_pkr > 0),
  status TEXT NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'payment_submitted', 'paid', 'voided')),
  issued_by UUID NOT NULL REFERENCES public.admin_profiles(id) ON DELETE RESTRICT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  CONSTRAINT finance_invoices_liability_math CHECK (
    total_liability_snapshot_pkr = member_count_snapshot * unit_fee_pkr_snapshot
  ),
  CONSTRAINT finance_invoices_net_due_math CHECK (
    total_liability_snapshot_pkr > prior_approved_paid_pkr
    AND amount_due_pkr = total_liability_snapshot_pkr - prior_approved_paid_pkr
  )
);

CREATE INDEX IF NOT EXISTS idx_finance_invoices_team
  ON public.finance_invoices(team_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_finance_invoices_ambassador
  ON public.finance_invoices(ambassador_id, issued_at DESC);

-- Prevent duplicate active invoices for the same revision or two open invoices for one team.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_invoice_per_revision
  ON public.finance_invoices(revision_id)
  WHERE status <> 'voided';

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_invoice_per_team
  ON public.finance_invoices(team_id)
  WHERE status IN ('issued', 'payment_submitted');

-- ── 6. Finance Payments (all receipt submissions & rejections preserved) ───
CREATE TABLE IF NOT EXISTS public.finance_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id UUID NOT NULL REFERENCES public.finance_invoices(id) ON DELETE RESTRICT,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  ambassador_id UUID NOT NULL REFERENCES public.ambassadors(id) ON DELETE RESTRICT,
  amount_pkr INTEGER NOT NULL CHECK (amount_pkr > 0),
  payment_method TEXT NOT NULL
    CHECK (payment_method IN ('bank_transfer', 'jazzcash', 'easypaisa', 'cash_deposit', 'other')),
  transaction_reference TEXT NOT NULL,
  paid_on DATE NOT NULL,
  payer_name TEXT,
  notes TEXT,
  receipt_bucket TEXT NOT NULL DEFAULT 'payment-receipts',
  receipt_path TEXT NOT NULL,
  receipt_filename TEXT NOT NULL,
  receipt_mime_type TEXT NOT NULL
    CHECK (receipt_mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  receipt_size_bytes INTEGER NOT NULL
    CHECK (receipt_size_bytes > 0 AND receipt_size_bytes <= 3145728),
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'rejected')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID REFERENCES public.admin_profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  CONSTRAINT finance_payments_rejection_requires_reason CHECK (
    status <> 'rejected' OR nullif(btrim(coalesce(rejection_reason, '')), '') IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_finance_payments_team
  ON public.finance_payments(team_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_finance_payments_invoice
  ON public.finance_payments(invoice_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_finance_payments_status
  ON public.finance_payments(status, submitted_at DESC);

-- Allow unlimited rejected history rows, but at most one pending or approved payment per invoice.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_payment_per_invoice
  ON public.finance_payments(invoice_id)
  WHERE status IN ('pending_review', 'approved');

-- ── 7. Strict RLS & Privileges (no direct client writes) ───────────────────
ALTER TABLE public.team_finance_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.team_finance_accounts FROM public, anon, authenticated;
REVOKE ALL ON TABLE public.team_revisions FROM public, anon, authenticated;
REVOKE ALL ON TABLE public.finance_invoices FROM public, anon, authenticated;
REVOKE ALL ON TABLE public.finance_payments FROM public, anon, authenticated;

REVOKE ALL ON SEQUENCE public.finance_invoices_seq FROM public, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.finance_invoices_seq TO service_role;

GRANT SELECT ON TABLE public.team_finance_accounts TO authenticated, service_role;
GRANT SELECT ON TABLE public.team_revisions TO authenticated, service_role;
GRANT SELECT ON TABLE public.finance_invoices TO authenticated, service_role;
GRANT SELECT ON TABLE public.finance_payments TO authenticated, service_role;

GRANT INSERT, UPDATE, DELETE ON TABLE public.team_finance_accounts TO service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.team_revisions TO service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.finance_invoices TO service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.finance_payments TO service_role;

DROP POLICY IF EXISTS "Admins can view team finance accounts" ON public.team_finance_accounts;
CREATE POLICY "Admins can view team finance accounts" ON public.team_finance_accounts
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Ambassadors can view own team finance accounts" ON public.team_finance_accounts;
CREATE POLICY "Ambassadors can view own team finance accounts" ON public.team_finance_accounts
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

DROP POLICY IF EXISTS "Admins can view team revisions" ON public.team_revisions;
CREATE POLICY "Admins can view team revisions" ON public.team_revisions
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Ambassadors can view own team revisions" ON public.team_revisions;
CREATE POLICY "Ambassadors can view own team revisions" ON public.team_revisions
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

DROP POLICY IF EXISTS "Admins can view finance invoices" ON public.finance_invoices;
CREATE POLICY "Admins can view finance invoices" ON public.finance_invoices
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Ambassadors can view own finance invoices" ON public.finance_invoices;
CREATE POLICY "Ambassadors can view own finance invoices" ON public.finance_invoices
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

DROP POLICY IF EXISTS "Admins can view finance payments" ON public.finance_payments;
CREATE POLICY "Admins can view finance payments" ON public.finance_payments
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Ambassadors can view own finance payments" ON public.finance_payments;
CREATE POLICY "Ambassadors can view own finance payments" ON public.finance_payments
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

-- ── 8. Private Supabase Storage bucket for payment receipts (3 MB max) ─────
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'payment-receipts',
      'payment-receipts',
      FALSE,
      3145728,
      ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = FALSE,
      file_size_limit = 3145728,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
