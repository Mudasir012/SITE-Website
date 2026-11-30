// Email helpers. Delivery always goes through the Express backend
// (/api/email/send), which holds the Supabase service-role and Microsoft 365
// credentials. No email provider secret ever reaches the browser.
//
// The confirmation email for approved participants is built server-side in
// server/templates/participantApprovalEmail.js so it can read real track data.

import { apiFetch } from './api.js';
import { renderEmailLayout, escapeHtml } from '../../shared/emailLayout.js';

export async function getEmailStatus() {
  try {
    return await apiFetch('/api/email/status');
  } catch {
    return { configured: false, provider: 'unavailable' };
  }
}

export async function sendEmail({ to, subject, html, text, accessToken }) {
  if (!accessToken) {
    throw new Error('Your admin session has expired. Please sign in again.');
  }

  const recipient = Array.isArray(to) ? to[0] : to;
  if (!recipient) throw new Error('A recipient email is required.');

  const data = await apiFetch('/api/email/send', {
    method: 'POST',
    accessToken,
    body: JSON.stringify({
      to: recipient,
      subject,
      html: html || `<p>${escapeHtml(text || '').replace(/\n/g, '<br/>')}</p>`,
      text: text || '',
    }),
  });

  if (!data?.success) throw new Error('Email service did not confirm delivery.');
  return {
    success: true,
    id: data.deliveryId || data.id || null,
    provider: data.provider,
    mock: Boolean(data.mock),
  };
}

/**
 * Announcement / broadcast template for the admin Communication Hub.
 */
export async function sendBroadcastEmail({ to, subject, body, accessToken }) {
  const paragraphs = escapeHtml(body)
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin:0 0 14px;">${block.replace(/\n/g, '<br>')}</p>`
    )
    .join('');

  const html = renderEmailLayout({
    preheader: subject,
    eyebrow: "CITE '26 · Announcement",
    title: subject || 'Official announcement',
    bodyHtml: paragraphs,
  });

  return sendEmail({
    to,
    subject,
    html,
    text: body,
    accessToken,
  });
}
