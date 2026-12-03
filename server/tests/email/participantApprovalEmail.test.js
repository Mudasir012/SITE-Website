import test from 'node:test';
import assert from 'node:assert/strict';

import { buildApprovalEmail } from '../../templates/participantApprovalEmail.js';
import { citeEvent } from '../../../shared/citeEvent.js';

const track = {
  slug: 'ai-ml',
  title: 'AI / ML Challenge',
  venue: citeEvent.venue,
  timings: null,
  startDate: citeEvent.startDate,
  endDate: citeEvent.endDate,
};

const participant = {
  id: '11111111-1111-1111-1111-111111111111',
  reference: 'P-014',
  fullName: 'Ali Khan',
  email: 'ali.khan@example.edu.pk',
};

test('solo approval email uses real event data and the participant reference', () => {
  const { subject, html, text } = buildApprovalEmail({
    participant,
    team: null,
    track,
    siteUrl: 'https://dcs.cuiatd.edu.pk/cite',
  });

  assert.match(subject, /You're confirmed for AI \/ ML Challenge/);
  assert.match(subject, /P-014/);

  assert.match(html, /Ali Khan/);
  assert.match(html, /P-014/);
  assert.ok(html.includes(citeEvent.venue), `expected the venue ${citeEvent.venue} in the email`);
  assert.match(html, /Saturday, December 12, 2026/);
  assert.match(html, /9:00 AM – 5:00 PM PKT/);
  assert.match(html, /https:\/\/dcs\.cuiatd\.edu\.pk\/cite\/tracks\/ai-ml/);

  assert.doesNotMatch(html, /CS Complex/);
  assert.doesNotMatch(html, /December 2026(?!,)/);
  assert.doesNotMatch(html, /TBA/);

  assert.ok(text.includes(`Venue: ${citeEvent.venue}`), `expected the venue ${citeEvent.venue} in the text part`);
  assert.match(text, /Reference: P-014/);
});

test('team approval email uses the T-reference and member count', () => {
  const { subject, html, text } = buildApprovalEmail({
    participant,
    team: { id: '33333333-3333-3333-3333-333333333333', reference: 'T-003', memberCount: 4 },
    track,
    siteUrl: 'https://dcs.cuiatd.edu.pk/cite',
  });

  assert.match(subject, /Team T-003 confirmed/);
  assert.match(html, /T-003 · 4 members/);
  assert.match(html, /As team lead, you are the point of contact/);
  assert.match(text, /Team: T-003 · 4 members/);
});

test('user-supplied values are escaped', () => {
  const { html } = buildApprovalEmail({
    participant: { ...participant, fullName: '<script>alert(1)</script>' },
    team: null,
    track,
    siteUrl: 'https://dcs.cuiatd.edu.pk/cite',
  });

  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('track-level venue and timings override the event defaults', () => {
  const { html } = buildApprovalEmail({
    participant,
    team: null,
    track: { ...track, venue: 'CS Lab 2', timings: '10:00 AM – 2:00 PM PKT' },
    siteUrl: 'https://dcs.cuiatd.edu.pk/cite',
  });

  assert.match(html, /CS Lab 2/);
  assert.match(html, /10:00 AM – 2:00 PM PKT/);
});
