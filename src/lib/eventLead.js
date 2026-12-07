/**
 * Summarize approved Event Lead participant rows returned by
 * `get_event_lead_participants` (which returns one row per entry, with
 * approved team members nested in `team_members`).
 */
export function summarizeEventLeadParticipants(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const solos = list.filter((row) => !row.team_id);
  const teamRows = list.filter((row) => row.team_id);
  const teamIds = new Set(teamRows.map((row) => row.team_id));
  const teamMembers = teamRows.reduce((sum, row) => {
    const count =
      Array.isArray(row.team_members) && row.team_members.length > 0
        ? row.team_members.length
        : 1;
    return sum + count;
  }, 0);

  return {
    entries: list.length,
    total: solos.length + teamMembers,
    solos: solos.length,
    teamCount: teamIds.size,
    teamMembers,
  };
}
