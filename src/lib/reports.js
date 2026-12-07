// Report queries for the admin portal.
//
// Everything here is read-only over the tables the app already owns, so there is
// no migration to run. Aggregation happens in JS rather than SQL views because
// the dataset is small and the filters stay in one place.
//
// Conventions:
//   - A "entry" is one registration row. A team counts once, via its lead row.
//   - `approved`  = admin-confirmed participant (counts toward capacity)
//   - `endorsed`  = ambassador-approved, awaiting admin
//   - `pending`   = nobody has reviewed it yet

import { supabase } from './supabase.js';

// Stored team reference comes from the row; this is only a display fallback.
const TEAM_REF = (id) => (id ? `T-${String(id).replace(/-/g, '').slice(0, 4).toUpperCase()}` : '');

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

export const pct = (part, whole) =>
  whole > 0 ? Math.round((num(part) / num(whole)) * 1000) / 10 : 0;

const HOUR_MS = 3_600_000;

/**
 * Load the raw tables once, then let every report slice the same snapshot.
 * Returns null when Supabase is unavailable so callers can show a message
 * instead of silently rendering empty tables.
 */
export async function loadReportData(filters = {}) {
  if (!supabase) return null;

  /**
   * Fetch ALL rows from a table by paging in chunks of 1000.
   * PostgREST caps responses at max-rows (default 1000) so a single
   * select() silently truncates when the table grows past that limit.
   */
  async function fetchAll(table, query = '*', extraFilter = (q) => q) {
    const PAGE = 1000;
    let all = [];
    let from = 0;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      const q = extraFilter(
        supabase.from(table).select(query).range(from, from + PAGE - 1)
      );
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      all = all.concat(data || []);
      if (!data || data.length < PAGE) break;
      from += PAGE;
    }
    return all;
  }

  const [registrations, teams, ambassadors, tracks] = await Promise.all([
    fetchAll('registrations', '*', (q) => q.is('deleted_at', null)),
    fetchAll('teams', '*', (q) => q.is('deleted_at', null)),
    fetchAll('ambassadors', '*', (q) => q.is('deleted_at', null)),
    fetchAll('event_tracks', '*', (q) => q.is('deleted_at', null)),
  ]);

  const teamsById = new Map(teams.map((t) => [t.id, t]));
  const ambassadorsByCode = new Map(
    ambassadors.map((a) => [String(a.referral_code || '').toUpperCase(), a])
  );
  const trackBySlug = new Map(tracks.map((t) => [t.slug, t]));

  // Count real members per team so a missing/stale `teams.member_count` can never
  // make a multi-person team report as a solo entry.
  const teamSizes = new Map();
  registrations.forEach((r) => {
    if (!r.team_id) return;
    teamSizes.set(r.team_id, (teamSizes.get(r.team_id) || 0) + 1);
  });

  const enriched = registrations.map((r) => {
    const team = r.team_id ? teamsById.get(r.team_id) : null;
    const ambassador = ambassadorsByCode.get(String(r.referral_code || '').toUpperCase()) || null;
    const track = trackBySlug.get(r.event_slug) || null;

    return {
      ...r,
      team,
      teamReference: r.team_id ? team?.reference || TEAM_REF(r.team_id) : '',
      reference: r.reference || '',
      ambassadorName: ambassador?.full_name || '',
      ambassadorUniversity: ambassador?.university || '',
      trackTitle: track?.title || r.event_name || r.event_slug || 'Unknown event',
      isTeamEntry: Boolean(r.team_id),
      teamSize: r.team_id
        ? teamSizes.get(r.team_id) || num(team?.member_count) || 1
        : 1,
    };
  });

  return {
    registrations: enriched,
    teams,
    ambassadors,
    tracks,
    teamsById,
    trackBySlug,
    filters,
    // Apply the shared filters, then hand each report a pre-filtered list.
    filtered: applyFilters(enriched, filters),
  };
}

/**
 * Shared filter handling. `entryType` only affects the master report, but it is
 * applied here so every report agrees on what "the current selection" means.
 */
function applyFilters(rows, filters = {}) {
  const { from, to, eventSlug = 'all', university = 'all', status = 'all', entryType = 'all' } = filters;

  const fromTime = from ? new Date(`${from}T00:00:00`).getTime() : null;
  const toTime = to ? new Date(`${to}T23:59:59.999`).getTime() : null;

  return rows.filter((row) => {
    if (eventSlug !== 'all' && row.event_slug !== eventSlug) return false;
    if (university !== 'all' && String(row.university || '') !== university) return false;
    if (status !== 'all' && row.status !== status) return false;

    if (entryType === 'solo' && row.isTeamEntry) return false;
    if (entryType === 'team' && !row.isTeamEntry) return false;

    if (fromTime || toTime) {
      const created = row.created_at ? new Date(row.created_at).getTime() : 0;
      if (fromTime && created < fromTime) return false;
      if (toTime && created > toTime) return false;
    }

    return true;
  });
}

// ── 1. Registration master ────────────────────────────────────────────────
// One row per ENTRY: solo = 1 row, team = 1 row (lead row) with members embedded.
export function buildMasterReport(data) {
  const rows = data.filtered
    .slice()
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  // Build a map of team members for each team_id
  const membersByTeam = new Map();
  rows.forEach((row) => {
    if (row.team_id) {
      if (!membersByTeam.has(row.team_id)) membersByTeam.set(row.team_id, []);
      membersByTeam.get(row.team_id).push(row);
    }
  });

  // One row per entry: solo rows + team lead rows only
  return rows
    .filter((row) => !row.team_id || row.is_leader)
    .map((row) => {
      const members = row.team_id ? (membersByTeam.get(row.team_id) || []) : [];
      const memberNames = members
        .sort((a, b) => (b.is_leader ? 1 : 0) - (a.is_leader ? 1 : 0))
        .map((m) => m.full_name)
        .join(', ');
      const memberEmails = members
        .sort((a, b) => (b.is_leader ? 1 : 0) - (a.is_leader ? 1 : 0))
        .map((m) => m.user_email)
        .join(', ');

      return {
        id: row.id,
        reference: row.reference,
        participant: row.full_name,
        email: row.user_email,
        phone: row.phone,
        cnic: row.cnic || '',
        institution: row.university || '',
        track: row.trackTitle,
        role: row.isTeamEntry ? 'Team' : 'Solo',
        teamReference: row.teamReference,
        teamSize: row.isTeamEntry ? members.length || row.teamSize : 1,
        memberNames: row.isTeamEntry ? memberNames : '',
        memberEmails: row.isTeamEntry ? memberEmails : '',
        ambassador: row.ambassadorName,
        status: row.status,
        endorsedAt: row.ambassador_reviewed_at || '',
        registeredAt: row.created_at || '',
      };
    });
}

// ── 2. Capacity & fill ────────────────────────────────────────────────────
export function buildCapacityReport(data) {
  const { tracks, filtered } = data;
  const now = Date.now();

  // Which tracks to show: the filtered selection, unless filters narrow to a
  // single track — then honour that.
  const slugsInFiltered = new Set(filtered.map((r) => r.event_slug).filter(Boolean));

  const rows = tracks
    .filter((track) => {
      // If a track was explicitly selected, keep it even with no registrations.
      if (data.filters?.eventSlug && data.filters.eventSlug !== 'all') {
        return track.slug === data.filters.eventSlug;
      }
      return slugsInFiltered.has(track.slug) || num(track.capacity) > 0;
    })
    .map((track) => {
      const entries = filtered.filter((r) => r.event_slug === track.slug);
      const approved = entries.filter((r) => r.status === 'approved').length;
      const endorsed = entries.filter((r) => r.status === 'endorsed').length;
      const pending = entries.filter((r) => r.status === 'pending').length;
      const waitlisted = entries.filter((r) => r.status === 'waitlisted').length;
      const rejected = entries.filter((r) => r.status === 'rejected').length;

      const capacity = track.capacity == null ? null : num(track.capacity);
      const remaining = capacity == null ? null : Math.max(0, capacity - approved);
      const fillPct = capacity ? pct(approved, capacity) : null;

      let headline = 'No limit set';
      if (capacity != null) {
        if (approved >= capacity) headline = 'Full';
        else if (fillPct >= 80) headline = 'Nearly full';
        else if (approved > 0) headline = 'Healthy';
        else headline = 'Empty';
      }

      let deadlineDays = null;
      if (track.registration_deadline) {
        const dl = new Date(track.registration_deadline).getTime();
        if (Number.isFinite(dl)) {
          deadlineDays = Math.ceil((dl - now) / (24 * HOUR_MS));
        }
      }

      return {
        slug: track.slug,
        title: track.title || track.slug,
        category: track.category || '',
        capacity,
        approved,
        endorsed,
        pending,
        waitlisted,
        rejected,
        totalEntries: entries.length,
        remaining,
        fillPct,
        headline,
        deadline: track.registration_deadline || '',
        deadlineDays,
        registrationOpen: track.registration_open !== false,
      };
    });

  return rows.sort((a, b) => num(b.fillPct) - num(a.fillPct) || b.totalEntries - a.totalEntries);
}

// ── 3. Institution breakdown ──────────────────────────────────────────────
export function buildInstitutionReport(data) {
  const { filtered, ambassadors } = data;

  const byInstitution = new Map();

  filtered.forEach((row) => {
    const university = String(row.university || '').trim() || 'Not provided';
    if (!byInstitution.has(university)) {
      byInstitution.set(university, {
        university,
        total: 0,
        approved: 0,
        endorsed: 0,
        pending: 0,
        waitlisted: 0,
        rejected: 0,
        teams: 0,
      });
    }
    const bucket = byInstitution.get(university);
    bucket.total += 1;
    if (bucket[row.status] !== undefined) bucket[row.status] += 1;
    if (row.isTeamEntry && row.is_leader) bucket.teams += 1;
  });

  // Institutions that have approved ambassadors but no registrations are the
  // useful signal — a campus with reach but no sign-ups.
  const approvedAmbassadors = ambassadors.filter((a) => a.status === 'approved');
  approvedAmbassadors.forEach((a) => {
    const university = String(a.university || '').trim();
    if (!university) return;
    if (!byInstitution.has(university)) {
      byInstitution.set(university, {
        university,
        total: 0,
        approved: 0,
        endorsed: 0,
        pending: 0,
        waitlisted: 0,
        rejected: 0,
        teams: 0,
      });
    }
  });

  const ambassadorCounts = new Map();
  approvedAmbassadors.forEach((a) => {
    const university = String(a.university || '').trim();
    if (!university) return;
    ambassadorCounts.set(university, (ambassadorCounts.get(university) || 0) + 1);
  });

  return Array.from(byInstitution.values())
    .map((row) => ({
      ...row,
      ambassadors: ambassadorCounts.get(row.university) || 0,
      conversionPct: pct(row.approved, row.total),
      hasNoRegistrations: row.total === 0,
    }))
    .sort((a, b) => b.total - a.total || a.university.localeCompare(b.university));
}

// ── 4. Ambassador performance ─────────────────────────────────────────────
export function buildAmbassadorReport(data) {
  const { filtered, ambassadors } = data;

  const rows = ambassadors
    .filter((a) => a.status === 'approved')
    .map((amb) => {
      const code = String(amb.referral_code || '').toUpperCase();
      // Count entries, not members: a team counts once via its lead row.
      const entries = filtered.filter(
        (r) => String(r.referral_code || '').toUpperCase() === code && (!r.isTeamEntry || r.is_leader)
      );

      const referred = entries.length;
      const confirmed = entries.filter((r) => r.status === 'approved').length;
      const endorsed = entries.filter((r) => r.status === 'endorsed').length;
      const rejected = entries.filter((r) => r.status === 'rejected').length;
      const waitlisted = entries.filter((r) => r.status === 'waitlisted').length;
      const pending = entries.filter((r) => r.status === 'pending').length;

      // Anyone they brought in that is not (yet) rejected.
      const live = referred - rejected;

      return {
        id: amb.id,
        name: amb.full_name || amb.email,
        university: amb.university || '',
        referralCode: amb.referral_code || '',
        referred,
        endorsed,
        confirmed,
        pending,
        waitlisted,
        rejected,
        approvalRatePct: pct(confirmed, live),
        endorsedRatePct: pct(endorsed + confirmed, live),
      };
    })
    .sort((a, b) => b.referred - a.referred || a.name.localeCompare(b.name));

  // Rank only among ambassadors who actually referred somebody.
  let rank = 0;
  let lastValue = null;
  rows.forEach((row, index) => {
    if (row.referred === 0) {
      row.rank = null;
      return;
    }
    if (lastValue !== row.referred) {
      rank = index + 1;
      lastValue = row.referred;
    }
    row.rank = rank;
  });

  return rows;
}

// ── 5. Approval funnel & turnaround ───────────────────────────────────────
export function buildFunnelReport(data) {
  const { filtered } = data;

  // Funnel counts use entries (team counts once) so a 4-person team does not
  // look like 4 decisions.
  const entries = filtered.filter((r) => !r.isTeamEntry || r.is_leader);

  const count = (status) => entries.filter((r) => r.status === status).length;

  const submitted = entries.length;

  // Only rows an ambassador actually touched belong in the endorsement stage.
  // A direct registration can be approved by an admin without ever being
  // endorsed, and counting it here would overstate ambassador throughput.
  const ambassadorReviewed = entries.filter((r) => Boolean(r.ambassador_reviewed_by)).length;

  const decided = count('approved') + count('waitlisted') + count('rejected');

  const stages = [
    { key: 'submitted', label: 'Submitted', value: submitted },
    { key: 'endorsed', label: 'Reviewed by ambassador', value: ambassadorReviewed },
    { key: 'decided', label: 'Decision made', value: decided },
    { key: 'approved', label: 'Approved', value: count('approved') },
  ];

  const stageWithDrop = stages.map((stage, index) => {
    const previous = index === 0 ? null : stages[index - 1].value;
    const dropOff = previous == null ? null : Math.max(0, previous - stage.value);
    const dropPct = previous == null ? null : pct(dropOff, previous);
    return { ...stage, dropOff, dropPct };
  });

  // Turnaround: averages are only meaningful over rows that actually moved.
  const avg = (values) => {
    const clean = values.filter((v) => Number.isFinite(v) && v >= 0);
    if (clean.length === 0) return null;
    return Math.round((clean.reduce((a, b) => a + b, 0) / clean.length) * 10) / 10;
  };

  const toEndorseHours = [];
  const toDecisionHours = [];
  const endorseToDecisionHours = [];

  entries.forEach((row) => {
    const created = row.created_at ? new Date(row.created_at).getTime() : NaN;
    const endorsedAt = row.ambassador_reviewed_at
      ? new Date(row.ambassador_reviewed_at).getTime()
      : NaN;
    const updated = row.updated_at ? new Date(row.updated_at).getTime() : NaN;

    if (Number.isFinite(created) && Number.isFinite(endorsedAt)) {
      toEndorseHours.push((endorsedAt - created) / HOUR_MS);
      if (['approved', 'rejected', 'waitlisted'].includes(row.status) && Number.isFinite(updated)) {
        endorseToDecisionHours.push((updated - endorsedAt) / HOUR_MS);
      }
    }

    if (Number.isFinite(created) && ['approved', 'rejected', 'waitlisted'].includes(row.status)) {
      if (Number.isFinite(updated)) toDecisionHours.push((updated - created) / HOUR_MS);
    }
  });

  // The oldest thing still waiting on the admin is the actionable bottleneck.
  const waitingOnAdmin = entries
    .filter((r) => r.status === 'endorsed')
    .map((r) => {
      const since = r.ambassador_reviewed_at
        ? new Date(r.ambassador_reviewed_at).getTime()
        : new Date(r.created_at || 0).getTime();
      return {
        id: r.id,
        participant: r.full_name,
        track: r.trackTitle,
        hoursWaiting: Number.isFinite(since)
          ? Math.round(((Date.now() - since) / HOUR_MS) * 10) / 10
          : null,
      };
    })
    .sort((a, b) => num(b.hoursWaiting) - num(a.hoursWaiting))
    .slice(0, 10);

  return {
    stages: stageWithDrop,
    statusCounts: {
      pending: count('pending'),
      endorsed: count('endorsed'),
      approved: count('approved'),
      waitlisted: count('waitlisted'),
      rejected: count('rejected'),
    },
    turnaround: {
      toEndorseHours: avg(toEndorseHours),
      endorseToDecisionHours: avg(endorseToDecisionHours),
      toDecisionHours: avg(toDecisionHours),
      endorseSampleSize: toEndorseHours.length,
      decisionSampleSize: toDecisionHours.length,
    },
    waitingOnAdmin,
  };
}
