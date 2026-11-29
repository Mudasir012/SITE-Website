import express from 'express';
import rateLimit from 'express-rate-limit';
import { logger } from '../logger.js';
import { normalizeEmail, isValidEmail, isUuid } from '../lib/validation.js';
import { recordAdminAudit } from '../services/audit.js';
import { emailService } from '../services/email.js';
import { requireSupabaseAdmin } from '../services/supabaseAdmin.js';

const router = express.Router();

export const decisionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many notification requests. Please wait a few minutes.' },
});

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));

function buildApprovalEmail({ fullName, eventTitle, venue, timings, teamName }) {
  const safeName = escapeHtml(fullName);
  const safeTitle = escapeHtml(eventTitle);
  const safeVenue = escapeHtml(venue);
  const safeTimings = escapeHtml(timings);
  const safeTeam = teamName ? escapeHtml(teamName) : '';

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #0f172a; }
          .container { max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; }
          .header { background-color: #065f46; color: #ffffff; padding: 32px 24px; text-align: center; }
          .body { padding: 32px 28px; font-size: 14px; line-height: 1.6; color: #334155; }
          .details { background-color: #f0fdf4; border: 1px solid #bbf7d0; padding: 18px; border-radius: 12px; margin: 20px 0; }
          .footer { background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px; font-size: 11px; text-align: center; color: #64748b; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1 style="margin: 0; font-size: 22px;">Registration Confirmed</h1>
            <p style="margin: 4px 0 0 0; font-size: 12px; opacity: 0.9;">CITE 2026 • COMSATS Abbottabad</p>
          </div>
          <div class="body">
            <p>Dear <strong>${safeName}</strong>,</p>
            <p>Congratulations! ${
              safeTeam
                ? `Your team entry <strong>${safeTeam}</strong> has been approved for`
                : 'Your registration has been approved for'
            } <strong>${safeTitle}</strong>.</p>
            <div class="details">
              ${safeTeam ? `<div><strong>Team:</strong> ${safeTeam}</div>` : ''}
              <div><strong>Track:</strong> ${safeTitle}</div>
              <div><strong>Venue:</strong> ${safeVenue}</div>
              <div><strong>Timings:</strong> ${safeTimings}</div>
            </div>
            <p>${
              safeTeam
                ? 'As the team lead you are the point of contact. Please share this confirmation with your team members.'
                : 'Please bring your original University Student ID Card for verification on arrival.'
            }</p>
            <p>Best regards,<br><strong>CITE 2026 Directorate</strong></p>
          </div>
          <div class="footer">
            COMSATS University Islamabad, Abbottabad Campus • Department of Computer Science
          </div>
        </div>
      </body>
    </html>
  `;

  const text = [
    `Dear ${fullName},`,
    '',
    teamName
      ? `Your team entry ${teamName} has been approved for ${eventTitle}.`
      : `Your registration for ${eventTitle} has been approved.`,
    '',
    `Venue: ${venue}`,
    `Timings: ${timings}`,
    '',
    'COMSATS University Abbottabad',
  ].join('\n');

  return {
    subject: teamName
      ? `Team ${teamName} approved — CITE 2026 (${eventTitle})`
      : `Your CITE 2026 registration is approved (${eventTitle})`,
    html,
    text,
  };
}

/**
 * Decision notifications. Called by the ambassador portal after an approval, or
 * by the admin portal after a team approval. The caller must hold a valid
 * Supabase session for an approved ambassador or an admin profile — the actual
 * decision is never trusted from the request body, only re-read from the DB.
 */
router.post('/decision', decisionLimiter, async (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (!token) return res.status(401).json({ error: 'Authentication required.' });

  let admin;
  try {
    admin = requireSupabaseAdmin();
  } catch {
    return res.status(503).json({ error: 'The backend Supabase client is not configured.' });
  }

  const {
    data: { user },
    error: userError,
  } = await admin.auth.getUser(token);

  if (userError || !user) {
    return res.status(401).json({ error: 'Your session is invalid or has expired.' });
  }

  const registrationId = String(req.body?.registrationId || '');
  if (!isUuid(registrationId)) {
    return res.status(400).json({ error: 'A valid registration id is required.' });
  }

  // Confirm the caller may act on this registration.
  const { data: registration } = await admin
    .from('registrations')
    .select('id, full_name, user_email, status, event_slug, event_name, university, team_id, is_leader')
    .eq('id', registrationId)
    .maybeSingle();

  if (!registration) return res.status(404).json({ error: 'Registration not found.' });

  const { data: adminProfile } = await admin
    .from('admin_profiles')
    .select('id, email')
    .eq('id', user.id)
    .maybeSingle();

  let actorEmail = adminProfile?.email || null;
  let allowed = Boolean(adminProfile);

  if (!allowed) {
    const { data: ambassador } = await admin
      .from('ambassadors')
      .select('id, email, referral_code, status')
      .eq('user_id', user.id)
      .is('deleted_at', null)
      .maybeSingle();

    if (ambassador?.status === 'approved') {
      const { data: owner } = await admin
        .from('registrations')
        .select('referral_code')
        .eq('id', registrationId)
        .maybeSingle();

      const { data: ambassadorCode } = await admin
        .from('ambassadors')
        .select('referral_code')
        .eq('id', ambassador.id)
        .maybeSingle();

      allowed =
        String(owner?.referral_code || '').toUpperCase() ===
        String(ambassadorCode?.referral_code || '').toUpperCase();
      actorEmail = ambassador.email;
    }
  }

  if (!allowed) {
    return res.status(403).json({ error: 'You are not allowed to notify this registration.' });
  }

  if (registration.status !== 'approved') {
    return res.status(409).json({ error: 'Only approved registrations receive a confirmation email.' });
  }

  // Team notifications go only to the lead. Teams are identified by a system
  // reference derived from the row id ? there is no user-entered name.
  let recipient = normalizeEmail(registration.user_email);
  let recipientName = registration.full_name;
  let teamName = '';

  if (registration.team_id) {
    const { data: members } = await admin
      .from('registrations')
      .select('full_name, user_email, is_leader')
      .eq('team_id', registration.team_id)
      .is('deleted_at', null);

    const lead = (members || []).find((m) => m.is_leader) || (members || [])[0];

    teamName = `TM-${String(registration.team_id).replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    if (lead?.user_email) {
      recipient = normalizeEmail(lead.user_email);
      recipientName = lead.full_name;
    }
  }

  if (!isValidEmail(recipient)) {
    return res.status(400).json({ error: 'The registration has no valid contact email.' });
  }

  const { data: track } = await admin
    .from('event_tracks')
    .select('title, venue, timings, start_date')
    .eq('slug', registration.event_slug)
    .is('deleted_at', null)
    .maybeSingle();

  const template = buildApprovalEmail({
    fullName: recipientName,
    eventTitle: track?.title || registration.event_name || registration.event_slug || 'CITE 2026 Track',
    venue: track?.venue || 'CS Complex, COMSATS Abbottabad',
    timings:
      track?.timings ||
      (track?.start_date ? new Date(track.start_date).toLocaleString() : 'December 2026'),
    teamName,
  });

  try {
    const result = await emailService.send({
      to: recipient,
      subject: template.subject,
      html: template.html,
      text: template.text,
      relatedType: 'registration_decision',
      relatedId: registration.id,
      createdBy: actorEmail,
    });

    await recordAdminAudit({
      actorEmail,
      action: 'SEND_DECISION_EMAIL',
      entityType: 'registration',
      entityId: registration.id,
      details: {
        recipient,
        team: teamName || null,
        provider: result.provider,
        mock: Boolean(result.mock),
      },
    });

    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    logger.warn('Decision email failed', {
      error: error?.message,
      recipient,
      actor: actorEmail,
    });
    return res.status(502).json({ error: error?.message || 'Could not send the confirmation email.' });
  }
});

export default router;
