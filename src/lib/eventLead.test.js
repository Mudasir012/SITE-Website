import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeEventLeadParticipants } from './eventLead.js';

test('summarizeEventLeadParticipants handles empty or invalid inputs', () => {
  assert.deepEqual(summarizeEventLeadParticipants([]), {
    entries: 0,
    total: 0,
    solos: 0,
    teamCount: 0,
    teamMembers: 0,
  });
  assert.deepEqual(summarizeEventLeadParticipants(null), {
    entries: 0,
    total: 0,
    solos: 0,
    teamCount: 0,
    teamMembers: 0,
  });
});

test('summarizeEventLeadParticipants counts solo events like Mafia Wars accurately', () => {
  const mafiaRows = [
    { id: '1', full_name: 'Ali', phone: '0300-1111111', team_id: null, team_members: null },
    { id: '2', full_name: 'Sara', phone: '0301-2222222', team_id: null, team_members: null },
    { id: '3', full_name: 'Bilal', phone: '0302-3333333', team_id: null, team_members: null },
  ];

  assert.deepEqual(summarizeEventLeadParticipants(mafiaRows), {
    entries: 3,
    total: 3,
    solos: 3,
    teamCount: 0,
    teamMembers: 0,
  });
});

test('summarizeEventLeadParticipants counts total approved team members across entries (e.g. 23 entries -> 31 participants)', () => {
  // 15 solos + 8 teams of 2 = 23 entries, 31 approved participants
  const rows = [
    ...Array.from({ length: 15 }, (_, i) => ({
      id: `s-${i}`,
      full_name: `Solo ${i}`,
      phone: `0300-00000${String(i).padStart(2, '0')}`,
      team_id: null,
      team_members: null,
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `t-${i}`,
      full_name: `Lead ${i}`,
      phone: `0311-00000${String(i).padStart(2, '0')}`,
      team_id: `team-${i}`,
      team_members: [
        { full_name: `Lead ${i}`, reference: `P-${i}1`, phone: `0311-00000${String(i).padStart(2, '0')}` },
        { full_name: `Member ${i}`, reference: `P-${i}2`, phone: `0312-00000${String(i).padStart(2, '0')}` },
      ],
    })),
  ];

  assert.deepEqual(summarizeEventLeadParticipants(rows), {
    entries: 23,
    total: 31,
    solos: 15,
    teamCount: 8,
    teamMembers: 16,
  });
});

test('summarizeEventLeadParticipants falls back to 1 member if team_members array is empty or missing', () => {
  const rows = [
    { id: '1', full_name: 'Lead A', team_id: 'team-a', team_members: [] },
    { id: '2', full_name: 'Lead B', team_id: 'team-b', team_members: null },
  ];

  assert.deepEqual(summarizeEventLeadParticipants(rows), {
    entries: 2,
    total: 2,
    solos: 0,
    teamCount: 2,
    teamMembers: 2,
  });
});
