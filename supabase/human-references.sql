-- CITE 2026 — human-readable sequential references
-- Run once in Supabase → SQL Editor after two-stage-approval.sql. Safe to re-run.
--
-- Replaces the derived 8-hex identifiers with readable sequential numbers:
--   teams         → T-001, T-002, …
--   registrations → P-001, P-002, …
--
-- Ambassador referral codes are deliberately unchanged: they are already shared
-- publicly and changing them would break existing links.
--
-- Existing rows are numbered in creation order, so old records get the low
-- numbers. New rows take the next value from the sequence.

-- ── 1. Sequences ───────────────────────────────────────────────────────────
create sequence if not exists public.teams_reference_seq;
create sequence if not exists public.registrations_reference_seq;

-- ── 2. Columns ─────────────────────────────────────────────────────────────
alter table public.teams add column if not exists reference text;
alter table public.registrations add column if not exists reference text;
alter table public.registrations add column if not exists vehicle_details jsonb;

create unique index if not exists idx_teams_reference
  on public.teams(reference) where reference is not null;

create unique index if not exists idx_reg_reference
  on public.registrations(reference) where reference is not null;

-- ── 3. Backfill existing rows in creation order ────────────────────────────
-- Un-numbered rows are appended AFTER the highest number already in use, so a
-- re-run can never hand out a reference that is already taken.
with base as (
  select coalesce(
    (select max((regexp_replace(reference, '^T-', ''))::bigint)
       from public.teams where reference ~ '^T-[0-9]+$'),
    0
  ) as max_ref
),
numbered as (
  select t.id,
         'T-' || lpad((b.max_ref + row_number() over (order by t.created_at, t.id))::text, 3, '0') as ref
  from public.teams t
  cross join base b
  where t.reference is null
)
update public.teams t
set reference = n.ref
from numbered n
where t.id = n.id;

with base as (
  select coalesce(
    (select max((regexp_replace(reference, '^P-', ''))::bigint)
       from public.registrations where reference ~ '^P-[0-9]+$'),
    0
  ) as max_ref
),
numbered as (
  select r.id,
         'P-' || lpad((b.max_ref + row_number() over (order by r.created_at, r.id))::text, 3, '0') as ref
  from public.registrations r
  cross join base b
  where r.reference is null
)
update public.registrations r
set reference = n.ref
from numbered n
where r.id = n.id;

-- Pin the sequences past the highest number actually used (not the row count,
-- which can be lower than the max when there are gaps).
do $$
declare
  v_team_max bigint;
  v_reg_max bigint;
begin
  select max((regexp_replace(reference, '^T-', ''))::bigint)
    into v_team_max
    from public.teams
    where reference ~ '^T-[0-9]+$';

  if v_team_max is null then
    perform setval('public.teams_reference_seq', 1, false);
  else
    perform setval('public.teams_reference_seq', v_team_max, true);
  end if;

  select max((regexp_replace(reference, '^P-', ''))::bigint)
    into v_reg_max
    from public.registrations
    where reference ~ '^P-[0-9]+$';

  if v_reg_max is null then
    perform setval('public.registrations_reference_seq', 1, false);
  else
    perform setval('public.registrations_reference_seq', v_reg_max, true);
  end if;
end $$;

-- ── 4. Assign automatically on insert ──────────────────────────────────────
alter table public.teams
  alter column reference
  set default ('T-' || lpad(nextval('public.teams_reference_seq')::text, 3, '0'));

alter table public.registrations
  alter column reference
  set default ('P-' || lpad(nextval('public.registrations_reference_seq')::text, 3, '0'));

-- ── 5. Team lookup helper now returns the stored reference ─────────────────
-- Kept for callers that only have an id. Falls back to the old derived code if
-- a row somehow has no reference yet.
create or replace function public.team_reference(p_id uuid)
returns text
language sql
stable
as $$
  select coalesce(
    (select t.reference from public.teams t where t.id = p_id),
    'T-' || upper(substr(replace(p_id::text, '-', ''), 1, 4))
  );
$$;

revoke all on function public.team_reference(uuid) from public;
grant execute on function public.team_reference(uuid) to anon, authenticated;

-- ── 6. Solo registration returns its P-number ──────────────────────────────
-- Return type changes uuid → text, so the function is replaced rather than
-- patched in place.
drop function if exists public.register_for_event(text, text, text, text, text, text, text, text);
drop function if exists public.register_for_event(text, text, text, text, text, text, text, text, jsonb);

create function public.register_for_event(
  p_full_name text,
  p_user_email text,
  p_phone text,
  p_cnic text,
  p_referral_code text,
  p_event_slug text,
  p_event_name text,
  p_university text default null,
  p_vehicle_details jsonb default null
)
returns text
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
  v_vehicle jsonb := case
    when jsonb_typeof(p_vehicle_details) = 'object' then p_vehicle_details
    else null
  end;
  v_capacity integer;
  v_taken integer;
  v_status text := 'pending';
  v_ref   text;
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

  -- An ambassador is mandatory: every entry must be reviewable by a person.
  if v_code is null then
    raise exception 'Please select your ambassador.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.ambassadors
    where upper(referral_code) = v_code and status = 'approved' and deleted_at is null
  ) then
    raise exception 'That ambassador is not available. Please pick another.' using errcode = '22023';
  end if;

  -- The Auto Show requires a vehicle; any supplied vehicle must be complete.
  if v_slug = 'auto-show' and v_vehicle is null then
    raise exception 'Enter your vehicle details to register for the Auto Show.' using errcode = '22023';
  end if;

  if v_vehicle is not null then
    if btrim(coalesce(v_vehicle->>'model', '')) = ''
       or btrim(coalesce(v_vehicle->>'registrationNumber', '')) = '' then
      raise exception 'Enter the vehicle model and registration number.' using errcode = '22023';
    end if;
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
    event_slug, event_name, referral_code, status, vehicle_details
  ) values (
    v_name, v_email, v_phone, v_cnic, v_uni, null,
    v_slug, left(v_event, 160), v_code, v_status, v_vehicle
  )
  returning registrations.reference into v_ref;

  return v_ref;
end;
$$;

revoke all on function public.register_for_event(text, text, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.register_for_event(text, text, text, text, text, text, text, text, jsonb) to anon, authenticated;

-- ── 7. Ambassador lists expose the readable references ─────────────────────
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
    t.reference,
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
            'reference', r.reference,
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

drop function if exists public.get_ambassador_referrals();

create function public.get_ambassador_referrals()
returns table (
  id uuid,
  reference text,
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
    r.reference,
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
    t.reference,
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

-- ── 8. Team registration returns the T-number ──────────────────────────────
create or replace function public.register_team_for_event(p_payload jsonb)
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
  v_team_ref text;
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

  -- An ambassador is mandatory for teams as well.
  if v_code is null then
    raise exception 'Please select your ambassador.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.ambassadors
    where upper(referral_code) = v_code and status = 'approved' and deleted_at is null
  ) then
    raise exception 'That ambassador is not available. Please pick another.' using errcode = '22023';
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
    leader_email, event_slug, referral_code, university, member_count, status
  ) values (
    v_email, v_slug, v_code, v_uni, v_count, v_status
  )
  returning id, teams.reference into v_team_id, v_team_ref;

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

  return query select v_team_id, v_lead_id, v_team_ref;
end;
$$;

revoke all on function public.register_team_for_event(jsonb) from public;
grant execute on function public.register_team_for_event(jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
