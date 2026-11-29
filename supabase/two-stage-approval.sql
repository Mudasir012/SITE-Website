-- CITE 2026 — two-stage approval (ambassador endorses, admin approves)
-- Run once in Supabase → SQL Editor after teams-reference.sql. Safe to re-run.
--
-- Before: an ambassador "approving" wrote status = 'approved', which made the
-- person a participant immediately — counting toward capacity and triggering an
-- approval email — with no admin involvement.
--
-- After:
--   pending  → submitted, nobody has reviewed
--   endorsed → *ambassador* approved; NOT a participant yet, no email, no capacity
--   approved → *admin* approved; the only state that counts and emails
--   rejected → declined by either party
--   waitlisted / disqualified unchanged

-- ── 1. Widen the status constraints ────────────────────────────────────────
alter table public.registrations drop constraint if exists registrations_status_check;
alter table public.registrations add constraint registrations_status_check
  check (status in ('pending', 'endorsed', 'approved', 'rejected', 'waitlisted'));

alter table public.teams drop constraint if exists teams_status_check;
alter table public.teams add constraint teams_status_check
  check (status in ('pending', 'endorsed', 'approved', 'rejected', 'waitlisted', 'disqualified'));

create index if not exists idx_reg_endorsed
  on public.registrations(status) where status = 'endorsed' and deleted_at is null;

create index if not exists idx_teams_endorsed
  on public.teams(status) where status = 'endorsed' and deleted_at is null;

-- ── 2. Ambassador review writes `endorsed`, never `approved` ────────────────
create or replace function public.ambassador_review_referral(
  p_registration_id uuid,
  p_decision text
)
returns table (id uuid, status text, ambassador_reviewed_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amb public.ambassadors%rowtype;
  v_reg public.registrations%rowtype;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_target   text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to review referrals.' using errcode = '42501';
  end if;

  if v_decision not in ('approved', 'rejected') then
    raise exception 'Review decision must be approved or rejected.' using errcode = '22023';
  end if;

  select a.* into v_amb
  from public.ambassadors a
  where a.user_id = auth.uid() and a.status = 'approved' and a.deleted_at is null
  limit 1;

  if not found then
    raise exception 'No approved ambassador profile is linked to this account.' using errcode = '42501';
  end if;

  select r.* into v_reg
  from public.registrations r
  where r.id = p_registration_id
    and r.deleted_at is null
    and upper(r.referral_code) = upper(v_amb.referral_code)
  limit 1;

  if not found then
    raise exception 'That registration is not linked to your referral code.' using errcode = '42501';
  end if;

  -- An ambassador can endorse from pending, or withdraw an endorsement while the
  -- admin has not confirmed yet.
  if v_reg.status not in ('pending', 'endorsed') then
    raise exception 'This registration has already been decided and cannot be changed here.' using errcode = '22023';
  end if;

  if v_reg.team_id is not null then
    raise exception 'Review the whole team instead of an individual member.' using errcode = '22023';
  end if;

  v_target := case when v_decision = 'approved' then 'endorsed' else 'rejected' end;

  update public.registrations r
  set status = v_target,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = now(),
      updated_at = now()
  where r.id = v_reg.id;

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    v_amb.email,
    'AMBASSADOR_REVIEW_REFERRAL',
    'registration',
    v_reg.id::text,
    jsonb_build_object(
      'decision', v_decision,
      'resulting_status', v_target,
      'previous_status', v_reg.status,
      'participant', v_reg.full_name,
      'participant_email', v_reg.user_email,
      'event', coalesce(v_reg.event_name, v_reg.event_slug),
      'ambassador', v_amb.full_name,
      'ambassador_code', v_amb.referral_code
    )
  );

  return query
  select r.id, r.status, r.ambassador_reviewed_at
  from public.registrations r
  where r.id = v_reg.id;
end;
$$;

revoke all on function public.ambassador_review_referral(uuid, text) from public;
grant execute on function public.ambassador_review_referral(uuid, text) to authenticated;

-- ── 3. Team review likewise writes `endorsed` ──────────────────────────────
create or replace function public.ambassador_review_team(p_team_id uuid, p_decision text)
returns table (id uuid, status text, ambassador_reviewed_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amb public.ambassadors%rowtype;
  v_team public.teams%rowtype;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_target text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to review teams.' using errcode = '42501';
  end if;

  if v_decision not in ('approved', 'rejected') then
    raise exception 'Review decision must be approved or rejected.' using errcode = '22023';
  end if;

  select a.* into v_amb
  from public.ambassadors a
  where a.user_id = auth.uid() and a.status = 'approved' and a.deleted_at is null
  limit 1;

  if not found then
    raise exception 'No approved ambassador profile is linked to this account.' using errcode = '42501';
  end if;

  select t.* into v_team
  from public.teams t
  where t.id = p_team_id
    and t.deleted_at is null
    and upper(t.referral_code) = upper(v_amb.referral_code)
  limit 1;

  if not found then
    raise exception 'That team is not linked to your referral code.' using errcode = '42501';
  end if;

  if v_team.status not in ('pending', 'endorsed') then
    raise exception 'This team has already been decided and cannot be changed here.' using errcode = '22023';
  end if;

  v_target := case when v_decision = 'approved' then 'endorsed' else 'rejected' end;

  update public.teams t
  set status = v_target,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = now(),
      updated_at = now()
  where t.id = v_team.id;

  -- Only members that are still awaiting a decision move with the team.
  update public.registrations r
  set status = v_target,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = now(),
      updated_at = now()
  where r.team_id = v_team.id
    and r.deleted_at is null
    and r.status in ('pending', 'endorsed');

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    v_amb.email,
    'AMBASSADOR_REVIEW_TEAM',
    'team',
    v_team.id::text,
    jsonb_build_object(
      'decision', v_decision,
      'resulting_status', v_target,
      'previous_status', v_team.status,
      'team_reference', public.team_reference(v_team.id),
      'event', v_team.event_slug,
      'ambassador', v_amb.full_name,
      'ambassador_code', v_amb.referral_code
    )
  );

  return query
  select t.id, t.status, t.ambassador_reviewed_at
  from public.teams t
  where t.id = v_team.id;
end;
$$;

revoke all on function public.ambassador_review_team(uuid, text) from public;
grant execute on function public.ambassador_review_team(uuid, text) to authenticated;

-- ── 4. Ambassador-facing counts gain an endorsed bucket ────────────────────
-- `approved_referrals` keeps meaning "confirmed by admin"; `endorsed_referrals`
-- is what the ambassador has approved but the admin has not confirmed yet.
drop function if exists public.get_ambassador_dashboard();

create function public.get_ambassador_dashboard()
returns table (
  id uuid,
  full_name text,
  email text,
  university text,
  referral_code text,
  total_referrals bigint,
  pending_referrals bigint,
  endorsed_referrals bigint,
  approved_referrals bigint,
  rejected_referrals bigint,
  waitlisted_referrals bigint,
  rank_position integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_amb public.ambassadors%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in to access the ambassador portal.' using errcode = '42501';
  end if;

  select a.* into v_amb
  from public.ambassadors a
  where a.user_id = auth.uid() and a.status = 'approved' and a.deleted_at is null
  limit 1;

  if not found then
    raise exception 'No approved ambassador profile is linked to this account.' using errcode = '42501';
  end if;

  return query
  with counts as (
    select
      upper(r.referral_code) as code,
      count(*)::bigint as total,
      count(*) filter (where r.status = 'pending')::bigint as pending,
      count(*) filter (where r.status = 'endorsed')::bigint as endorsed,
      count(*) filter (where r.status = 'approved')::bigint as approved,
      count(*) filter (where r.status = 'rejected')::bigint as rejected,
      count(*) filter (where r.status = 'waitlisted')::bigint as waitlisted
    from public.registrations r
    where r.deleted_at is null
      and r.referral_code is not null
      and r.is_leader is distinct from false
    group by upper(r.referral_code)
  ),
  ranked as (
    select
      a.id,
      (rank() over (order by coalesce(c.total, 0) desc, a.full_name asc))::integer as rank_pos
    from public.ambassadors a
    left join counts c on c.code = upper(a.referral_code)
    where a.status = 'approved' and a.deleted_at is null
  )
  select
    v_amb.id,
    v_amb.full_name,
    v_amb.email,
    v_amb.university,
    v_amb.referral_code,
    coalesce(c.total, 0)::bigint,
    coalesce(c.pending, 0)::bigint,
    coalesce(c.endorsed, 0)::bigint,
    coalesce(c.approved, 0)::bigint,
    coalesce(c.rejected, 0)::bigint,
    coalesce(c.waitlisted, 0)::bigint,
    coalesce(rk.rank_pos, 0)
  from (select 1) one
  left join counts c on c.code = upper(v_amb.referral_code)
  left join ranked rk on rk.id = v_amb.id;
end;
$$;

revoke all on function public.get_ambassador_dashboard() from public;
grant execute on function public.get_ambassador_dashboard() to authenticated;

-- ── 5. Admin queue count ───────────────────────────────────────────────────
create or replace function public.admin_endorsed_count()
returns bigint
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return (
    select count(*)
    from public.registrations r
    where r.deleted_at is null
      and r.status = 'endorsed'
      and (r.team_id is null or r.is_leader = true)
  );
end;
$$;

revoke all on function public.admin_endorsed_count() from public;
grant execute on function public.admin_endorsed_count() to authenticated;

-- ── 6. Backfill: ambassador-approved rows become endorsed ──────────────────
-- Anything an ambassador approved before this migration is NOT an admin
-- approval, so it returns to the admin queue.
update public.registrations
set status = 'endorsed', updated_at = now()
where status = 'approved'
  and ambassador_reviewed_by is not null
  and deleted_at is null;

update public.teams
set status = 'endorsed', updated_at = now()
where status = 'approved'
  and ambassador_reviewed_by is not null
  and deleted_at is null;

notify pgrst, 'reload schema';
