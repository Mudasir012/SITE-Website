export const MAX_RECEIPT_BYTES = 3 * 1024 * 1024; // 3 MB

export const ALLOWED_RECEIPT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

export const PAYMENT_METHOD_OPTIONS = [
  { value: 'bank_transfer', label: 'Bank Transfer / IBFT' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'easypaisa', label: 'Easypaisa' },
  { value: 'cash_deposit', label: 'Bank Cash Deposit' },
  { value: 'other', label: 'Other' },
];

export function formatPkr(amount) {
  const num = Number(amount || 0);
  return `PKR ${Number.isFinite(num) ? num.toLocaleString('en-PK') : '0'}`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatCnic(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function formatPhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('0092')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('92')) digits = `0${digits.slice(2)}`;
  digits = digits.slice(0, 11);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

export function validateMemberInput(member) {
  const errors = {};
  const fullName = String(member?.fullName || '').trim();
  const email = String(member?.email || '').trim();
  const phoneDigits = String(member?.phone || '').replace(/\D/g, '');
  const normalizedPhone =
    phoneDigits.startsWith('0092') && phoneDigits.length === 14
      ? `0${phoneDigits.slice(4)}`
      : phoneDigits.startsWith('92') && phoneDigits.length === 12
        ? `0${phoneDigits.slice(2)}`
        : phoneDigits;
  const cnicDigits = String(member?.cnic || '').replace(/\D/g, '');

  if (fullName.length < 3) errors.fullName = 'Enter a full name (at least 3 characters).';
  else if (/\d/.test(fullName)) errors.fullName = 'Full name cannot contain numbers.';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!/^03\d{9}$/.test(normalizedPhone)) {
    errors.phone = 'Enter a valid Pakistani mobile number (03XX-XXXXXXX).';
  }

  if (cnicDigits.length !== 13) {
    errors.cnic = 'CNIC must be 13 digits.';
  }

  return errors;
}

export function validateReceiptFileMeta(file) {
  if (!file) return 'Select a receipt file (JPEG, PNG, WEBP, or PDF).';
  const size = Number(file.size || 0);
  if (size <= 0) return 'Selected file is empty.';
  if (size > MAX_RECEIPT_BYTES) return 'Receipt file must be 3 MB or smaller.';

  const type = String(file.type || '').toLowerCase();
  if (type && !ALLOWED_RECEIPT_MIME_TYPES.includes(type)) {
    return 'Unsupported file format. Only JPEG, PNG, WEBP, and PDF files are accepted.';
  }

  if (!type) {
    const name = String(file.name || '').toLowerCase();
    if (!/\.(jpe?g|png|webp|pdf)$/.test(name)) {
      return 'Unsupported file format. Only JPEG, PNG, WEBP, and PDF files are accepted.';
    }
  }

  return null;
}

export function financeStatusMeta(status) {
  switch (status) {
    case 'settled':
      return { label: 'Settled', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    case 'acknowledged':
      return { label: 'Invoice Issued', cls: 'bg-blue-50 text-blue-800 border-blue-200' };
    case 'payment_submitted':
      return { label: 'Receipt Under Review', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'submitted':
      return { label: 'Awaiting Admin Ack', cls: 'bg-sky-50 text-sky-800 border-sky-200' };
    case 'overpayment_review':
      return { label: 'Overpayment Review', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
    case 'draft':
    default:
      return { label: 'Not Submitted', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

export function filterDelegationRoster(roster = [], filter = 'all') {
  const list = Array.isArray(roster) ? roster : [];
  switch (filter) {
    case 'team':
      return list.filter((entry) => entry.registration_type === 'team');
    case 'solo':
      return list.filter((entry) => entry.registration_type === 'solo');
    case 'pending':
      return list.filter((entry) => entry.status === 'pending' || entry.status === 'endorsed');
    case 'approved':
      return list.filter((entry) => entry.status === 'approved');
    case 'rejected_or_waitlisted':
      return list.filter((entry) => entry.status === 'rejected' || entry.status === 'waitlisted');
    case 'all':
    default:
      return list;
  }
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printIsolatedHtml(html) {
  if (typeof document === 'undefined') return;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    win.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => {
      win.focus();
      win.print();
    }, 80);
    setTimeout(cleanup, 60000);
  };

  iframe.srcdoc = html;
}

export function createFinanceApi({
  request,
  fetchImpl = (...args) => globalThis.fetch(...args),
  getToken,
  apiBaseUrl = '',
} = {}) {
  async function requireToken() {
    const accessToken = await getToken();
    if (!accessToken) {
      throw new Error('Your session has expired. Please sign in again.');
    }
    return accessToken;
  }

  async function authedRequest(path, options = {}) {
    const accessToken = await requireToken();
    return request(path, { ...options, accessToken });
  }

  return {
    // Ambassador endpoints
    getAmbassadorTeams() {
      return authedRequest('/api/finance/ambassador/teams');
    },

    getAmbassadorDelegation() {
      return authedRequest('/api/finance/ambassador/delegation');
    },

    addTeamMember(teamId, member) {
      return authedRequest(`/api/finance/ambassador/teams/${encodeURIComponent(teamId)}/members`, {
        method: 'POST',
        body: JSON.stringify(member),
      });
    },

    updateTeamMember(teamId, memberId, member) {
      return authedRequest(
        `/api/finance/ambassador/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(member),
        }
      );
    },

    removeTeamMember(teamId, memberId) {
      return authedRequest(
        `/api/finance/ambassador/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
        { method: 'DELETE' }
      );
    },

    reviewTeamMember(teamId, memberId, decision) {
      return authedRequest(
        `/api/finance/ambassador/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}/review`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        }
      );
    },

    submitTeamForFinance(teamId) {
      return authedRequest(`/api/finance/ambassador/teams/${encodeURIComponent(teamId)}/submit`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
    },

    submitDelegationForFinance() {
      return authedRequest('/api/finance/ambassador/delegation/submit', {
        method: 'POST',
        body: JSON.stringify({}),
      });
    },

    submitInvoicePayment(invoiceId, payload) {
      return authedRequest(
        `/api/finance/ambassador/invoices/${encodeURIComponent(invoiceId)}/payments`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    },

    // Admin endpoints
    getAdminOverview() {
      return authedRequest('/api/finance/admin/overview');
    },

    getAdminRevisionDetail(revisionId) {
      return authedRequest(`/api/finance/admin/revisions/${encodeURIComponent(revisionId)}`);
    },

    getAdminDelegationOverview() {
      return authedRequest('/api/finance/admin/delegations/overview');
    },

    getAdminDelegationRevisionDetail(revisionId) {
      return authedRequest(
        `/api/finance/admin/delegations/revisions/${encodeURIComponent(revisionId)}`
      );
    },

    setTeamManagementOpen(open) {
      return authedRequest('/api/finance/admin/settings/team-management', {
        method: 'PATCH',
        body: JSON.stringify({ open: Boolean(open) }),
      });
    },

    setPaymentAccounts(accounts) {
      return authedRequest('/api/finance/admin/settings/payment-accounts', {
        method: 'PUT',
        body: JSON.stringify({ accounts }),
      });
    },

    acknowledgeRevision(revisionId, notes = '') {
      return authedRequest(
        `/api/finance/admin/revisions/${encodeURIComponent(revisionId)}/acknowledge`,
        {
          method: 'POST',
          body: JSON.stringify({ notes }),
        }
      );
    },

    acknowledgeDelegationRevision(revisionId, notes = '') {
      return authedRequest(
        `/api/finance/admin/delegations/revisions/${encodeURIComponent(revisionId)}/acknowledge`,
        {
          method: 'POST',
          body: JSON.stringify({ notes }),
        }
      );
    },

    reviewPayment(paymentId, decision, rejectionReason = '') {
      return authedRequest(`/api/finance/admin/payments/${encodeURIComponent(paymentId)}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, rejectionReason }),
      });
    },

    retryNotification(relatedType, relatedId, force = false) {
      return authedRequest(
        `/api/finance/admin/notifications/${encodeURIComponent(relatedType)}/${encodeURIComponent(relatedId)}/retry`,
        {
          method: 'POST',
          body: JSON.stringify({ force: Boolean(force) }),
        }
      );
    },

    // Authenticated private receipt stream (admin OR owning ambassador)
    async fetchReceiptBlob(paymentId) {
      const accessToken = await requireToken();
      let response;
      try {
        response = await fetchImpl(
          `${apiBaseUrl}/api/finance/payments/${encodeURIComponent(paymentId)}/receipt`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );
      } catch {
        throw new Error('Could not connect to download the receipt.');
      }

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData?.error || `Receipt download failed (HTTP ${response.status}).`);
      }

      const blob = await response.blob();
      const mimeType = response.headers.get('content-type') || blob.type || 'application/octet-stream';
      return { blob, mimeType };
    },
  };
}
