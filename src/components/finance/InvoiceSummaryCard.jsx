import { Printer, Receipt, X } from 'lucide-react';
import { escapeHtml, formatDateTime, formatPkr, printIsolatedHtml } from '../../lib/financeHelpers.js';

const invoiceStatusBadge = {
  issued: 'bg-blue-50 text-blue-800 border-blue-200',
  payment_submitted: 'bg-amber-50 text-amber-800 border-amber-200',
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  voided: 'bg-slate-100 text-slate-500 border-slate-200 line-through',
};

function buildPrintableInvoiceHtml({ invoice, teamReference, university, ambassadorName, paymentAccounts }) {
  const isDelegation = invoice.scope === 'delegation';
  const refLabel = teamReference || (isDelegation ? `${university || 'Campus'} Delegation` : '—');
  const breakdownRows = Array.isArray(invoice.fee_breakdown_snapshot)
    ? invoice.fee_breakdown_snapshot
        .map(
          (row) => `
            <tr>
              <td>${escapeHtml(row.event_title || row.event_slug)}</td>
              <td class="num">${escapeHtml(row.team_members ?? 0)}</td>
              <td class="num">${escapeHtml(row.solo_members ?? 0)}</td>
              <td class="num">${escapeHtml(row.approved_count)}</td>
              <td class="num">${escapeHtml(formatPkr(row.unit_fee_pkr))}</td>
              <td class="num bold">${escapeHtml(formatPkr(row.subtotal_pkr))}</td>
            </tr>`
        )
        .join('')
    : '';

  const accountsHtml =
    Array.isArray(paymentAccounts) && paymentAccounts.length > 0 && invoice.status !== 'voided'
      ? `
        <div class="accounts-box">
          <div class="section-title">Payment Accounts — Pay Full Amount To</div>
          <table>
            <thead>
              <tr>
                <th>Payment Type</th>
                <th>Account Title / Name</th>
                <th>Account Number / IBAN</th>
              </tr>
            </thead>
            <tbody>
              ${paymentAccounts
                .map(
                  (acc) => `
                    <tr>
                      <td class="bold">${escapeHtml(acc.payment_type)}</td>
                      <td>${escapeHtml(acc.account_name)}</td>
                      <td class="mono bold">${escapeHtml(acc.account_number)}</td>
                    </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(invoice.invoice_number)} — CITE 2026 Invoice</title>
    <style>
      @page { size: A4; margin: 16mm; }
      * { box-sizing: border-box; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 12px; line-height: 1.5; }
      .bill { max-width: 720px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 12px; padding: 24px; }
      .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 16px; }
      .eyebrow { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; }
      h1 { margin: 4px 0 2px; font-size: 22px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .meta { font-size: 11px; color: #475569; }
      .status { display: inline-block; border: 1px solid #94a3b8; border-radius: 999px; padding: 4px 10px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 24px; margin-bottom: 18px; }
      .label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
      .value { font-size: 12px; font-weight: 600; color: #0f172a; margin-top: 2px; }
      .section-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; margin-bottom: 8px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
      th, td { padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-align: left; font-size: 11px; }
      th { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; background: #f8fafc; }
      .num { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .bold { font-weight: 700; }
      .totals { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-top: 12px; }
      .total-row { display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 12px; }
      .total-row.final { border-top: 1.5px solid #cbd5e1; padding-top: 8px; margin-top: 8px; margin-bottom: 0; font-size: 15px; font-weight: 800; }
      .accounts-box { margin-top: 16px; border: 1px solid #bfdbfe; background: #eff6ff; border-radius: 8px; padding: 12px; }
      .footer { margin-top: 18px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 10px; color: #64748b; text-align: center; }
    </style>
  </head>
  <body>
    <div class="bill">
      <div class="header">
        <div>
          <div class="eyebrow">CITE 2026 Directorate • COMSATS University Islamabad, Abbottabad Campus</div>
          <h1>${escapeHtml(invoice.invoice_number)}</h1>
          <div class="meta">
            Issued ${escapeHtml(formatDateTime(invoice.issued_at))}
            ${invoice.paid_at ? ` · Paid ${escapeHtml(formatDateTime(invoice.paid_at))}` : ''}
            ${invoice.voided_at ? ` · Voided ${escapeHtml(formatDateTime(invoice.voided_at))}` : ''}
          </div>
        </div>
        <span class="status">${escapeHtml(String(invoice.status || 'issued').replace('_', ' '))}</span>
      </div>

      <div class="grid">
        <div>
          <div class="label">${isDelegation ? 'Delegation' : 'Team Reference'}</div>
          <div class="value">${escapeHtml(refLabel)}</div>
        </div>
        <div>
          <div class="label">${isDelegation ? 'Scope' : 'Event / Track'}</div>
          <div class="value">${escapeHtml(invoice.event_title)}</div>
        </div>
        ${ambassadorName ? `<div><div class="label">Ambassador</div><div class="value">${escapeHtml(ambassadorName)}</div></div>` : ''}
        ${university ? `<div><div class="label">Institution</div><div class="value">${escapeHtml(university)}</div></div>` : ''}
      </div>

      ${
        breakdownRows
          ? `<div class="section-title">Track Breakdown (${escapeHtml(invoice.member_count_snapshot)} approved students)</div>
             <table>
               <thead>
                 <tr>
                   <th>Event / Track</th>
                   <th class="num">Team</th>
                   <th class="num">Solo</th>
                   <th class="num">Approved</th>
                   <th class="num">Fee / Student</th>
                   <th class="num">Subtotal</th>
                 </tr>
               </thead>
               <tbody>${breakdownRows}</tbody>
             </table>`
          : ''
      }

      <div class="totals">
        <div class="total-row">
          <span>${
            invoice.unit_fee_pkr_snapshot !== null && invoice.unit_fee_pkr_snapshot !== undefined
              ? `Eligible Approved Members (${escapeHtml(invoice.member_count_snapshot)} × ${escapeHtml(formatPkr(invoice.unit_fee_pkr_snapshot))})`
              : `Total Eligible Approved Members (${escapeHtml(invoice.member_count_snapshot)})`
          }</span>
          <span class="mono bold">${escapeHtml(formatPkr(invoice.total_liability_snapshot_pkr))}</span>
        </div>
        <div class="total-row">
          <span>Less: Prior Approved Payments</span>
          <span class="mono bold">− ${escapeHtml(formatPkr(invoice.prior_approved_paid_pkr))}</span>
        </div>
        <div class="total-row final">
          <span>Amount Due (Pay in Full)</span>
          <span class="mono">${escapeHtml(formatPkr(invoice.amount_due_pkr))}</span>
        </div>
      </div>

      ${accountsHtml}

      ${
        invoice.void_reason
          ? `<p style="margin-top:12px;font-size:11px;color:#475569;"><strong>Void reason:</strong> ${escapeHtml(invoice.void_reason)}</p>`
          : ''
      }

      <div class="footer">CITE 2026 Finance Office • Official System-Generated Invoice</div>
    </div>
  </body>
</html>`;
}

export default function InvoiceSummaryCard({
  invoice,
  teamReference,
  university,
  ambassadorName,
  paymentAccounts = [],
  onClose = null,
  compact = false,
}) {
  if (!invoice) return null;

  const badgeCls = invoiceStatusBadge[invoice.status] || invoiceStatusBadge.issued;

  const handlePrintBill = () => {
    const html = buildPrintableInvoiceHtml({
      invoice,
      teamReference,
      university,
      ambassadorName,
      paymentAccounts,
    });
    printIsolatedHtml(html);
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm print:shadow-none print:border-slate-300">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-slate-700" aria-hidden="true" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-slate-500">
              CITE 2026 Finance Invoice
            </span>
          </div>
          <h3 className="mt-1 font-mono text-lg font-black text-slate-900">
            {invoice.invoice_number}
          </h3>
          <p className="text-xs text-slate-500">
            Issued {formatDateTime(invoice.issued_at)}
            {invoice.paid_at ? ` · Paid ${formatDateTime(invoice.paid_at)}` : ''}
            {invoice.voided_at ? ` · Voided ${formatDateTime(invoice.voided_at)}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <span className={`inline-flex rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase ${badgeCls}`}>
            {invoice.status.replace('_', ' ')}
          </span>
          {!compact && (
            <button
              type="button"
              onClick={handlePrintBill}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print / PDF
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close invoice view"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
        <div>
          <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {invoice.scope === 'delegation' ? 'Delegation' : 'Team'}
          </dt>
          <dd className="font-bold text-slate-900">
            {teamReference || (invoice.scope === 'delegation' ? `${university || 'Campus'} Delegation` : '—')}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {invoice.scope === 'delegation' ? 'Scope' : 'Event / Track'}
          </dt>
          <dd className="font-semibold text-slate-800">{invoice.event_title}</dd>
        </div>
        {ambassadorName && (
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ambassador</dt>
            <dd className="text-slate-700">{ambassadorName}</dd>
          </div>
        )}
        {university && (
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Institution</dt>
            <dd className="text-slate-700">{university}</dd>
          </div>
        )}
      </dl>

      <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
        {Array.isArray(invoice.fee_breakdown_snapshot) && invoice.fee_breakdown_snapshot.length > 0 ? (
          <div className="space-y-1.5 border-b border-slate-200 pb-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Track Breakdown ({invoice.member_count_snapshot} approved students)
            </div>
            {invoice.fee_breakdown_snapshot.map((row) => (
              <div key={row.event_slug} className="flex justify-between gap-2 text-slate-600">
                <span>
                  {row.event_title || row.event_slug} ({row.approved_count} × {formatPkr(row.unit_fee_pkr)})
                </span>
                <span className="font-mono font-semibold text-slate-800">
                  {formatPkr(row.subtotal_pkr)}
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="flex justify-between">
          <span className="text-slate-600">
            {invoice.unit_fee_pkr_snapshot !== null && invoice.unit_fee_pkr_snapshot !== undefined
              ? `Eligible Approved Members (${invoice.member_count_snapshot} × ${formatPkr(invoice.unit_fee_pkr_snapshot)})`
              : `Total Eligible Approved Members (${invoice.member_count_snapshot})`}
          </span>
          <span className="font-mono font-semibold text-slate-900">
            {formatPkr(invoice.total_liability_snapshot_pkr)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">Less: Prior Approved Payments</span>
          <span className="font-mono font-semibold text-emerald-700">
            − {formatPkr(invoice.prior_approved_paid_pkr)}
          </span>
        </div>
        <div className="border-t border-slate-200 pt-2 flex justify-between items-center">
          <span className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
            Amount Due (Pay in Full)
          </span>
          <span className="font-mono text-base font-black text-slate-900">
            {formatPkr(invoice.amount_due_pkr)}
          </span>
        </div>
      </div>

      {Array.isArray(paymentAccounts) && paymentAccounts.length > 0 && invoice.status !== 'voided' && (
        <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-800">
            Payment Accounts — Pay Full Amount To
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {paymentAccounts.map((acc) => (
              <div
                key={acc.id || `${acc.payment_type}-${acc.account_number}`}
                className="rounded-lg border border-blue-100 bg-white px-3 py-2"
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  {acc.payment_type}
                </div>
                <div className="mt-0.5 font-semibold text-slate-900">{acc.account_name}</div>
                <div className="font-mono text-[11px] font-bold text-slate-700">{acc.account_number}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {invoice.void_reason && (
        <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          <strong>Void reason:</strong> {invoice.void_reason}
        </p>
      )}
    </div>
  );
}
