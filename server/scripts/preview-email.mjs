// Render the participant confirmation email to a file for review.
//
//   npm run email:preview
//
// Writes server/.mail-outbox/preview-approval.html (and .txt). No email is sent
// and no database rows are touched.

import fs from 'node:fs';
import path from 'node:path';
import { buildApprovalEmail } from '../templates/participantApprovalEmail.js';
import { citeEvent } from '../../shared/citeEvent.js';

const outDir = path.resolve(process.cwd(), 'server', '.mail-outbox');
fs.mkdirSync(outDir, { recursive: true });

const fixtures = [
  {
    name: 'solo',
    participant: {
      id: '11111111-1111-1111-1111-111111111111',
      reference: 'P-014',
      fullName: 'Ali Khan',
      email: 'ali.khan@example.edu.pk',
      university: 'COMSATS University Islamabad, Abbottabad Campus',
    },
    team: null,
    track: {
      slug: 'ai-ml',
      title: 'AI / ML Challenge',
      venue: citeEvent.venue,
      timings: null,
      startDate: citeEvent.startDate,
      endDate: citeEvent.endDate,
    },
  },
  {
    name: 'team',
    participant: {
      id: '22222222-2222-2222-2222-222222222222',
      reference: 'P-021',
      fullName: 'Ayesha Siddiqui',
      email: 'ayesha@example.edu.pk',
      university: 'COMSATS University Islamabad, Abbottabad Campus',
    },
    team: {
      id: '33333333-3333-3333-3333-333333333333',
      reference: 'T-003',
      memberCount: 4,
    },
    track: {
      slug: 'web-development',
      title: 'Web Development',
      venue: 'CS Lab 2, COMSATS Abbottabad',
      timings: null,
      startDate: citeEvent.startDate,
      endDate: citeEvent.endDate,
    },
  },
];

for (const fixture of fixtures) {
  const { subject, html, text } = buildApprovalEmail({
    participant: fixture.participant,
    team: fixture.team,
    track: fixture.track,
    siteUrl: citeEvent.officialUrl,
  });

  const base = path.join(outDir, `preview-approval-${fixture.name}`);
  fs.writeFileSync(`${base}.html`, html, 'utf8');
  fs.writeFileSync(`${base}.txt`, `Subject: ${subject}\n\n${text}`, 'utf8');
  console.log(`Wrote ${path.relative(process.cwd(), base)}.html`);
  console.log(`  Subject: ${subject}`);
}

console.log(`\nOpen the .html files in a browser to review. Output: ${outDir}`);
