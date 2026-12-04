-- CITE 2026 — Admin registrations: server-side list, facets, and atomic review.
-- Run once in the Supabase SQL Editor after the existing migrations.
-- Safe to re-run: indexes use IF NOT EXISTS and functions use CREATE OR REPLACE.

-- ── Indexes for the admin list ──────────────────────────────────────────────
create index if not exists idx_reg_admin_created
  on public.registrations (created_at desc, id)
  where deleted_at is null;

create index if not exists idx_reg_admin_university
  on public.registrations (university, created_at desc)
  where deleted_at is null;

create index if not exists idx_reg_admin_status
  on public.registrations (status, created_at desc)
  where deleted_at is null;

create index if not exists idx_reg_admin_event_status
  on public.registrations (event_slug, status, created_at desc)
  where deleted_at is null;

-- ── List: one row per entry (solo or team lead) ─────────────────────────────
-- Search, filters, sorting, counting and pagination all happen in Postgres so
-- the browser never filters a page after the fact. `total_participants` counts
-- every person (team members included) for the same filters, which lets the UI
-- say "12 entries · 30 participants".
create or replace function public.admin_list_registrations(
  p_search text default '',
  p_status text default 'all',
  p_event_slug text default 'all',
  p_university text default 'all',
  p_entry text default 'all',
  p_sort_by text default 'created_at',
  p_sort_order text default 'desc',
  p_page integer default 1,
  p_limit integer default 10
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_search text := btrim(coalesce(p_search, ''));
  v_status text := lower(coalesce(nullif(btrim(p_status), ''), 'all'));
  v_event text := coalesce(nullif(btrim(p_event_slug), ''), 'all');
  v_university text := coalesce(nullif(btrim(p_university), ''), 'all');
  v_entry text := lower(coalesce(nullif(btrim(p_entry), ''), 'all'));
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 200));
  v_offset integer;
  v_sort_col text;
  v_sort_dir text;
  v_order text;
  v_digits text;
  v_team_ref text;
  v_person_ref text;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  if v_entry not in ('all', 'solo', 'team') then
    v_entry := 'all';
  end if;

  -- "t1", "T-1" and "T-001" all resolve to the stored T-001 form. An
  -- unprefixed number is ambiguous, so it is tried as both a team and a person.
  if v_search ~* '^[tp]\s*-?\s*[0-9]{1,4}$' then
    v_digits := lpad((regexp_replace(v_search, '[^0-9]', '', 'g'))::integer::text, 3, '0');
    if v_search ~* '^t' then
      v_team_ref := 'T-' || v_digits;
    else
      v_person_ref := 'P-' || v_digits;
    end if;
  elsif v_search ~ '^[0-9]{1,4}$' then
    v_digits := lpad(v_search::integer::text, 3, '0');
    v_team_ref := 'T-' || v_digits;
    v_person_ref := 'P-' || v_digits;
  end if;

  v_offset := (v_page - 1) * v_limit;

  v_sort_col := case lower(coalesce(p_sort_by, 'created_at'))
    when 'full_name' then 'full_name'
    when 'university' then 'university'
    when 'status' then 'status'
    when 'event_name' then 'event_name'
    else 'created_at'
  end;
  v_sort_dir := case when lower(coalesce(p_sort_order, 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_order := format('e.%I %s nulls last, e.id %s', v_sort_col, v_sort_dir, v_sort_dir);

  execute format($query$
    with team_matches as (
      -- Searching a member's name should still surface the team's one entry.
      select distinct m.team_id
      from public.registrations m
      where m.deleted_at is null
        and m.team_id is not null
        and $5 <> ''
        and (
          m.full_name ilike '%%' || $5 || '%%'
          or m.user_email ilike '%%' || $5 || '%%'
          or coalesce(m.reference, '') ilike '%%' || $5 || '%%'
        )
    ),
    base as (
      select
        r.*,
        t.reference as team_reference,
        t.leader_registration_id as team_leader_registration_id,
        case
          when r.team_id is null then 1
          else (
            select count(*)::integer
            from public.registrations m
            where m.team_id = r.team_id
              and m.deleted_at is null
          )
        end as team_member_count,
        a.full_name as reviewer_name,
        a.referral_code as reviewer_referral
      from public.registrations r
      left join public.teams t
        on t.id = r.team_id and t.deleted_at is null
      left join public.ambassadors a
        on a.id = r.ambassador_reviewed_by
      where r.deleted_at is null
        and ($1 = 'all' or r.status = $1)
        and ($2 = 'all' or r.event_slug = $2)
        and ($3 = 'all' or btrim(coalesce(r.university, '')) = $3)
        and (
          $4 = 'all'
          or ($4 = 'solo' and r.team_id is null)
          or ($4 = 'team' and r.team_id is not null)
        )
        and (
          $5 = ''
          or r.full_name ilike '%%' || $5 || '%%'
          or r.user_email ilike '%%' || $5 || '%%'
          or coalesce(r.university, '') ilike '%%' || $5 || '%%'
          or coalesce(r.roll_number, '') ilike '%%' || $5 || '%%'
          or coalesce(r.cnic, '') ilike '%%' || $5 || '%%'
          or coalesce(r.event_name, '') ilike '%%' || $5 || '%%'
          or coalesce(r.reference, '') ilike '%%' || $5 || '%%'
          or coalesce(t.reference, '') ilike '%%' || $5 || '%%'
          or coalesce(t.leader_email, '') ilike '%%' || $5 || '%%'
          or ($9 is not null and t.reference = $9)
          or ($10 is not null and r.reference = $10)
          or r.team_id in (select team_id from team_matches)
        )
    ),
    entries as (
      -- One row per entry: a solo registration, or the best available team
      -- representative (leader flag first, then the team's stored leader id).
      select distinct on (
        case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end
      ) *
      from base
      order by
        case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end,
        (is_leader is true) desc,
        (id = team_leader_registration_id) desc,
        created_at,
        id
    ),
    entry_total as (
      select count(*)::bigint as total from entries
    ),
    participant_total as (
      select count(*)::bigint as total from base
    ),
    paged as (
      select
        e.*,
        row_number() over (order by %s) as row_num
      from entries e
      order by %s
      limit $6 offset $7
    )
    select jsonb_build_object(
      'items', coalesce(
        (select jsonb_agg(
          to_jsonb(p) - 'row_num' - 'team_leader_registration_id'
          order by p.row_num
        ) from paged p),
        '[]'::jsonb
      ),
      'total_entries', (select total from entry_total),
      'total_participants', (select total from participant_total),
      'page', $8,
      'limit', $6,
      'total_pages', greatest(1, ceil((select total from entry_total)::numeric / $6)::integer)
    )
  $query$, v_order, v_order)
  into v_result
  using v_status, v_event, v_university, v_entry, v_search, v_limit, v_offset, v_page,
        v_team_ref, v_person_ref;

  return v_result;
end;
$$;

revoke all on function public.admin_list_registrations(text, text, text, text, text, text, text, integer, integer) from public;
grant execute on function public.admin_list_registrations(text, text, text, text, text, text, text, integer, integer) to authenticated;

-- ── Facets: full institution list + status counts ──────────────────────────
create or replace function public.admin_registration_facets()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  with base as (
    select
      r.id,
      r.team_id,
      r.status,
      btrim(coalesce(r.university, '')) as university,
      r.is_leader,
      t.leader_registration_id,
      r.created_at
    from public.registrations r
    left join public.teams t
      on t.id = r.team_id and t.deleted_at is null
    where r.deleted_at is null
  ),
  entries as (
    -- Match the list: one representative row per entry.
    select distinct on (
      case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end
    ) status, university
    from base
    order by
      case when team_id is null then 'solo:' || id::text else 'team:' || team_id::text end,
      (is_leader is true) desc,
      (id = leader_registration_id) desc,
      created_at,
      id
  ),
  universities as (
    select university, count(*)::bigint as entry_count
    from entries
    where university <> ''
    group by university
    order by university
  ),
  statuses as (
    select status, count(*)::bigint as entry_count
    from entries
    group by status
  )
  select jsonb_build_object(
    'universities', coalesce(
      (select jsonb_agg(
        jsonb_build_object('name', university, 'count', entry_count)
        order by university
      ) from universities),
      '[]'::jsonb
    ),
    'status_counts', coalesce(
      (select jsonb_object_agg(status, entry_count) from statuses),
      '{}'::jsonb
    ),
    'total_entries', (select count(*) from entries)
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_registration_facets() from public;
grant execute on function public.admin_registration_facets() to authenticated;

-- ── Atomic review: one registration ────────────────────────────────────────
-- Capacity check + status update + audit log in one transaction. The advisory
-- lock serialises approvals for the same event so two admins cannot take the
-- last seats at the same time.
create or replace function public.admin_review_registration(
  p_id uuid,
  p_status text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_email text;
  v_reg public.registrations%rowtype;
  v_requested text := lower(coalesce(nullif(btrim(p_status), ''), ''));
  v_final text;
  v_note text := nullif(btrim(coalesce(p_notes, '')), '');
  v_capacity integer;
  v_approved bigint;
  v_auto boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  v_final := v_requested;

  if v_final not in ('approved', 'rejected', 'waitlisted') then
    raise exception 'Status must be approved, rejected or waitlisted.' using errcode = '22023';
  end if;

  select email into v_admin_email
  from public.admin_profiles
  where id = auth.uid();

  select * into v_reg
  from public.registrations
  where id = p_id and deleted_at is null
  for update;

  if not found then
    raise exception 'Registration not found.' using errcode = 'P0002';
  end if;

  -- Team rows normally go through admin_review_team. This function still
  -- supports a single member so a newly added member can be reviewed alone.
  if v_final = 'approved' and v_reg.event_slug is not null then
    perform pg_advisory_xact_lock(hashtext('cite-capacity:' || v_reg.event_slug)::bigint);

    select capacity into v_capacity
    from public.event_tracks
    where slug = v_reg.event_slug and deleted_at is null;

    if v_capacity is not null then
      select count(*) into v_approved
      from public.registrations
      where event_slug = v_reg.event_slug
        and status = 'approved'
        and deleted_at is null
        and id <> v_reg.id;

      if v_approved >= v_capacity then
        v_final := 'waitlisted';
        v_auto := true;
        v_note := concat_ws(
          E'\n',
          v_note,
          format('[Auto-waitlisted: Event reached maximum capacity (%s)]', v_capacity)
        );
      end if;
    end if;
  end if;

  update public.registrations
  set
    status = v_final,
    notes = case when v_note is not null then v_note else notes end,
    updated_at = now()
  where id = v_reg.id
  returning status, notes into v_final, v_note;

  -- A legacy event trigger may have moved an approved row to the waitlist.
  if v_final = 'waitlisted' and v_requested = 'approved' then
    v_auto := true;
  end if;

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    coalesce(v_admin_email, 'admin@cite.org'),
    'UPDATE_REGISTRATION_STATUS',
    'registration',
    v_reg.id::text,
    jsonb_build_object(
      'newStatus', v_final,
      'requestedStatus', v_requested,
      'notes', v_note,
      'autoWaitlisted', v_auto
    )
  );

  return jsonb_build_object(
    'id', v_reg.id,
    'status', v_final,
    'auto_waitlisted', v_auto,
    'notes', v_note
  );
end;
$$;

revoke all on function public.admin_review_registration(uuid, text, text) from public;
grant execute on function public.admin_review_registration(uuid, text, text) to authenticated;

-- ── Atomic review: whole team ──────────────────────────────────────────────
create or replace function public.admin_review_team(
  p_team_id uuid,
  p_status text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_email text;
  v_team public.teams%rowtype;
  v_requested text := lower(coalesce(nullif(btrim(p_status), ''), ''));
  v_final text;
  v_note text := nullif(btrim(coalesce(p_notes, '')), '');
  v_capacity integer;
  v_approved bigint;
  v_members integer;
  v_lead_id uuid;
  v_auto boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  v_final := v_requested;

  if v_final not in ('approved', 'rejected', 'waitlisted') then
    raise exception 'Status must be approved, rejected or waitlisted.' using errcode = '22023';
  end if;

  select email into v_admin_email
  from public.admin_profiles
  where id = auth.uid();

  select * into v_team
  from public.teams
  where id = p_team_id and deleted_at is null
  for update;

  if not found then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;

  select count(*) into v_members
  from public.registrations
  where team_id = p_team_id and deleted_at is null;

  v_members := greatest(v_members, 1);

  if v_final = 'approved' and v_team.event_slug is not null then
    perform pg_advisory_xact_lock(hashtext('cite-capacity:' || v_team.event_slug)::bigint);

    select capacity into v_capacity
    from public.event_tracks
    where slug = v_team.event_slug and deleted_at is null;

    if v_capacity is not null then
      select count(*) into v_approved
      from public.registrations
      where event_slug = v_team.event_slug
        and status = 'approved'
        and deleted_at is null
        and (team_id is null or team_id <> p_team_id);

      if v_approved + v_members > v_capacity then
        v_final := 'waitlisted';
        v_auto := true;
        v_note := concat_ws(
          E'\n',
          v_note,
          format('[Auto-waitlisted: Event reached maximum capacity (%s)]', v_capacity)
        );
      end if;
    end if;
  end if;

  update public.teams
  set
    status = v_final,
    member_count = v_members,
    notes = case when v_note is not null then v_note else notes end,
    updated_at = now()
  where id = p_team_id;

  update public.registrations
  set status = v_final, updated_at = now()
  where team_id = p_team_id and deleted_at is null;

  select id into v_lead_id
  from public.registrations
  where team_id = p_team_id and is_leader = true and deleted_at is null
  order by created_at
  limit 1;

  if v_lead_id is null then
    select id into v_lead_id
    from public.registrations
    where team_id = p_team_id and deleted_at is null
    order by created_at
    limit 1;
  end if;

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    coalesce(v_admin_email, 'admin@cite.org'),
    'UPDATE_TEAM_STATUS',
    'team',
    p_team_id::text,
    jsonb_build_object(
      'status', v_final,
      'requestedStatus', v_requested,
      'memberCount', v_members,
      'autoWaitlisted', v_auto
    )
  );

  return jsonb_build_object(
    'team_id', p_team_id,
    'status', v_final,
    'member_count', v_members,
    'lead_registration_id', v_lead_id,
    'auto_waitlisted', v_auto,
    'notes', v_note
  );
end;
$$;

revoke all on function public.admin_review_team(uuid, text, text) from public;
grant execute on function public.admin_review_team(uuid, text, text) to authenticated;

-- ── Bulk review: expands team leads to every member ─────────────────────────
create or replace function public.admin_bulk_review_registrations(
  p_ids uuid[],
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_email text;
  v_final text := lower(coalesce(nullif(btrim(p_status), ''), ''));
  v_id uuid;
  v_team_id uuid;
  v_is_leader boolean;
  v_seen_teams uuid[] := '{}';
  v_result jsonb;
  v_teams integer := 0;
  v_solos integer := 0;
  v_members integer := 0;
  v_approved integer := 0;
  v_waitlisted integer := 0;
  v_rejected integer := 0;
  v_skipped integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  if v_final not in ('approved', 'rejected', 'waitlisted') then
    raise exception 'Status must be approved, rejected or waitlisted.' using errcode = '22023';
  end if;

  select email into v_admin_email
  from public.admin_profiles
  where id = auth.uid();

  if p_ids is null or cardinality(p_ids) = 0 then
    return jsonb_build_object(
      'requested', 0,
      'teams', 0,
      'solos', 0,
      'members', 0,
      'approved', 0,
      'waitlisted', 0,
      'rejected', 0,
      'skipped', 0
    );
  end if;

  for v_id in select distinct unnest(p_ids)
  loop
    select team_id, is_leader
    into v_team_id, v_is_leader
    from public.registrations
    where id = v_id and deleted_at is null;

    if not found then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    if v_team_id is not null then
      -- Only a team lead can move a whole team. Duplicate leads in the same
      -- selection are ignored.
      if not coalesce(v_is_leader, false) or v_team_id = any(v_seen_teams) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      v_seen_teams := array_append(v_seen_teams, v_team_id);
      v_result := public.admin_review_team(v_team_id, v_final, null);
      v_teams := v_teams + 1;
      v_members := v_members + coalesce((v_result->>'member_count')::integer, 0);
    else
      v_result := public.admin_review_registration(v_id, v_final, null);
      v_solos := v_solos + 1;
    end if;

    if v_result->>'status' = 'approved' then
      v_approved := v_approved + 1;
    elsif v_result->>'status' = 'waitlisted' then
      v_waitlisted := v_waitlisted + 1;
    elsif v_result->>'status' = 'rejected' then
      v_rejected := v_rejected + 1;
    end if;
  end loop;

  insert into public.audit_logs (actor_email, action, entity_type, entity_id, details)
  values (
    coalesce(v_admin_email, 'admin@cite.org'),
    'BULK_UPDATE_REGISTRATIONS',
    'registration',
    'bulk',
    jsonb_build_object(
      'requested', cardinality(p_ids),
      'teams', v_teams,
      'solos', v_solos,
      'members', v_members,
      'approved', v_approved,
      'waitlisted', v_waitlisted,
      'rejected', v_rejected,
      'skipped', v_skipped
    )
  );

  return jsonb_build_object(
    'requested', cardinality(p_ids),
    'teams', v_teams,
    'solos', v_solos,
    'members', v_members,
    'approved', v_approved,
    'waitlisted', v_waitlisted,
    'rejected', v_rejected,
    'skipped', v_skipped
  );
end;
$$;

revoke all on function public.admin_bulk_review_registrations(uuid[], text) from public;
grant execute on function public.admin_bulk_review_registrations(uuid[], text) to authenticated;

notify pgrst, 'reload schema';
