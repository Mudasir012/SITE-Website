const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));

const formatPkr = (amount) => `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;

function wrapFinanceEmail({ eyebrow, heading, accent = '#065f46', bodyHtml }) {
  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; margin: 0; padding: 24px; color: #0f172a; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; }
          .header { background: #0b1b33; color: #ffffff; padding: 28px 24px; border-bottom: 4px solid ${accent}; }
          .eyebrow { margin: 0 0 6px; font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; color: #e2e8f0; font-weight: 700; }
          h1 { margin: 0; font-size: 20px; line-height: 1.25; }
          .body { padding: 28px 24px; font-size: 14px; line-height: 1.65; color: #334155; }
          .summary { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 18px 0; }
          .row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 13px; }
          .cta { display: inline-block; margin: 18px 0; padding: 12px 20px; background: #0b1b33; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 13px; }
          .alert { background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 14px; color: #991b1b; margin: 16px 0; }
          .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px 24px; font-size: 11px; text-align: center; color: #64748b; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <p class="eyebrow">${escapeHtml(eyebrow)}</p>
            <h1>${escapeHtml(heading)}</h1>
          </div>
          <div class="body">${bodyHtml}</div>
          <div class="footer">
            CITE 2026 Directorate • COMSATS University Islamabad, Abbottabad Campus
          </div>
        </div>
      </body>
    </html>
  `;
}

export function buildInvoiceIssuedEmail({
  ambassadorName,
  scope = 'team',
  teamReference,
  eventTitle,
  invoiceNumber,
  revisionNumber,
  memberCount,
  unitFeePkr,
  feeBreakdown = null,
  totalLiabilityPkr,
  priorPaidPkr,
  amountDuePkr,
  voidedInvoiceNumber = null,
  portalUrl,
}) {
  const isDelegation = scope === 'delegation';
  const isRevised = Boolean(voidedInvoiceNumber || Number(priorPaidPkr) > 0);
  const subjectPrefix = isDelegation ? teamReference || 'Campus Delegation' : `Team ${teamReference}`;
  const subject = isRevised
    ? `Revised Invoice ${invoiceNumber} for ${subjectPrefix} — CITE 2026`
    : `Invoice ${invoiceNumber} Issued for ${subjectPrefix} — CITE 2026`;

  const breakdownRowsHtml =
    Array.isArray(feeBreakdown) && feeBreakdown.length > 0
      ? `<div><strong>Fee Breakdown:</strong><ul>${feeBreakdown
          .map(
            (row) =>
              `<li>${escapeHtml(row.event_title || row.event_slug)}: ${escapeHtml(row.approved_count)} × ${escapeHtml(formatPkr(row.unit_fee_pkr))} = ${escapeHtml(formatPkr(row.subtotal_pkr))}</li>`
          )
          .join('')}</ul></div>`
      : '';

  const feeSummaryLineHtml =
    unitFeePkr !== null && unitFeePkr !== undefined
      ? `<div><strong>Eligible Approved Members:</strong> ${escapeHtml(memberCount)} × ${escapeHtml(formatPkr(unitFeePkr))}</div>`
      : `<div><strong>Eligible Approved Delegation Members:</strong> ${escapeHtml(memberCount)}</div>${breakdownRowsHtml}`;

  const submissionLabel = isDelegation
    ? `campus delegation submission (Revision #${escapeHtml(revisionNumber)}) for <strong>${escapeHtml(teamReference || 'your campus')}</strong>`
    : `team submission (Revision #${escapeHtml(revisionNumber)}) for <strong>${escapeHtml(teamReference)}</strong>`;

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(ambassadorName || 'Campus Ambassador')}</strong>,</p>
    <p>Your ${isRevised ? 'revised ' : ''}${submissionLabel} has been acknowledged by the CITE 2026 administration.</p>
    ${
      voidedInvoiceNumber
        ? `<p>The previous unpaid invoice <strong>${escapeHtml(voidedInvoiceNumber)}</strong> has been voided and replaced by this invoice.</p>`
        : ''
    }
    <div class="summary">
      <div><strong>Invoice Number:</strong> ${escapeHtml(invoiceNumber)}</div>
      <div><strong>${isDelegation ? 'Delegation' : 'Team Reference'}:</strong> ${escapeHtml(teamReference)}</div>
      <div><strong>${isDelegation ? 'Scope' : 'Event'}:</strong> ${escapeHtml(eventTitle)}</div>
      ${feeSummaryLineHtml}
      <div><strong>Current Total Liability:</strong> ${escapeHtml(formatPkr(totalLiabilityPkr))}</div>
      <div><strong>Previous Approved Payments:</strong> ${escapeHtml(formatPkr(priorPaidPkr))}</div>
      <div><strong>Amount Due (Pay in Full):</strong> ${escapeHtml(formatPkr(amountDuePkr))}</div>
    </div>
    <p>Please complete the payment in full for <strong>${escapeHtml(formatPkr(amountDuePkr))}</strong> and upload the payment receipt in the Ambassador Portal.</p>
    <p><a class="cta" href="${escapeHtml(portalUrl)}">Open Ambassador Portal</a></p>
  `;

  const breakdownTextLines =
    Array.isArray(feeBreakdown) && feeBreakdown.length > 0
      ? feeBreakdown.map(
          (row) =>
            `  - ${row.event_title || row.event_slug}: ${row.approved_count} x ${formatPkr(row.unit_fee_pkr)} = ${formatPkr(row.subtotal_pkr)}`
        )
      : [];

  const text = [
    `Dear ${ambassadorName || 'Campus Ambassador'},`,
    '',
    isDelegation
      ? `Delegation ${teamReference} (${eventTitle}) Revision #${revisionNumber} has been acknowledged.`
      : `Team ${teamReference} (${eventTitle}) Revision #${revisionNumber} has been acknowledged.`,
    voidedInvoiceNumber ? `Previous unpaid invoice ${voidedInvoiceNumber} has been voided.` : null,
    `Invoice Number: ${invoiceNumber}`,
    unitFeePkr !== null && unitFeePkr !== undefined
      ? `Eligible Members: ${memberCount} x ${formatPkr(unitFeePkr)}`
      : `Eligible Delegation Members: ${memberCount}`,
    ...breakdownTextLines,
    `Total Liability: ${formatPkr(totalLiabilityPkr)}`,
    `Previous Approved Payments: ${formatPkr(priorPaidPkr)}`,
    `Amount Due (Pay in Full): ${formatPkr(amountDuePkr)}`,
    '',
    `Upload your payment receipt in the Ambassador Portal: ${portalUrl}`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return {
    subject,
    html: wrapFinanceEmail({
      eyebrow: 'CITE 2026 • Finance Invoice',
      heading: isRevised ? `Revised Invoice ${invoiceNumber}` : `Invoice ${invoiceNumber} Issued`,
      accent: '#2563eb',
      bodyHtml,
    }),
    text,
  };
}

export function buildReceiptSubmittedEmail({
  ambassadorName,
  ambassadorEmail,
  university,
  teamReference,
  eventTitle,
  invoiceNumber,
  amountPkr,
  paymentMethod,
  transactionReference,
  paidOn,
  adminUrl,
}) {
  const subject = `Payment Receipt Submitted: ${invoiceNumber} (${teamReference}) — CITE 2026`;

  const bodyHtml = `
    <p>A new payment receipt has been submitted for verification.</p>
    <div class="summary">
      <div><strong>Invoice Number:</strong> ${escapeHtml(invoiceNumber)}</div>
      <div><strong>Team Reference:</strong> ${escapeHtml(teamReference)}</div>
      <div><strong>Event:</strong> ${escapeHtml(eventTitle)}</div>
      <div><strong>Ambassador:</strong> ${escapeHtml(ambassadorName)} (${escapeHtml(ambassadorEmail)})</div>
      <div><strong>Institution:</strong> ${escapeHtml(university || '—')}</div>
      <div><strong>Amount:</strong> ${escapeHtml(formatPkr(amountPkr))}</div>
      <div><strong>Method:</strong> ${escapeHtml(paymentMethod)}</div>
      <div><strong>Transaction Reference:</strong> ${escapeHtml(transactionReference)}</div>
      <div><strong>Payment Date:</strong> ${escapeHtml(paidOn)}</div>
    </div>
    <p>Review the private receipt image/PDF and approve or reject the payment in the Admin Portal.</p>
    <p><a class="cta" href="${escapeHtml(adminUrl)}">Review Payment in Admin Portal</a></p>
  `;

  const text = [
    `New payment receipt submitted for verification.`,
    `Invoice: ${invoiceNumber}`,
    `Team: ${teamReference} (${eventTitle})`,
    `Ambassador: ${ambassadorName} (${ambassadorEmail})`,
    `Amount: ${formatPkr(amountPkr)}`,
    `Method: ${paymentMethod}`,
    `Reference: ${transactionReference}`,
    `Date: ${paidOn}`,
    `Review in Admin Portal: ${adminUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapFinanceEmail({
      eyebrow: 'CITE 2026 • Finance Review Required',
      heading: `Receipt Submitted (${invoiceNumber})`,
      accent: '#d97706',
      bodyHtml,
    }),
    text,
  };
}

export function buildPaymentApprovedEmail({
  ambassadorName,
  teamReference,
  eventTitle,
  invoiceNumber,
  amountPkr,
  transactionReference,
  totalLiabilityPkr,
  totalApprovedPaidPkr,
  outstandingBalancePkr,
  portalUrl,
}) {
  const subject = `Payment Approved: ${invoiceNumber} (${teamReference}) — CITE 2026`;

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(ambassadorName || 'Campus Ambassador')}</strong>,</p>
    <p>Your payment for invoice <strong>${escapeHtml(invoiceNumber)}</strong> has been verified and approved by the CITE 2026 finance team.</p>
    <div class="summary">
      <div><strong>Team Reference:</strong> ${escapeHtml(teamReference)}</div>
      <div><strong>Event:</strong> ${escapeHtml(eventTitle)}</div>
      <div><strong>Approved Amount:</strong> ${escapeHtml(formatPkr(amountPkr))}</div>
      <div><strong>Transaction Reference:</strong> ${escapeHtml(transactionReference)}</div>
      <div><strong>Current Team Liability:</strong> ${escapeHtml(formatPkr(totalLiabilityPkr))}</div>
      <div><strong>Total Approved Payments:</strong> ${escapeHtml(formatPkr(totalApprovedPaidPkr))}</div>
      <div><strong>Remaining Balance:</strong> ${escapeHtml(formatPkr(outstandingBalancePkr))}</div>
    </div>
    <p><a class="cta" href="${escapeHtml(portalUrl)}">View Finance History</a></p>
  `;

  const text = [
    `Dear ${ambassadorName || 'Campus Ambassador'},`,
    '',
    `Your payment of ${formatPkr(amountPkr)} for invoice ${invoiceNumber} (Team ${teamReference}) has been approved.`,
    `Transaction Reference: ${transactionReference}`,
    `Total Liability: ${formatPkr(totalLiabilityPkr)}`,
    `Total Approved Paid: ${formatPkr(totalApprovedPaidPkr)}`,
    `Remaining Balance: ${formatPkr(outstandingBalancePkr)}`,
    '',
    `View details in the Ambassador Portal: ${portalUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapFinanceEmail({
      eyebrow: 'CITE 2026 • Payment Approved',
      heading: `Payment Approved (${invoiceNumber})`,
      accent: '#059669',
      bodyHtml,
    }),
    text,
  };
}

export function buildPaymentRejectedEmail({
  ambassadorName,
  teamReference,
  eventTitle,
  invoiceNumber,
  amountPkr,
  transactionReference,
  rejectionReason,
  portalUrl,
}) {
  const subject = `Payment Receipt Rejected: ${invoiceNumber} (${teamReference}) — CITE 2026`;

  const bodyHtml = `
    <p>Dear <strong>${escapeHtml(ambassadorName || 'Campus Ambassador')}</strong>,</p>
    <p>Your submitted payment receipt for invoice <strong>${escapeHtml(invoiceNumber)}</strong> (${escapeHtml(teamReference)} — ${escapeHtml(eventTitle)}) could not be approved.</p>
    <div class="alert">
      <strong>Reason for rejection:</strong> ${escapeHtml(rejectionReason)}
    </div>
    <div class="summary">
      <div><strong>Invoice Number:</strong> ${escapeHtml(invoiceNumber)}</div>
      <div><strong>Expected Amount:</strong> ${escapeHtml(formatPkr(amountPkr))}</div>
      <div><strong>Submitted Reference:</strong> ${escapeHtml(transactionReference)}</div>
    </div>
    <p>Invoice <strong>${escapeHtml(invoiceNumber)}</strong> remains unpaid. Please upload a corrected payment receipt in the Ambassador Portal.</p>
    <p><a class="cta" href="${escapeHtml(portalUrl)}">Resubmit Payment Receipt</a></p>
  `;

  const text = [
    `Dear ${ambassadorName || 'Campus Ambassador'},`,
    '',
    `Your payment receipt for invoice ${invoiceNumber} (Team ${teamReference}, ${formatPkr(amountPkr)}, ref ${transactionReference}) was rejected.`,
    `Rejection reason: ${rejectionReason}`,
    '',
    `Please resubmit a valid receipt in the Ambassador Portal: ${portalUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapFinanceEmail({
      eyebrow: 'CITE 2026 • Action Required',
      heading: `Payment Receipt Rejected (${invoiceNumber})`,
      accent: '#dc2626',
      bodyHtml,
    }),
    text,
  };
}
