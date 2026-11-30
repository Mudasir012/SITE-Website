import { citeEvent } from '../../shared/citeEvent.js';
import {
  escapeHtml,
  renderEmailLayout,
  detailsTable,
  ctaButton,
} from '../../shared/emailLayout.js';

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: citeEvent.timeZone,
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

const TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: citeEvent.timeZone,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

function safeDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function shortRef(prefix, id) {
  const hex = String(id || '').replace(/-/g, '').slice(0, 4).toUpperCase();
  return hex ? `${prefix}-${hex}` : '';
}

/** "Saturday, December 12, 2026" (or a range when the track spans days). */
export function formatEventDate(startDate, endDate) {
  const start = safeDate(startDate);
  if (!start) return citeEvent.dateLabel;

  const end = safeDate(endDate);
  if (!end) return DATE_FORMAT.format(start);

  const sameDay =
    DATE_FORMAT.format(start) === DATE_FORMAT.format(end);
  return sameDay ? DATE_FORMAT.format(start) : `${DATE_FORMAT.format(start)} – ${DATE_FORMAT.format(end)}`;
}

/** "9:00 AM – 5:00 PM PKT". */
export function formatEventTime(startDate, endDate) {
  const start = safeDate(startDate);
  if (!start) return '';

  const end = safeDate(endDate);
  if (!end) return `${TIME_FORMAT.format(start)} PKT`;

  return `${TIME_FORMAT.format(start)} – ${TIME_FORMAT.format(end)} PKT`;
}

/**
 * Approval email for an approved participant (or the lead of an approved team).
 * Every value comes from the database or the shared event identity — there are
 * no placeholder venues or "TBA" dates.
 */
export function buildApprovalEmail({ participant, team, track, siteUrl }) {
  const fullName = participant?.fullName || 'Participant';
  const participantRef =
    participant?.reference || shortRef('P', participant?.id) || '';
  const teamRef = team?.reference || shortRef('T', team?.id) || '';
  const teamMembers = Number(team?.memberCount || 0);

  const trackTitle = track?.title || participant?.eventName || 'CITE 2026 Track';
  const trackSlug = track?.slug || participant?.eventSlug || '';
  const venue = track?.venue || citeEvent.venue;
  const dateLine = formatEventDate(track?.startDate || citeEvent.startDate, track?.endDate || citeEvent.endDate);
  const timeLine = track?.timings || formatEventTime(track?.startDate || citeEvent.startDate, track?.endDate || citeEvent.endDate);

  const isTeam = Boolean(teamRef);
  const safeName = escapeHtml(fullName);
  const safeTrack = escapeHtml(trackTitle);

  const eventUrl = trackSlug ? `${String(siteUrl || '').replace(/\/+$/, '')}/tracks/${trackSlug}` : siteUrl;

  const teamLine = isTeam
    ? `${teamRef}${teamMembers > 0 ? ` · ${teamMembers} member${teamMembers === 1 ? '' : 's'}` : ''}`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 14px;">Dear <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 14px;">
      ${
        isTeam
          ? `Your team <strong>${escapeHtml(teamRef)}</strong> has been approved for <strong>${safeTrack}</strong> at CITE ${escapeHtml(citeEvent.edition)}. As team lead, you are the point of contact — please share this confirmation with your teammates.`
          : `Your registration for <strong>${safeTrack}</strong> at CITE ${escapeHtml(citeEvent.edition)} has been approved by the organizing committee.`
      }
    </p>

    ${detailsTable([
      { label: 'Participant', value: fullName },
      { label: 'Reference', value: participantRef },
      { label: 'Team', value: teamLine },
      { label: 'Track', value: trackTitle },
      { label: 'Venue', value: venue },
      { label: 'Date', value: dateLine },
      { label: 'Schedule', value: timeLine },
    ])}

    <p style="margin:0 0 8px;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#8b8778;">What to bring</p>
    <ul style="margin:0 0 18px;padding-left:18px;">
      <li style="margin-bottom:6px;">Your original university student ID card</li>
      <li style="margin-bottom:6px;">This confirmation email (printed or on your phone)</li>
      <li style="margin-bottom:6px;">Arrive at least 30 minutes before your track starts for desk verification</li>
    </ul>

    ${eventUrl ? ctaButton({ href: eventUrl, label: 'View event details' }) : ''}

    <p style="margin:18px 0 0;font-size:13px;color:#666666;">
      Questions? Write to <a href="mailto:${escapeHtml(citeEvent.contact.email)}" style="color:#8a6d1f;">${escapeHtml(citeEvent.contact.email)}</a> and quote your reference.
    </p>
  `;

  const html = renderEmailLayout({
    preheader: `${isTeam ? `Team ${teamRef}` : 'Your registration'} is confirmed for ${trackTitle} — CITE ${citeEvent.edition}.`,
    eyebrow: `CITE '${citeEvent.edition.slice(2)} · Registration`,
    title: 'Your spot is confirmed',
    badge: { label: 'Approved', tone: 'success' },
    bodyHtml,
    footerNote: citeEvent.venue,
    contactEmail: citeEvent.contact.email,
    siteUrl,
  });

  const text = [
    `Dear ${fullName},`,
    '',
    isTeam
      ? `Your team ${teamRef} has been approved for ${trackTitle} at CITE ${citeEvent.edition}. As team lead, you are the point of contact — please share this confirmation with your teammates.`
      : `Your registration for ${trackTitle} at CITE ${citeEvent.edition} has been approved by the organizing committee.`,
    '',
    `Participant: ${fullName}`,
    participantRef ? `Reference: ${participantRef}` : '',
    teamLine ? `Team: ${teamLine}` : '',
    `Track: ${trackTitle}`,
    `Venue: ${venue}`,
    `Date: ${dateLine}`,
    timeLine ? `Schedule: ${timeLine}` : '',
    '',
    'What to bring:',
    '  - Your original university student ID card',
    '  - This confirmation email (printed or on your phone)',
    '  - Arrive at least 30 minutes before your track starts for desk verification',
    '',
    eventUrl ? `Event details: ${eventUrl}` : '',
    `Questions? ${citeEvent.contact.email}`,
    '',
    'COMSATS University Islamabad, Abbottabad Campus',
    'Department of Computer Science · CITE 2026 Organizing Committee',
  ]
    .filter((line) => line !== null && line !== undefined)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  const subject = isTeam
    ? `Team ${teamRef} confirmed for ${trackTitle} — CITE ${citeEvent.edition}`
    : `You're confirmed for ${trackTitle} — CITE ${citeEvent.edition}${participantRef ? ` (${participantRef})` : ''}`;

  return { subject, html, text };
}
