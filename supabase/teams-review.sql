-- CITE 2026 — ambassador review of teams + team-aware referral list
-- Run once in Supabase → SQL Editor after teams-registration.sql. Safe to re-run.

-- ── 1. Teams an ambassador can review, with members embedded ────────────────
drop function if exists public.get_ambassador_teams();
create function public.get_ambassador_teams()
returns table (
  id uuid,
  name text,
  event_slug text,
  event_name text,
  university text,
  status text,
  member_count integer,
  leader_name text,
  leader_email text,
  leader_phone text,
  created_at timestamptz,
  ambassador_reviewed_at timestamptz,
  members jsonb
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
  select
    t.id,
    t.name,
    t.event_slug,
    coalesce(e.title, t.event_slug, 'CITE 2026 Event') as event_name,
    t.university,
    t.status,
    t.member_count,
    lead.full_name,
    t.leader_email,
    lead.phone,
    t.created_at,
    t.ambassador_reviewed_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', r.id,
            'full_name', r.full_name,
            'user_email', r.user_email,
            'phone', r.phone,
            'cnic', r.cnic,
            'is_leader', r.is_leader
          )
          order by r.is_leader desc, r.created_at asc
        )
        from public.registrations r
        where r.team_id = t.id and r.deleted_at is null
      ),
      '[]'::jsonb
    )
  from public.teams t
  left join public.registrations lead on lead.id = t.leader_registration_id
  left join public.event_tracks e on e.slug = t.event_slug and e.deleted_at is null
  where t.deleted_at is null
    and upper(t.referral_code) = upper(v_amb.referral_code)
  order by t.created_at desc
  limit 300;
end;
$$;

revoke all on function public.get_ambassador_teams() from public;
grant execute on function public.get_ambassador_teams() to authenticated;

-- ── 2. Ambassador approves or rejects a whole team ──────────────────────────
drop function if exists public.ambassador_review_team(uuid, text);
create function public.ambassador_review_team(p_team_id uuid, p_decision text)
returns table (id uuid, status text, ambassador_reviewed_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amb public.ambassadors%rowtype;
  v_team public.teams%rowtype;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_capacity integer;
  v_taken integer;
  v_size integer;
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

  if v_team.status not in ('pending') then
    raise exception 'This team has already been reviewed.' using errcode = '22023';
  end if;

  select count(*) into v_size
  from public.registrations r
  where r.team_id = v_team.id and r.deleted_at is null;

  -- Team approval must respect the track capacity.
  if v_decision = 'approved' then
    select t.capacity into v_capacity
    from public.event_tracks t
    where t.slug = v_team.event_slug and t.deleted_at is null;

    if v_capacity is not null then
      select count(*) into v_taken
      from public.registrations r
      where r.event_slug = v_team.event_slug
        and r.status = 'approved'
        and r.deleted_at is null;

      if v_taken + v_size > v_capacity then
        v_decision := 'waitlisted';
      end if;
    end if;
  end if;

  update public.teams t
  set status = v_decision,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = now(),
      updated_at = now()
  where t.id = v_team.id;

  update public.registrations r
  set status = v_decision,
      ambassador_reviewed_by = v_amb.id,
      ambassador_reviewed_at = now(),
      updated_at = now()
  where r.team_id = v_team.id
    and r.deleted_at is null
    and r.status = 'pending';

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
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

  return query
  select t.id, t.status, t.ambassador_reviewed_at
  from public.teams t
  where t.id = v_team.id;
end;
$$;

revoke all on function public.ambassador_review_team(uuid, text) from public;
grant execute on function public.ambassador_review_team(uuid, text) to authenticated;

-- ── 3. Add team context to the referral list ───────────────────────────────
drop function if exists public.get_ambassador_referrals();
create function public.get_ambassador_referrals()
returns table (
  id uuid,
  full_name text,
  user_email text,
  phone text,
  cnic text,
  university text,
  event_name text,
  event_slug text,
  status text,
  created_at timestamptz,
  ambassador_reviewed_at timestamptz,
  team_id uuid,
  team_name text,
  is_leader boolean,
  team_size integer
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
  select
    r.id,
    r.full_name,
    r.user_email,
    r.phone,
    r.cnic,
    r.university,
    coalesce(nullif(r.event_name, ''), e.title, r.event_slug, 'CITE 2026 Event') as event_name,
    r.event_slug,
    r.status,
    r.created_at,
    r.ambassador_reviewed_at,
    r.team_id,
    t.name,
    r.is_leader,
    coalesce(t.member_count, 1)
  from public.registrations r
  left join public.event_tracks e on e.slug = r.event_slug and e.deleted_at is null
  left join public.teams t on t.id = r.team_id
  where r.deleted_at is null
    and upper(r.referral_code) = upper(v_amb.referral_code)
  order by r.created_at desc
  limit 500;
end;
$$;

revoke all on function public.get_ambassador_referrals() from public;
grant execute on function public.get_ambassador_referrals() to authenticated;

notify pgrst, 'reload schema';
