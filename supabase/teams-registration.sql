-- CITE 2026 — team registrations, institution selection, team review
-- Run once in Supabase → SQL Editor after event-tracks.sql. Safe to re-run.

-- ── 1. Teams become first-class, keyed by event slug ───────────────────────
alter table public.teams add column if not exists event_slug text;
alter table public.teams add column if not exists referral_code text;
alter table public.teams add column if not exists university text;
alter table public.teams add column if not exists leader_registration_id uuid;
alter table public.teams add column if not exists member_count integer not null default 1;
alter table public.teams add column if not exists ambassador_reviewed_by uuid
  references public.ambassadors(id) on delete set null;
alter table public.teams add column if not exists ambassador_reviewed_at timestamptz;

-- Public/team registrations do not set the legacy event_id.
alter table public.teams alter column event_id drop not null;

alter table public.teams drop constraint if exists teams_status_check;
alter table public.teams add constraint teams_status_check
  check (status in ('pending', 'approved', 'rejected', 'waitlisted', 'disqualified'));

create index if not exists idx_teams_event_slug
  on public.teams(event_slug) where deleted_at is null;
create index if not exists idx_teams_referral_upper
  on public.teams(upper(referral_code)) where deleted_at is null;
create index if not exists idx_reg_team_id
  on public.registrations(team_id) where team_id is not null and deleted_at is null;

grant select, insert, update on public.teams to authenticated;

-- ── 2. Institutions come only from approved ambassadors ────────────────────
drop function if exists public.list_public_institutions();
create function public.list_public_institutions()
returns table (university text)
language sql
stable
security definer
set search_path = public
as $$
  select distinct btrim(a.university) as university
  from public.ambassadors a
  where a.status = 'approved'
    and a.deleted_at is null
    and coalesce(btrim(a.university), '') <> ''
  order by 1;
$$;

revoke all on function public.list_public_institutions() from public;
grant execute on function public.list_public_institutions() to anon, authenticated;

-- ── 3. Solo registration: now stores the chosen institution ────────────────
drop function if exists public.register_for_event(text, text, text, text, text, text, text);

create function public.register_for_event(
  p_full_name text,
  p_user_email text,
  p_phone text,
  p_cnic text,
  p_referral_code text,
  p_event_slug text,
  p_event_name text,
  p_university text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name  text := btrim(coalesce(p_full_name, ''));
  v_email text := lower(btrim(coalesce(p_user_email, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_cnic  text := regexp_replace(coalesce(p_cnic, ''), '\D', '', 'g');
  v_code  text := nullif(upper(btrim(coalesce(p_referral_code, ''))), '');
  v_slug  text := nullif(btrim(coalesce(p_event_slug, '')), '');
  v_event text := nullif(btrim(coalesce(p_event_name, '')), '');
  v_uni   text := nullif(btrim(coalesce(p_university, '')), '');
  v_capacity integer;
  v_taken integer;
  v_status text := 'pending';
  v_id    uuid;
begin
  if length(v_name) < 3 then
    raise exception 'Please enter your full name.' using errcode = '22023';
  end if;

  if v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Please enter a valid email address.' using errcode = '22023';
  end if;

  if length(v_phone) = 12 and v_phone like '92%' then
    v_phone := '0' || right(v_phone, 10);
  end if;

  if v_phone !~ '^03[0-9]{9}$' then
    raise exception 'Please enter a valid Pakistani mobile number (03XX-XXXXXXX).' using errcode = '22023';
  end if;

  if length(v_cnic) <> 13 then
    raise exception 'Please enter a valid 13-digit CNIC number.' using errcode = '22023';
  end if;

  if v_slug is null or v_event is null then
    raise exception 'Event information is missing.' using errcode = '22023';
  end if;

  if v_uni is null then
    raise exception 'Please select your institution.' using errcode = '22023';
  end if;

  if v_uni is not null and not exists (
    select 1 from public.ambassadors a
    where a.status = 'approved'
      and a.deleted_at is null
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

  if v_code is not null and not exists (
    select 1 from public.ambassadors
    where upper(referral_code) = v_code and status = 'approved' and deleted_at is null
  ) then
    v_code := null;
  end if;

  if exists (
    select 1 from public.registrations
    where lower(user_email) = v_email and event_slug = v_slug and deleted_at is null
  ) then
    raise exception 'This email is already registered for this event.' using errcode = '23505';
  end if;

  select t.capacity into v_capacity
  from public.event_tracks t
  where t.slug = v_slug and t.deleted_at is null;

  if v_capacity is not null then
    select count(*) into v_taken
    from public.registrations r
    where r.event_slug = v_slug and r.status = 'approved' and r.deleted_at is null;

    if v_taken >= v_capacity then
      v_status := 'waitlisted';
    end if;
  end if;

  insert into public.registrations (
    full_name, user_email, phone, cnic, university, roll_number,
    event_slug, event_name, referral_code, status
  ) values (
    v_name, v_email, v_phone, v_cnic, v_uni, null,
    v_slug, left(v_event, 160), v_code, v_status
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.register_for_event(text, text, text, text, text, text, text, text) from public;
grant execute on function public.register_for_event(text, text, text, text, text, text, text, text) to anon, authenticated;

-- ── 4. Team registration: one team row + lead + members as registrations ───
drop function if exists public.register_team_for_event(jsonb);

create function public.register_team_for_event(p_payload jsonb)
returns table (team_id uuid, lead_registration_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug   text := nullif(btrim(coalesce(p_payload->>'event_slug', '')), '');
  v_event  text := nullif(btrim(coalesce(p_payload->>'event_name', '')), '');
  v_code   text := nullif(upper(btrim(coalesce(p_payload->>'referral_code', ''))), '');
  v_uni    text := nullif(btrim(coalesce(p_payload->>'university', '')), '');
  v_name   text := nullif(btrim(coalesce(p_payload->>'team_name', '')), '');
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

  if v_name is null or length(v_name) < 2 then
    raise exception 'Enter a team name.' using errcode = '22023';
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

  insert into public.teams (
    name, leader_email, event_slug, referral_code, university,
    member_count, status
  ) values (
    v_name,
    lower(btrim(coalesce(v_lead->>'email', ''))),
    v_slug, v_code, v_uni, v_count, v_status
  )
  returning id into v_team_id;

  -- Lead
  v_email := lower(btrim(coalesce(v_lead->>'email', '')));
  v_phone := regexp_replace(coalesce(v_lead->>'phone', ''), '\D', '', 'g');
  v_cnic  := regexp_replace(coalesce(v_lead->>'cnic', ''), '\D', '', 'g');

  if length(btrim(coalesce(v_lead->>'full_name', ''))) < 3 then
    raise exception 'Enter the team lead''s full name.' using errcode = '22023';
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

  insert into public.registrations (
    full_name, user_email, phone, cnic, university, roll_number,
    event_slug, event_name, referral_code, status, team_id, is_leader
  ) values (
    btrim(v_lead->>'full_name'), v_email, v_phone, v_cnic, v_uni, null,
    v_slug, left(v_event, 160), v_code, v_status, v_team_id, true
  )
  returning id into v_lead_id;

  update public.teams set leader_registration_id = v_lead_id where id = v_team_id;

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

  return query select v_team_id, v_lead_id;
end;
$$;

revoke all on function public.register_team_for_event(jsonb) from public;
grant execute on function public.register_team_for_event(jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
