-- CITE 2026 — teams are identified by a system reference, not a name
-- Run once in Supabase → SQL Editor after teams-review.sql. Safe to re-run.
--
-- Teams no longer collect a user-entered name. Each team is identified by
-- `public.team_reference(uuid)`, a stable short code derived from the row id
-- (e.g. TM-4F2A9C1B). The `name` column is kept nullable so historical rows that
-- do have one are preserved.

-- ── 1. The name is no longer required ──────────────────────────────────────
alter table public.teams alter column name drop not null;

-- Stop blank strings from masquerading as a name.
update public.teams set name = null where btrim(coalesce(name, '')) = '';

-- ── 2. Stable reference derived from the id ────────────────────────────────
create or replace function public.team_reference(p_id uuid)
returns text
language sql
immutable
as $$
  select 'TM-' || upper(substr(replace(p_id::text, '-', ''), 1, 8));
$$;

revoke all on function public.team_reference(uuid) from public;
grant execute on function public.team_reference(uuid) to anon, authenticated;

-- ── 3. Team registration no longer takes a name ────────────────────────────
drop function if exists public.register_team_for_event(jsonb);

create function public.register_team_for_event(p_payload jsonb)
returns table (team_id uuid, lead_registration_id uuid, reference text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug   text := nullif(btrim(coalesce(p_payload->>'event_slug', '')), '');
  v_event  text := nullif(btrim(coalesce(p_payload->>'event_name', '')), '');
  v_code   text := nullif(upper(btrim(coalesce(p_payload->>'referral_code', ''))), '');
  v_uni    text := nullif(btrim(coalesce(p_payload->>'university', '')), '');
  v_lead   jsonb := p_payload->'lead';
  v_members jsonb := coalesce(p_payload->'members', '[]'::jsonb);
  v_max    integer;
  v_min    integer;
  v_capacity integer;
  v_taken  integer;
  v_status text := 'pending';
  v_count  integer;
  v_team_id uuid;
  v_lead_id uuid;
  v_member  jsonb;
  v_email  text;
  v_phone  text;
  v_cnic   text;
begin
  if v_slug is null or v_event is null then
    raise exception 'Event information is missing.' using errcode = '22023';
  end if;

  if v_lead is null or jsonb_typeof(v_lead) <> 'object' then
    raise exception 'Team lead details are required.' using errcode = '22023';
  end if;

  if v_uni is null then
    raise exception 'Please select your institution.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.ambassadors a
    where a.status = 'approved' and a.deleted_at is null
      and lower(btrim(a.university)) = lower(v_uni)
  ) then
    raise exception 'Please select an institution from the list.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.event_tracks t
    where t.slug = v_slug and t.deleted_at is null and t.registration_open = false
  ) then
    raise exception 'Registration for this event is closed.' using errcode = '22023';
  end if;

  select t.min_team_size, t.max_team_size, t.capacity
  into v_min, v_max, v_capacity
  from public.event_tracks t
  where t.slug = v_slug and t.deleted_at is null;

  v_count := jsonb_array_length(v_members) + 1;

  if v_max is not null and v_count > v_max then
    raise exception 'This event allows at most % team members.', v_max using errcode = '22023';
  end if;

  if v_min is not null and v_count < v_min then
    raise exception 'This event requires at least % team members.', v_min using errcode = '22023';
  end if;

  -- Validate the lead before creating anything.
  v_email := lower(btrim(coalesce(v_lead->>'email', '')));
  v_phone := regexp_replace(coalesce(v_lead->>'phone', ''), '\D', '', 'g');
  v_cnic  := regexp_replace(coalesce(v_lead->>'cnic', ''), '\D', '', 'g');

  if length(btrim(coalesce(v_lead->>'full_name', ''))) < 3 then
    raise exception 'Enter the team lead''s full name.' using errcode = '22023';
  end if;
  if v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Enter a valid email address for the team lead.' using errcode = '22023';
  end if;
  if length(v_phone) = 12 and v_phone like '92%' then
    v_phone := '0' || right(v_phone, 10);
  end if;
  if v_phone !~ '^03[0-9]{9}$' then
    raise exception 'Enter a valid mobile number for the team lead.' using errcode = '22023';
  end if;
  if length(v_cnic) <> 13 then
    raise exception 'Enter a valid 13-digit CNIC for the team lead.' using errcode = '22023';
  end if;

  if v_code is not null and not exists (
    select 1 from public.ambassadors
    where upper(referral_code) = v_code and status = 'approved' and deleted_at is null
  ) then
    v_code := null;
  end if;

  if v_capacity is not null then
    select count(*) into v_taken
    from public.registrations r
    where r.event_slug = v_slug and r.status = 'approved' and r.deleted_at is null;

    if v_taken + v_count > v_capacity then
      v_status := 'waitlisted';
    end if;
  end if;

  -- No name: the system reference is derived from the generated id.
  insert into public.teams (
    leader_email, event_slug, referral_code, university, member_count, status
  ) values (
    v_email, v_slug, v_code, v_uni, v_count, v_status
  )
  returning id into v_team_id;

  -- Lead
  insert into public.registrations (
    full_name, user_email, phone, cnic, university, roll_number,
    event_slug, event_name, referral_code, status, team_id, is_leader
  ) values (
    btrim(v_lead->>'full_name'), v_email, v_phone, v_cnic, v_uni, null,
    v_slug, left(v_event, 160), v_code, v_status, v_team_id, true
  )
  returning id into v_lead_id;

  update public.teams
  set leader_registration_id = v_lead_id
  where id = v_team_id;

  -- Members
  for v_member in select * from jsonb_array_elements(v_members)
  loop
    v_email := lower(btrim(coalesce(v_member->>'email', '')));
    v_phone := regexp_replace(coalesce(v_member->>'phone', ''), '\D', '', 'g');
    v_cnic  := regexp_replace(coalesce(v_member->>'cnic', ''), '\D', '', 'g');

    if length(btrim(coalesce(v_member->>'full_name', ''))) < 3 then
      raise exception 'Enter a full name for every team member.' using errcode = '22023';
    end if;
    if v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
      raise exception 'Enter a valid email for every team member.' using errcode = '22023';
    end if;
    if length(v_phone) = 12 and v_phone like '92%' then
      v_phone := '0' || right(v_phone, 10);
    end if;
    if v_phone !~ '^03[0-9]{9}$' then
      raise exception 'Enter a valid mobile number for every team member.' using errcode = '22023';
    end if;
    if length(v_cnic) <> 13 then
      raise exception 'Enter a valid 13-digit CNIC for every team member.' using errcode = '22023';
    end if;

    insert into public.registrations (
      full_name, user_email, phone, cnic, university, roll_number,
      event_slug, event_name, referral_code, status, team_id, is_leader
    ) values (
      btrim(v_member->>'full_name'), v_email, v_phone, v_cnic, v_uni, null,
      v_slug, left(v_event, 160), v_code, v_status, v_team_id, false
    );
  end loop;

  return query select v_team_id, v_lead_id, public.team_reference(v_team_id);
end;
$$;

revoke all on function public.register_team_for_event(jsonb) from public;
grant execute on function public.register_team_for_event(jsonb) to anon, authenticated;

-- ── 4. Ambassador team list returns the reference instead of a name ────────
drop function if exists public.get_ambassador_teams();

create function public.get_ambassador_teams()
returns table (
  id uuid,
  reference text,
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
    public.team_reference(t.id),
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
            'is_leader', r.is_leader,
            'status', r.status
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

-- ── 5. Referral list returns the reference too ─────────────────────────────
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
  team_reference text,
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
    case when r.team_id is null then null else public.team_reference(r.team_id) end,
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

-- ── 6. Team review audit uses the reference ────────────────────────────────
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
      'team_reference', public.team_reference(v_team.id),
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

notify pgrst, 'reload schema';
