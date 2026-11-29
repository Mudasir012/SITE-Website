// Human-readable references (T-001, P-001) live in the database, but a few
// call sites still only have a raw UUID. These helpers keep the display format
// identical everywhere so nothing regresses to hex.

const shortHex = (id) => String(id || '').replace(/-/g, '').slice(0, 4).toUpperCase();

/**
 * Stored reference for a team, falling back to a short code when the row has
 * not been migrated yet.
 */
export function teamRef(team) {
  if (!team) return '';
  if (team.reference) return team.reference;
  const id = team.id || team.team_id;
  return id ? `T-${shortHex(id)}` : '';
}

/** Stored reference for a registration / participant. */
export function personRef(registration) {
  if (!registration) return '';
  if (registration.reference) return registration.reference;
  const id = registration.id;
  return id ? `P-${shortHex(id)}` : '';
}

/**
 * Teams are frequently identified only by `team_id` (a registration row knows
 * its team but not the team's reference). Derived references are looked up from
 * a team map when available.
 */
export function teamRefFromId(teamsById, teamId) {
  if (!teamId) return '';
  const team = teamsById?.get?.(teamId) || teamsById?.[teamId];
  if (team?.reference) return team.reference;
  return `T-${shortHex(teamId)}`;
}
