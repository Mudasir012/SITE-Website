-- CITE 2026 — Admin-Configurable Finance Payment Accounts
-- Run once in Supabase -> SQL Editor. Safe to re-run.
--
-- Adds site_settings.payment_accounts JSONB array storing multiple payment
-- destinations configured by admin (payment_type, account_number, account_name)
-- and displayed to ambassadors when paying invoices.

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS payment_accounts JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'site_settings_payment_accounts_array_chk'
  ) THEN
    ALTER TABLE public.site_settings
      ADD CONSTRAINT site_settings_payment_accounts_array_chk
      CHECK (jsonb_typeof(payment_accounts) = 'array');
  END IF;
END $$;
