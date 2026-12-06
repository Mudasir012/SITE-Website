-- CITE 2026 — re-sync the human-readable reference sequences.
-- Run this in the Supabase SQL Editor if new registrations start failing with:
--   duplicate key value violates unique constraint "idx_reg_reference"
--   Key (reference)=(P-100) already exists.
--
-- It is safe to re-run at any time: the next registration/team receives the
-- highest existing number + 1.

do $$
declare
  v_reg_max bigint;
  v_team_max bigint;
begin
  select max((regexp_replace(reference, '^P-', ''))::bigint)
    into v_reg_max
    from public.registrations
    where reference ~ '^P-[0-9]+$';

  if v_reg_max is null then
    perform setval('public.registrations_reference_seq', 1, false);
  else
    perform setval('public.registrations_reference_seq', v_reg_max, true);
  end if;

  select max((regexp_replace(reference, '^T-', ''))::bigint)
    into v_team_max
    from public.teams
    where reference ~ '^T-[0-9]+$';

  if v_team_max is null then
    perform setval('public.teams_reference_seq', 1, false);
  else
    perform setval('public.teams_reference_seq', v_team_max, true);
  end if;
end $$;
