import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Printer, X } from 'lucide-react';
import { financeApi } from '../../lib/financeApi.js';
import { escapeHtml, formatDateTime, formatPkr, printIsolatedHtml } from '../../lib/financeHelpers.js';

export default function ReceiptViewerModal({ payment, onClose }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [objectUrl, setObjectUrl] = useState('');
  const [mimeType, setMimeType] = useState('');
  const pdfFrameRef = useRef(null);

  useEffect(() => {
    if (!payment?.id) return undefined;

    let cancelled = false;
    let createdUrl = '';

    setLoading(true);
    setError('');
    setObjectUrl('');

    financeApi
      .fetchReceiptBlob(payment.id)
      .then(({ blob, mimeType: detectedType }) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setMimeType(detectedType || payment.receipt_mime_type || '');
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || 'Could not load receipt preview.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [payment]);

  if (!payment) return null;

  const isPdf = (mimeType || payment.receipt_mime_type) === 'application/pdf';

  const handlePrintReceipt = () => {
    if (!objectUrl) return;
    if (isPdf) {
      pdfFrameRef.current?.contentWindow?.focus();
      pdfFrameRef.current?.contentWindow?.print();
      return;
    }

    printIsolatedHtml(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(payment.receipt_filename || 'Payment Receipt')}</title>
    <style>
      @page { size: A4; margin: 14mm; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; margin: 0; }
      .meta { border-bottom: 1px solid #cbd5e1; padding-bottom: 10px; margin-bottom: 14px; font-size: 12px; }
      .title { font-weight: 700; font-size: 15px; margin-bottom: 4px; }
      img { max-width: 100%; max-height: 85vh; display: block; margin: 0 auto; object-fit: contain; }
    </style>
  </head>
  <body>
    <div class="meta">
      <div class="title">CITE 2026 Payment Receipt — ${escapeHtml(formatPkr(payment.amount_pkr))}</div>
      <div>Ref: ${escapeHtml(payment.transaction_reference)} · Submitted ${escapeHtml(formatDateTime(payment.submitted_at))}</div>
    </div>
    <img src="${escapeHtml(objectUrl)}" alt="Payment receipt" />
  </body>
</html>`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Private payment receipt"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FileText className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span className="truncate">{payment.receipt_filename || 'Payment Receipt'}</span>
            </h3>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
              {formatPkr(payment.amount_pkr)} · Ref: {payment.transaction_reference} · Submitted{' '}
              {formatDateTime(payment.submitted_at)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {objectUrl && (
              <>
                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Print
                </button>
                <a
                  href={objectUrl}
                  download={payment.receipt_filename || 'receipt'}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download
                </a>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close receipt viewer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center min-h-[320px]">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-slate-600" />
              <span>Decrypting &amp; streaming private receipt…</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {error}
            </div>
          ) : isPdf ? (
            <iframe
              ref={pdfFrameRef}
              src={objectUrl}
              title={payment.receipt_filename || 'Receipt PDF'}
              className="h-[68vh] w-full rounded-xl border border-slate-200 bg-white"
            />
          ) : (
            <img
              src={objectUrl}
              alt={payment.receipt_filename || 'Payment receipt'}
              className="max-h-[68vh] w-auto rounded-xl border border-slate-200 bg-white object-contain shadow-sm"
            />
          )}
        </div>
      </div>
    </div>
  );
}
