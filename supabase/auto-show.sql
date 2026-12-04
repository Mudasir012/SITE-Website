-- CITE 2026 — Auto Show vehicle entries
-- Run once in the Supabase SQL Editor after human-references.sql. Safe to re-run.
--
-- The Auto Show is a registrable solo event, not a stall. An exhibitor registers
-- one vehicle and supplies its details alongside their own.

-- ── 1. Store the vehicle payload ───────────────────────────────────────────
alter table public.registrations
  add column if not exists vehicle_details jsonb;

-- The Auto Show migration also needs the track-kind column from track-kind.sql.
alter table public.event_tracks
  add column if not exists kind text not null default 'competition';

-- ── 2. Auto Show is a solo competition ─────────────────────────────────────
insert into public.event_tracks (slug, kind, min_team_size, max_team_size)
values ('auto-show', 'competition', 1, 1)
on conflict (slug) do update
  set kind = 'competition',
      min_team_size = 1,
      max_team_size = 1,
      registration_open = true,
      updated_at = now();

-- ── 3. register_for_event accepts vehicle details ──────────────────────────
-- The argument count changes from 8 to 9, so drop the old overload first:
-- CREATE OR REPLACE would otherwise create a second, ambiguous function.
drop function if exists public.register_for_event(text, text, text, text, text, text, text, text);

create or replace function public.register_for_event(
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

notify pgrst, 'reload schema';
