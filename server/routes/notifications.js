import express from 'express';
import rateLimit from 'express-rate-limit';
import { logger } from '../logger.js';
import { normalizeEmail, isValidEmail, isUuid } from '../lib/validation.js';
import { recordAdminAudit } from '../services/audit.js';
import { emailService } from '../services/email.js';
import { requireSupabaseAdmin } from '../services/supabaseAdmin.js';
import { buildApprovalEmail } from '../templates/participantApprovalEmail.js';
import { config } from '../config.js';

const router = express.Router();

export const decisionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many notification requests. Please wait a few minutes.' },
});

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
    .select(
      'id, reference, full_name, user_email, status, event_slug, event_name, university, team_id, is_leader'
    )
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

  // Team notifications go only to the lead. Teams are identified by their
  // human-readable reference (T-001), never a user-entered name.
  let recipient = normalizeEmail(registration.user_email);
  let recipientName = registration.full_name;
  let team = null;

  if (registration.team_id) {
    const { data: members } = await admin
      .from('registrations')
      .select('full_name, user_email, is_leader')
      .eq('team_id', registration.team_id)
      .is('deleted_at', null);

    const lead = (members || []).find((m) => m.is_leader) || (members || [])[0];

    const { data: teamRow } = await admin
      .from('teams')
      .select('id, reference, member_count')
      .eq('id', registration.team_id)
      .maybeSingle();

    team = {
      id: registration.team_id,
      reference: teamRow?.reference || '',
      memberCount: teamRow?.member_count || (members || []).length,
    };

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
    .select('slug, title, venue, timings, start_date, end_date, duration, format')
    .eq('slug', registration.event_slug)
    .is('deleted_at', null)
    .maybeSingle();

  const template = buildApprovalEmail({
    participant: {
      id: registration.id,
      reference: registration.reference,
      fullName: recipientName,
      email: recipient,
      university: registration.university,
      eventName: registration.event_name,
      eventSlug: registration.event_slug,
    },
    team,
    track: track
      ? {
          slug: track.slug,
          title: track.title,
          venue: track.venue,
          timings: track.timings,
          startDate: track.start_date,
          endDate: track.end_date,
          duration: track.duration,
          format: track.format,
        }
      : null,
    siteUrl: config.publicSiteUrl,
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
        team: team?.reference || null,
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
