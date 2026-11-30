// Shared HTML email shell used by the backend templates and the admin broadcast
// composer. Kept deliberately plain (tables + inline styles) because Gmail,
// Outlook and Apple Mail strip or ignore large parts of modern CSS.

export const EMAIL_FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));

const BADGE_TONES = {
  success: { background: '#ECFDF3', border: '#ABEFC6', color: '#027A48' },
  warning: { background: '#FFFAEB', border: '#FEDF89', color: '#B54708' },
  neutral: { background: '#F4F4F2', border: '#E4E4DE', color: '#444444' },
};

/**
 * Two-column detail table. Rows with an empty value are dropped so the email
 * never shows a blank "Venue:" line.
 */
export function detailsTable(rows) {
  const visible = (rows || []).filter((row) => row && String(row.value ?? '').trim() !== '');
  if (!visible.length) return '';

  const body = visible
    .map((row, index) => {
      const border = index === visible.length - 1 ? '' : 'border-bottom:1px solid #eceadf;';
      return `
        <tr>
          <td style="padding:12px 16px;${border}font-family:${EMAIL_FONT};font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:#8b8778;width:38%;vertical-align:top;">${escapeHtml(row.label)}</td>
          <td style="padding:12px 16px;${border}font-family:${EMAIL_FONT};font-size:14px;line-height:1.45;color:#141414;font-weight:600;vertical-align:top;">${escapeHtml(row.value)}</td>
        </tr>`;
    })
    .join('');

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e8e5d8;background:#faf9f4;border-collapse:collapse;margin:22px 0;">
      ${body}
    </table>`;
}

export function ctaButton({ href, label }) {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 10px;">
      <tr>
        <td style="background:#FCBF04;">
          <a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 26px;font-family:${EMAIL_FONT};font-size:12px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#050505;text-decoration:none;">${escapeHtml(label)}</a>
        </td>
      </tr>
    </table>`;
}

/**
 * Branded shell: hidden preheader, black header with gold rule, white body and
 * a muted footer. Everything is escaped before interpolation.
 */
export function renderEmailLayout({
  preheader = '',
  eyebrow = '',
  title = '',
  badge = null,
  bodyHtml = '',
  footerNote = '',
  contactEmail = '',
  siteUrl = '',
}) {
  const tone = BADGE_TONES[badge?.tone] || BADGE_TONES.neutral;
  const badgeHtml = badge
    ? `<div style="margin:0 0 18px;"><span style="display:inline-block;padding:5px 10px;background:${tone.background};border:1px solid ${tone.border};color:${tone.color};font-family:${EMAIL_FONT};font-size:10px;font-weight:800;letter-spacing:0.16em;text-transform:uppercase;">${escapeHtml(badge.label)}</span></div>`
    : '';

  const contactHtml = contactEmail
    ? ` · <a href="mailto:${escapeHtml(contactEmail)}" style="color:#8a6d1f;text-decoration:none;">${escapeHtml(contactEmail)}</a>`
    : '';
  const siteHtml = siteUrl
    ? `<br><a href="${escapeHtml(siteUrl)}" style="color:#8a6d1f;text-decoration:none;">${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))}</a>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light only">
    <meta name="supported-color-schemes" content="light">
    <title>${escapeHtml(title || eyebrow)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f2f2ee;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f2f2ee;">
      <tr>
        <td align="center" style="padding:28px 12px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e2da;">
            <tr>
              <td style="background:#050505;padding:30px 32px 26px;border-bottom:4px solid #FCBF04;">
                <div style="font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;color:#FCBF04;">${escapeHtml(eyebrow)}</div>
                <div style="margin-top:8px;font-family:${EMAIL_FONT};font-size:26px;line-height:1.15;font-weight:800;letter-spacing:-0.02em;text-transform:uppercase;color:#ffffff;">${escapeHtml(title)}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;font-family:${EMAIL_FONT};font-size:15px;line-height:1.65;color:#333333;">
                ${badgeHtml}
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="background:#f7f7f4;border-top:1px solid #e6e6de;padding:20px 32px;font-family:${EMAIL_FONT};font-size:11px;line-height:1.6;color:#777777;">
                ${escapeHtml(footerNote || 'COMSATS University Islamabad, Abbottabad Campus')}<br>
                Department of Computer Science · CITE 2026 Organizing Committee${contactHtml}${siteHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
