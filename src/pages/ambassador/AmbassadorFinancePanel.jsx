import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Edit2,
  Eye,
  FileText,
  Filter,
  Info,
  Loader2,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import InvoiceSummaryCard from '../../components/finance/InvoiceSummaryCard.jsx';
import ReceiptViewerModal from '../../components/finance/ReceiptViewerModal.jsx';
import PagePanel from '../../components/PagePanel.jsx';
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  filterDelegationRoster,
  financeApi,
  financeStatusMeta,
  formatCnic,
  formatDateOnly,
  formatDateTime,
  formatPhone,
  formatPkr,
  MAX_RECEIPT_BYTES,
  PAYMENT_METHOD_OPTIONS,
  readFileAsBase64,
  validateMemberInput,
  validateReceiptFileMeta,
} from '../../lib/financeApi.js';
import ConfirmationModal from '../admin/ConfirmationModal.jsx';

const ROSTER_FILTERS = [
  { id: 'all', label: 'All students' },
  { id: 'team', label: 'Team registrations' },
  { id: 'solo', label: 'Solo registrations' },
  { id: 'pending', label: 'Pending approval' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected_or_waitlisted', label: 'Rejected or waitlisted' },
];

function ReceiptUploadForm({
  invoice,
  paymentAccounts = [],
  receiptForm,
  setReceiptForm,
  receiptError,
  setReceiptError,
  busyKey,
  onSubmit,
}) {
  const [copiedId, setCopiedId] = useState('');
  if (!invoice) return null;

  const handleCopyAccount = (acc) => {
    const num = String(acc.account_number || '');
    if (!num || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(num).then(() => {
      const key = acc.id || acc.account_number;
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? '' : prev)), 1500);
    }).catch(() => {});
  };

  return (
    <form
      onSubmit={(e) => onSubmit(e, invoice)}
      className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm space-y-4"
    >
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Upload className="h-4 w-4 text-blue-600" />
          Upload Payment Receipt for {invoice.invoice_number}
        </h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Full payment required: <strong>{formatPkr(invoice.amount_due_pkr)}</strong>. Accepted: JPEG, PNG, WEBP, or PDF up to 3 MB.
        </p>
      </div>

      {Array.isArray(paymentAccounts) && paymentAccounts.length > 0 ? (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-900">
            <Building2 className="h-3.5 w-3.5 text-blue-700" />
            Where to Pay — Transfer {formatPkr(invoice.amount_due_pkr)} to any account below
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {paymentAccounts.map((acc) => {
              const key = acc.id || `${acc.payment_type}-${acc.account_number}`;
              const isCopied = copiedId === (acc.id || acc.account_number);
              return (
                <div
                  key={key}
                  className="flex items-start justify-between gap-2 rounded-xl border border-blue-100 bg-white p-3"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                      {acc.payment_type}
                    </div>
                    <div className="mt-0.5 font-semibold text-slate-900 truncate">
                      {acc.account_name}
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-bold text-slate-800 break-all">
                      {acc.account_number}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyAccount(acc)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                    title="Copy account number"
                  >
                    {isCopied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    {isCopied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Contact CITE 2026 organizers for bank / payment account instructions before submitting your receipt.
        </div>
      )}

      {receiptError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {receiptError}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 text-xs">
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Payment Method *
          </label>
          <select
            value={receiptForm.paymentMethod}
            onChange={(e) => setReceiptForm((p) => ({ ...p, paymentMethod: e.target.value }))}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          >
            {PAYMENT_METHOD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Transaction Reference *
          </label>
          <input
            type="text"
            value={receiptForm.transactionReference}
            onChange={(e) =>
              setReceiptForm((p) => ({ ...p, transactionReference: e.target.value }))
            }
            placeholder="e.g. IBFT-984210"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Payment Date *
          </label>
          <input
            type="date"
            value={receiptForm.paidOn}
            onChange={(e) => setReceiptForm((p) => ({ ...p, paidOn: e.target.value }))}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Payer / Account Title (Optional)
          </label>
          <input
            type="text"
            value={receiptForm.payerName}
            onChange={(e) => setReceiptForm((p) => ({ ...p, payerName: e.target.value }))}
            placeholder="Account holder name"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Receipt File (JPEG, PNG, WEBP, PDF — max 3 MB) *
          </label>
          <input
            type="file"
            accept={ALLOWED_RECEIPT_MIME_TYPES.join(',')}
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              setReceiptError(file ? validateReceiptFileMeta(file) || '' : '');
              setReceiptForm((p) => ({ ...p, file }));
            }}
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-1 file:text-xs file:font-bold file:text-white"
          />
          {receiptForm.file && (
            <p className="mt-1 font-mono text-[11px] text-slate-500">
              Selected: {receiptForm.file.name} ({Math.round(receiptForm.file.size / 1024)} KB / max{' '}
              {Math.round(MAX_RECEIPT_BYTES / (1024 * 1024))} MB)
            </p>
          )}
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Notes (Optional)
          </label>
          <input
            type="text"
            value={receiptForm.notes}
            onChange={(e) => setReceiptForm((p) => ({ ...p, notes: e.target.value }))}
            placeholder="Any extra payment note for the finance team"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={Boolean(busyKey)}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
        >
          {busyKey === 'upload-receipt' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          Submit Payment Receipt
        </button>
      </div>
    </form>
  );
}

const EMPTY_MEMBER = { fullName: '', email: '', phone: '', cnic: '' };

const memberStatusBadge = {
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  endorsed: 'bg-sky-50 text-sky-700 border-sky-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  waitlisted: 'bg-slate-100 text-slate-600 border-slate-200',
};

const paymentStatusBadge = {
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  pending_review: 'bg-amber-50 text-amber-800 border-amber-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
};

export default function AmbassadorFinancePanel({ initialTeamId = null, onTeamsUpdated = null }) {
  const [data, setData] = useState({
    team_management_open: false,
    payment_accounts: [],
    ambassador: null,
    delegation: null,
    teams: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState(initialTeamId);
  const [rosterFilter, setRosterFilter] = useState('all');
  const [busyKey, setBusyKey] = useState('');

  // Member add/edit state
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState(EMPTY_MEMBER);
  const [addErrors, setAddErrors] = useState({});

  const [editingMemberId, setEditingMemberId] = useState('');
  const [editForm, setEditForm] = useState(EMPTY_MEMBER);
  const [editErrors, setEditErrors] = useState({});

  // Invoice & Receipt modal/form state
  const [viewingInvoice, setViewingInvoice] = useState(null);
  const [viewingReceipt, setViewingReceipt] = useState(null);
  const [receiptForm, setReceiptForm] = useState({
    paymentMethod: 'bank_transfer',
    transactionReference: '',
    paidOn: new Date().toISOString().slice(0, 10),
    payerName: '',
    notes: '',
    file: null,
  });
  const [receiptError, setReceiptError] = useState('');

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    isDestructive: false,
    action: null,
  });

  const loadFinanceTeams = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const res = await financeApi.getAmbassadorDelegation();
      setData({
        team_management_open: Boolean(res?.team_management_open),
        payment_accounts: res?.payment_accounts || [],
        ambassador: res?.ambassador || null,
        delegation: res?.delegation || null,
        teams: res?.teams || [],
      });
    } catch (err) {
      setError(err?.message || 'Could not load delegation management and finance data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFinanceTeams();
  }, [loadFinanceTeams]);

  useEffect(() => {
    if (initialTeamId) setSelectedTeamId(initialTeamId);
  }, [initialTeamId]);

  const activeTeam = useMemo(
    () => data.teams.find((t) => t.id === selectedTeamId) || null,
    [data.teams, selectedTeamId]
  );

  const resetForms = () => {
    setShowAddForm(false);
    setAddForm(EMPTY_MEMBER);
    setAddErrors({});
    setEditingMemberId('');
    setEditForm(EMPTY_MEMBER);
    setEditErrors({});
    setReceiptError('');
  };

  const handleSelectTeam = (teamId) => {
    setSelectedTeamId(teamId);
    setNotice('');
    setError('');
    resetForms();
    setViewingInvoice(null);
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    if (!activeTeam || busyKey) return;

    const errs = validateMemberInput(addForm);
    setAddErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setBusyKey('add-member');
    setError('');
    setNotice('');
    try {
      await financeApi.addTeamMember(activeTeam.id, {
        fullName: addForm.fullName.trim(),
        email: addForm.email.trim(),
        phone: addForm.phone,
        cnic: addForm.cnic,
      });
      setAddForm(EMPTY_MEMBER);
      setShowAddForm(false);
      setNotice('Member added as pending. Endorse the member below so the admin can approve them.');
      await loadFinanceTeams();
      onTeamsUpdated?.();
    } catch (err) {
      setError(err?.message || 'Could not add team member.');
    } finally {
      setBusyKey('');
    }
  };

  const startEditMember = (member) => {
    setEditingMemberId(member.id);
    setEditForm({
      fullName: member.full_name || '',
      email: member.user_email || '',
      phone: formatPhone(member.phone || ''),
      cnic: formatCnic(member.cnic || ''),
    });
    setEditErrors({});
    setError('');
  };

  const handleSaveEditMember = async (e) => {
    e.preventDefault();
    if (!activeTeam || !editingMemberId || busyKey) return;

    const errs = validateMemberInput(editForm);
    setEditErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setBusyKey(`edit-${editingMemberId}`);
    setError('');
    setNotice('');
    try {
      await financeApi.updateTeamMember(activeTeam.id, editingMemberId, {
        fullName: editForm.fullName.trim(),
        email: editForm.email.trim(),
        phone: editForm.phone,
        cnic: editForm.cnic,
      });
      setEditingMemberId('');
      setNotice('Member details updated.');
      await loadFinanceTeams();
      onTeamsUpdated?.();
    } catch (err) {
      setError(err?.message || 'Could not update member details.');
    } finally {
      setBusyKey('');
    }
  };

  const confirmRemoveMember = (member) => {
    if (!activeTeam) return;
    setConfirmModal({
      isOpen: true,
      title: 'Remove Team Member',
      message: `Remove "${member.full_name}" from team ${activeTeam.reference}? Their registration will be soft-deleted while preserving history.`,
      confirmText: 'Remove Member',
      isDestructive: true,
      action: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        setBusyKey(`remove-${member.id}`);
        setError('');
        setNotice('');
        try {
          await financeApi.removeTeamMember(activeTeam.id, member.id);
          setNotice(`${member.full_name} was removed from the team.`);
          await loadFinanceTeams();
          onTeamsUpdated?.();
        } catch (err) {
          setError(err?.message || 'Could not remove team member.');
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const handleReviewMember = async (member, decision) => {
    if (!activeTeam || busyKey) return;
    setBusyKey(`review-${member.id}`);
    setError('');
    setNotice('');
    try {
      await financeApi.reviewTeamMember(activeTeam.id, member.id, decision);
      setNotice(
        decision === 'approved'
          ? `${member.full_name} endorsed. Admin approval is still required before they become billable.`
          : `${member.full_name} was rejected.`
      );
      await loadFinanceTeams();
      onTeamsUpdated?.();
    } catch (err) {
      setError(err?.message || 'Could not update member review.');
    } finally {
      setBusyKey('');
    }
  };

  const confirmSubmitDelegationForFinance = () => {
    const delegation = data.delegation;
    if (!delegation) return;
    const approvedTotal = delegation.counts?.approved_billable_total || 0;
    const pendingCount = delegation.counts?.pending_approval || 0;
    setConfirmModal({
      isOpen: true,
      title: `Submit ${delegation.university || 'Campus'} Delegation for Finance Review`,
      message: `Submit ${approvedTotal} approved billable student(s) (${delegation.counts?.approved_team_members || 0} team + ${delegation.counts?.approved_solos || 0} solo) totaling ${formatPkr(delegation.live_billable_liability_pkr)} for admin acknowledgement and consolidated invoicing?${
        pendingCount > 0
          ? ` Note: ${pendingCount} pending student(s) are excluded until admin approves them.`
          : ''
      }`,
      confirmText: 'Submit Delegation',
      isDestructive: false,
      action: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        setBusyKey('submit-delegation');
        setError('');
        setNotice('');
        try {
          const res = await financeApi.submitDelegationForFinance();
          setNotice(
            `Delegation Revision #${res.revision_number} submitted (${res.eligible_member_count} approved billable student(s): ${res.eligible_team_member_count} team + ${res.eligible_solo_count} solo). Awaiting admin acknowledgement.`
          );
          await loadFinanceTeams();
        } catch (err) {
          setError(err?.message || 'Could not submit delegation for finance review.');
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const confirmSubmitForFinance = () => {
    if (!activeTeam) return;
    setConfirmModal({
      isOpen: true,
      title: `Submit ${activeTeam.reference} for Finance Review`,
      message: `Submit ${activeTeam.counts?.approved || 0} approved member(s) for admin acknowledgement and invoice calculation?`,
      confirmText: 'Submit Roster',
      isDestructive: false,
      action: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        setBusyKey('submit-finance');
        setError('');
        setNotice('');
        try {
          const res = await financeApi.submitTeamForFinance(activeTeam.id);
          setNotice(
            `Revision #${res.revision_number} submitted (${res.eligible_member_count} approved member(s)). Awaiting admin acknowledgement.`
          );
          await loadFinanceTeams();
        } catch (err) {
          setError(err?.message || 'Could not submit team for finance review.');
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const handleReceiptSubmit = (e, invoice) => {
    e.preventDefault();
    if (!invoice || busyKey) return;
    setReceiptError('');

    if (!receiptForm.transactionReference.trim() || receiptForm.transactionReference.trim().length < 2) {
      setReceiptError('Enter the transaction reference / receipt ID.');
      return;
    }
    if (!receiptForm.paidOn) {
      setReceiptError('Select the payment date.');
      return;
    }
    const fileError = validateReceiptFileMeta(receiptForm.file);
    if (fileError) {
      setReceiptError(fileError);
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: `Submit Receipt for ${invoice.invoice_number}`,
      message: `Submit full payment receipt of ${formatPkr(invoice.amount_due_pkr)} (Ref: ${receiptForm.transactionReference.trim()})? While under admin review, team edits will be locked.`,
      confirmText: 'Submit Receipt',
      isDestructive: false,
      action: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        setBusyKey('upload-receipt');
        setError('');
        setNotice('');
        setReceiptError('');
        try {
          const fileBase64 = await readFileAsBase64(receiptForm.file);
          const res = await financeApi.submitInvoicePayment(invoice.id, {
            paymentMethod: receiptForm.paymentMethod,
            transactionReference: receiptForm.transactionReference.trim(),
            paidOn: receiptForm.paidOn,
            payerName: receiptForm.payerName.trim() || null,
            notes: receiptForm.notes.trim() || null,
            fileName: receiptForm.file.name,
            mimeType: receiptForm.file.type || undefined,
            fileBase64,
          });
          setReceiptForm({
            paymentMethod: 'bank_transfer',
            transactionReference: '',
            paidOn: new Date().toISOString().slice(0, 10),
            payerName: '',
            notes: '',
            file: null,
          });
          setNotice(
            res?.emailNotification?.sent === false
              ? `Receipt submitted for ${invoice.invoice_number} and is pending admin review (admin alert email failed: ${res.emailNotification.error}).`
              : `Payment receipt submitted for ${invoice.invoice_number} and is now pending admin verification.`
          );
          await loadFinanceTeams();
        } catch (err) {
          setReceiptError(err?.message || 'Could not upload payment receipt.');
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  // ── Team Detail View ──
  if (activeTeam) {
    const account = activeTeam.finance_account || {};
    const track = activeTeam.track || {};
    const members = activeTeam.members || [];
    const counts = activeTeam.counts || {};
    const revisions = activeTeam.revisions || [];
    const invoices = activeTeam.invoices || [];
    const payments = activeTeam.payments || [];

    const hasPendingReceipt = payments.some((p) => p.status === 'pending_review');
    const hasPendingRevision = revisions.some((r) => r.status === 'submitted');
    const canEditTeam = data.team_management_open && !hasPendingReceipt;

    let editBlockedReason = '';
    if (!data.team_management_open) {
      editBlockedReason = 'Team management is currently closed by the administrator.';
    } else if (hasPendingReceipt) {
      editBlockedReason = 'Team edits are locked while a payment receipt is pending admin review.';
    }

    const awaitingDecisionCount = (counts.pending || 0) + (counts.endorsed || 0);
    const minSize = Number(track.min_team_size || 1);
    const maxSize = Number(track.max_team_size || 1);
    const activeTotal = Number(counts.active_total || 0);
    const approvedCount = Number(counts.approved || 0);

    let submitBlockedReason = '';
    if (hasPendingReceipt) {
      submitBlockedReason = 'Cannot submit a new revision while a payment receipt is pending review.';
    } else if (awaitingDecisionCount > 0) {
      submitBlockedReason = `${awaitingDecisionCount} member(s) are still pending endorsement or admin approval. Only approved members are billable.`;
    } else if (approvedCount === 0) {
      submitBlockedReason = 'No admin-approved eligible members are on this team yet.';
    } else if (approvedCount < minSize) {
      submitBlockedReason = `At least ${minSize} approved member(s) required (currently ${approvedCount}).`;
    } else if (approvedCount > maxSize) {
      submitBlockedReason = `At most ${maxSize} approved member(s) allowed (currently ${approvedCount}).`;
    } else if (track.fee_resolution_status === 'unresolved') {
      submitBlockedReason = 'This event fee is unresolved by administration. Contact organizers.';
    }

    const activeInvoice = invoices.find((inv) => ['issued', 'payment_submitted'].includes(inv.status)) || null;
    const latestRejectedOnActive = activeInvoice
      ? payments.find((p) => p.invoice_id === activeInvoice.id && p.status === 'rejected')
      : null;
    const canUploadReceipt =
      Boolean(activeInvoice) &&
      activeInvoice.status === 'issued' &&
      !account.has_unacknowledged_changes &&
      !hasPendingRevision;

    const statusBadge = financeStatusMeta(account.finance_status);

    return (
      <div className="space-y-5">
        <PagePanel
          onBack={() => handleSelectTeam(null)}
          backLabel="Back to all teams"
          breadcrumb={[
            { label: 'Team Management & Finance', onClick: () => handleSelectTeam(null) },
            { label: activeTeam.reference || 'Team' },
          ]}
          meta={`${activeTeam.event_name} · ${activeTeam.university || '—'} · Team Size ${minSize}–${maxSize}`}
          title={activeTeam.reference || 'Team'}
          subtitle={`Approved billable members: ${approvedCount} · Track fee: ${
            track.fee_amount_pkr != null ? `${formatPkr(track.fee_amount_pkr)} / member` : 'Unresolved'
          }`}
          actions={
            <span className={`inline-flex rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase ${statusBadge.cls}`}>
              {statusBadge.label}
            </span>
          }
        >
          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-700">
              {notice}
            </div>
          )}

          {/* Cumulative Finance Summary */}
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Current Liability
              </div>
              <div className="mt-1 font-mono text-lg font-black text-slate-900">
                {formatPkr(account.current_liability_pkr)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                From last acknowledged revision
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Approved Payments
              </div>
              <div className="mt-1 font-mono text-lg font-black text-emerald-700">
                {formatPkr(account.total_approved_paid_pkr)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Verified received</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Outstanding Balance
              </div>
              <div className="mt-1 font-mono text-lg font-black text-blue-700">
                {formatPkr(account.outstanding_balance_pkr)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Remaining due</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Billable Approved
              </div>
              <div className="mt-1 font-mono text-lg font-black text-slate-900">
                {approvedCount} / {maxSize}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {awaitingDecisionCount > 0 ? `${awaitingDecisionCount} awaiting approval` : 'All active decided'}
              </div>
            </div>
          </div>

          {account.finance_status === 'overpayment_review' && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <strong>Overpayment Flagged ({formatPkr(account.overpaid_credit_pkr)} credit):</strong>{' '}
                Approved payments exceed the current acknowledged liability. An administrator will review this credit manually.
              </div>
            </div>
          )}

          {account.has_unacknowledged_changes && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <strong>Unacknowledged roster changes:</strong> Submit your updated team below once all members are approved so administration can issue a revised invoice.
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Left 2 Columns: Roster + Invoices + Payments */}
            <div className="min-w-0 space-y-6 lg:col-span-2">
              {/* Roster Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Users className="h-4 w-4 text-slate-600" aria-hidden="true" />
                      Team Roster ({members.length})
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Only <strong>approved</strong> members count toward billing. Pending, endorsed, waitlisted, and rejected members are excluded.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!canEditTeam || activeTotal >= maxSize || Boolean(busyKey)}
                    onClick={() => {
                      setShowAddForm((v) => !v);
                      setAddErrors({});
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
                    title={
                      !canEditTeam
                        ? editBlockedReason
                        : activeTotal >= maxSize
                          ? `Maximum team size (${maxSize}) reached`
                          : 'Add a new team member'
                    }
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add Member ({activeTotal}/{maxSize})
                  </button>
                </div>

                {!canEditTeam && (
                  <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span>{editBlockedReason}</span>
                  </div>
                )}

                {showAddForm && canEditTeam && (
                  <form
                    onSubmit={handleAddMember}
                    className="mt-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        Add New Member (Enters Approval Workflow as Pending)
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="text-slate-400 hover:text-slate-700"
                        aria-label="Cancel adding member"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <input
                          type="text"
                          value={addForm.fullName}
                          onChange={(e) => setAddForm((p) => ({ ...p, fullName: e.target.value }))}
                          placeholder="Full name"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        {addErrors.fullName && <p className="mt-1 text-[11px] text-rose-600">{addErrors.fullName}</p>}
                      </div>
                      <div>
                        <input
                          type="email"
                          value={addForm.email}
                          onChange={(e) => setAddForm((p) => ({ ...p, email: e.target.value }))}
                          placeholder="Email address"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        {addErrors.email && <p className="mt-1 text-[11px] text-rose-600">{addErrors.email}</p>}
                      </div>
                      <div>
                        <input
                          type="tel"
                          value={addForm.phone}
                          onChange={(e) => setAddForm((p) => ({ ...p, phone: formatPhone(e.target.value) }))}
                          placeholder="0300-1234567"
                          maxLength={12}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        {addErrors.phone && <p className="mt-1 text-[11px] text-rose-600">{addErrors.phone}</p>}
                      </div>
                      <div>
                        <input
                          type="text"
                          value={addForm.cnic}
                          onChange={(e) => setAddForm((p) => ({ ...p, cnic: formatCnic(e.target.value) }))}
                          placeholder="12345-1234567-1"
                          maxLength={15}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        {addErrors.cnic && <p className="mt-1 text-[11px] text-rose-600">{addErrors.cnic}</p>}
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busyKey === 'add-member'}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                      >
                        {busyKey === 'add-member' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Save Member
                      </button>
                    </div>
                  </form>
                )}

                <ul className="mt-4 divide-y divide-slate-100">
                  {members.map((m) => {
                    const isEditingThis = editingMemberId === m.id;
                    const canReviewThis = ['pending', 'endorsed'].includes(m.status);
                    return (
                      <li key={m.id} className="py-3.5">
                        {isEditingThis ? (
                          <form onSubmit={handleSaveEditMember} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <div>
                                <input
                                  type="text"
                                  value={editForm.fullName}
                                  onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                  placeholder="Full name"
                                />
                                {editErrors.fullName && <p className="mt-1 text-[10px] text-rose-600">{editErrors.fullName}</p>}
                              </div>
                              <div>
                                <input
                                  type="email"
                                  value={editForm.email}
                                  onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))}
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                  placeholder="Email"
                                />
                                {editErrors.email && <p className="mt-1 text-[10px] text-rose-600">{editErrors.email}</p>}
                              </div>
                              <div>
                                <input
                                  type="tel"
                                  value={editForm.phone}
                                  onChange={(e) => setEditForm((p) => ({ ...p, phone: formatPhone(e.target.value) }))}
                                  maxLength={12}
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                                  placeholder="Phone"
                                />
                                {editErrors.phone && <p className="mt-1 text-[10px] text-rose-600">{editErrors.phone}</p>}
                              </div>
                              <div>
                                <input
                                  type="text"
                                  value={editForm.cnic}
                                  onChange={(e) => setEditForm((p) => ({ ...p, cnic: formatCnic(e.target.value) }))}
                                  maxLength={15}
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                                  placeholder="CNIC"
                                />
                                {editErrors.cnic && <p className="mt-1 text-[10px] text-rose-600">{editErrors.cnic}</p>}
                              </div>
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMemberId('')}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={Boolean(busyKey)}
                                className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-bold text-white"
                              >
                                Save
                              </button>
                            </div>
                          </form>
                        ) : (
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-900">{m.full_name}</span>
                                <span className="font-mono text-[10px] text-slate-400">{m.reference}</span>
                                {m.is_leader && (
                                  <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                                    Team Lead
                                  </span>
                                )}
                                <span
                                  className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                                    memberStatusBadge[m.status] || memberStatusBadge.waitlisted
                                  }`}
                                >
                                  {m.status}
                                </span>
                                {m.status === 'approved' ? (
                                  <span className="text-[10px] font-semibold text-emerald-700">Billable</span>
                                ) : (
                                  <span className="text-[10px] text-slate-400">Not billed</span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[11px] text-slate-500">
                                <span>{m.user_email}</span>
                                <span>{formatPhone(m.phone)}</span>
                                <span>{formatCnic(m.cnic)}</span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {canReviewThis && (
                                <>
                                  {m.status === 'pending' && (
                                    <button
                                      type="button"
                                      disabled={Boolean(busyKey)}
                                      onClick={() => handleReviewMember(m, 'approved')}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold uppercase text-white hover:bg-emerald-700 disabled:opacity-50"
                                      title="Endorse member for admin approval"
                                    >
                                      <Award className="h-3 w-3" />
                                      Endorse
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => handleReviewMember(m, 'rejected')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-bold uppercase text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    Reject
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                disabled={!canEditTeam || Boolean(busyKey)}
                                onClick={() => startEditMember(m)}
                                title={canEditTeam ? 'Edit member details' : editBlockedReason}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Edit2 className="h-3 w-3" />
                                Edit
                              </button>

                              {m.is_leader ? (
                                <span
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] text-slate-400"
                                  title="The team leader cannot be removed or replaced."
                                >
                                  <Lock className="h-3 w-3" />
                                  Lead locked
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={!canEditTeam || Boolean(busyKey)}
                                  onClick={() => confirmRemoveMember(m)}
                                  title={canEditTeam ? 'Remove member' : editBlockedReason}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Active Invoice & Payment Receipt Submission */}
              {activeInvoice && (
                <div className="space-y-4">
                  <InvoiceSummaryCard
                    invoice={activeInvoice}
                    teamReference={activeTeam.reference}
                    university={activeTeam.university}
                    ambassadorName={data.ambassador?.full_name}
                    paymentAccounts={data.payment_accounts}
                  />

                  {latestRejectedOnActive && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                      <p className="font-bold">Previous Receipt Rejected</p>
                      <p className="mt-1">
                        <strong>Reason:</strong> {latestRejectedOnActive.rejection_reason}
                      </p>
                      <p className="mt-1 text-rose-700">
                        Please upload a corrected receipt for {formatPkr(activeInvoice.amount_due_pkr)} below.
                      </p>
                    </div>
                  )}

                  {activeInvoice.status === 'payment_submitted' ? (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <strong>Payment Receipt Pending Verification:</strong> Your receipt for{' '}
                        <strong>{activeInvoice.invoice_number}</strong> is awaiting admin review.
                      </div>
                    </div>
                  ) : !canUploadReceipt ? (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                      <Info className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <strong>Receipt submission paused:</strong> Team modifications were made after{' '}
                        {activeInvoice.invoice_number} was issued. Submit the updated roster for admin acknowledgement to receive a replacement invoice.
                      </div>
                    </div>
                  ) : (
                    <ReceiptUploadForm
                      invoice={activeInvoice}
                      paymentAccounts={data.payment_accounts}
                      receiptForm={receiptForm}
                      setReceiptForm={setReceiptForm}
                      receiptError={receiptError}
                      setReceiptError={setReceiptError}
                      busyKey={busyKey}
                      onSubmit={handleReceiptSubmit}
                    />
                  )}
                </div>
              )}

              {/* Invoice Modal / Viewer */}
              {viewingInvoice && viewingInvoice.id !== activeInvoice?.id && (
                <InvoiceSummaryCard
                  invoice={viewingInvoice}
                  teamReference={activeTeam.reference}
                  university={activeTeam.university}
                  ambassadorName={data.ambassador?.full_name}
                  paymentAccounts={data.payment_accounts}
                  onClose={() => setViewingInvoice(null)}
                />
              )}

              {/* Invoice & Payment History */}
              <div className="grid gap-5 md:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <Receipt className="h-3.5 w-3.5" />
                    Invoice History ({invoices.length})
                  </h3>
                  {invoices.length === 0 ? (
                    <p className="mt-4 text-xs text-slate-400">No invoices issued yet.</p>
                  ) : (
                    <ul className="mt-3 divide-y divide-slate-100 text-xs">
                      {invoices.map((inv) => (
                        <li key={inv.id} className="py-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono font-bold text-slate-900">{inv.invoice_number}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatPkr(inv.amount_due_pkr)} · {inv.status.replace('_', ' ')}
                            </p>
                            <p className="text-[10px] text-slate-400">{formatDateTime(inv.issued_at)}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setViewingInvoice(inv)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3 w-3" />
                            View
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <CreditCard className="h-3.5 w-3.5" />
                    Payment Submissions ({payments.length})
                  </h3>
                  {payments.length === 0 ? (
                    <p className="mt-4 text-xs text-slate-400">No payment receipts submitted yet.</p>
                  ) : (
                    <ul className="mt-3 divide-y divide-slate-100 text-xs">
                      {payments.map((pay) => (
                        <li key={pay.id} className="py-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-slate-900">
                              {formatPkr(pay.amount_pkr)}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${
                                paymentStatusBadge[pay.status] || paymentStatusBadge.pending_review
                              }`}
                            >
                              {pay.status.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-slate-500">
                            {pay.payment_method} · Ref: {pay.transaction_reference} · Paid {formatDateOnly(pay.paid_on)}
                          </p>
                          {pay.rejection_reason && (
                            <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                              <strong>Rejected:</strong> {pay.rejection_reason}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => setViewingReceipt(pay)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <FileText className="h-3 w-3" />
                            View Private Receipt
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            {/* Right Sidebar: Submit & Revisions */}
            <aside className="min-w-0 space-y-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Submit for Finance Review
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Submitting creates an immutable roster snapshot of your <strong>{approvedCount} approved</strong> member(s) for admin acknowledgement and invoice generation.
                </p>

                {submitBlockedReason ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
                    {submitBlockedReason}
                  </div>
                ) : null}

                <button
                  type="button"
                  disabled={Boolean(submitBlockedReason) || Boolean(busyKey)}
                  onClick={confirmSubmitForFinance}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {busyKey === 'submit-finance' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Submit Team for Finance
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Submitted Revisions ({revisions.length})
                </h3>
                {revisions.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No revisions submitted yet.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100 text-xs">
                    {revisions.map((rev) => (
                      <li key={rev.id} className="py-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">Revision #{rev.revision_number}</span>
                          <span className="font-mono text-[10px] uppercase text-slate-500">
                            {rev.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {rev.eligible_member_count} approved member(s)
                          {rev.computed_liability_pkr != null
                            ? ` · ${formatPkr(rev.computed_liability_pkr)}`
                            : ''}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          Submitted {formatDateTime(rev.submitted_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
          </div>
        </PagePanel>

        <ReceiptViewerModal payment={viewingReceipt} onClose={() => setViewingReceipt(null)} />
        <ConfirmationModal
          isOpen={confirmModal.isOpen}
          title={confirmModal.title}
          message={confirmModal.message}
          confirmText={confirmModal.confirmText}
          isDestructive={confirmModal.isDestructive}
          onConfirm={confirmModal.action}
          onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
        />
      </div>
    );
  }

  // ── Campus Delegation & Finance Overview ──
  const delegation = data.delegation || null;
  const delCounts = delegation?.counts || {};
  const delAccount = delegation?.finance_account || {};
  const delRoster = delegation?.roster || [];
  const delBreakdown = delegation?.fee_breakdown || [];
  const delRevisions = delegation?.revisions || [];
  const delInvoices = delegation?.invoices || [];
  const delPayments = delegation?.payments || [];
  const delStatusMeta = financeStatusMeta(delAccount.finance_status);

  const filteredRoster = filterDelegationRoster(delRoster, rosterFilter);
  const delHasPendingReceipt = delPayments.some((p) => p.status === 'pending_review');
  const delHasPendingRevision = delRevisions.some((r) => r.status === 'submitted');
  const activeDelInvoice =
    delInvoices.find((inv) => ['issued', 'payment_submitted'].includes(inv.status)) || null;
  const latestRejectedOnDelActive = activeDelInvoice
    ? delPayments.find((p) => p.invoice_id === activeDelInvoice.id && p.status === 'rejected')
    : null;
  const canUploadDelReceipt =
    Boolean(activeDelInvoice) &&
    activeDelInvoice.status === 'issued' &&
    !delAccount.has_unacknowledged_changes &&
    !delHasPendingRevision;

  let delSubmitBlockedReason = '';
  if (delHasPendingReceipt) {
    delSubmitBlockedReason = 'Cannot submit a new delegation revision while a payment receipt is pending admin review.';
  } else if (delegation?.has_unresolved_fees) {
    delSubmitBlockedReason = 'One or more tracks in your approved delegation have unresolved fees. Contact administration.';
  } else if ((delCounts.approved_billable_total || 0) <= 0) {
    delSubmitBlockedReason = 'No admin-approved billable students are in your campus delegation yet.';
  }

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <CreditCard className="h-4 w-4 text-slate-700" />
                Campus Delegation &amp; Finance
              </h2>
              {delegation && (
                <span className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${delStatusMeta.cls}`}>
                  {delStatusMeta.label}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Complete billing &amp; roster view across all teams and solo registrations linked to{' '}
              <strong>{data.ambassador?.university || delegation?.university || 'your campus'}</strong>
              {data.ambassador?.referral_code ? (
                <>
                  {' '}
                  (<span className="font-mono font-semibold text-slate-700">{data.ambassador.referral_code}</span>)
                </>
              ) : null}
              .
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
                data.team_management_open
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-slate-100 text-slate-600'
              }`}
            >
              {data.team_management_open ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" /> Team Editing Open
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" /> Team Editing Closed
                </>
              )}
            </span>

            <button
              type="button"
              onClick={loadFinanceTeams}
              className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Refresh delegation finance"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {!data.team_management_open && !loading && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <span>
              Adding, editing, or removing team members is currently closed by the administrator. You can still inspect your complete campus delegation, submit approved rosters for billing, view invoices, and upload payment receipts.
            </span>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
            {notice}
          </div>
        )}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-400">
          <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin" />
          Loading campus delegation &amp; finance status…
        </div>
      ) : (
        <>
          {/* A. Delegation Overview Metrics */}
          {delegation && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Building2 className="h-3.5 w-3.5" />
                    Campus / Institution
                  </div>
                  <div className="mt-1 text-sm font-black text-slate-900 line-clamp-2">
                    {delegation.university || data.ambassador?.university || '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Endorsed students: <strong>{delCounts.total_endorsed || 0}</strong>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Approved &amp; Billable
                  </div>
                  <div className="mt-1 font-mono text-xl font-black text-emerald-700">
                    {delCounts.approved_billable_total || 0}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {delCounts.approved_team_members || 0} team + {delCounts.approved_solos || 0} solo
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Teams &amp; Solo Splits
                  </div>
                  <div className="mt-1 font-mono text-lg font-black text-slate-900">
                    {delCounts.team_count || 0} Teams · {delCounts.solo_registrations || 0} Solo
                  </div>
                  <div className="mt-0.5 text-[11px] text-amber-700">
                    Pending approval: <strong>{delCounts.pending_approval || 0}</strong>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Outstanding Balance
                  </div>
                  <div className="mt-1 font-mono text-xl font-black text-blue-700">
                    {formatPkr(delAccount.outstanding_balance_pkr)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Liability {formatPkr(delAccount.current_liability_pkr)} · Paid{' '}
                    <span className="font-semibold text-emerald-700">
                      {formatPkr(delAccount.total_approved_paid_pkr)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Alerts */}
              {delegation.has_unresolved_fees && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <strong>Unresolved Track Fee:</strong> Billing cannot be finalized until administration sets fees for:{' '}
                    <span className="font-mono">
                      {(delegation.unresolved_tracks || []).map((t) => t.event_title || t.event_slug).join(', ')}
                    </span>
                    .
                  </div>
                </div>
              )}

              {delAccount.finance_status === 'overpayment_review' && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <strong>Overpayment Flagged ({formatPkr(delAccount.overpaid_credit_pkr)} credit):</strong>{' '}
                    Total approved payments ({formatPkr(delAccount.total_approved_paid_pkr)}) exceed acknowledged campus liability ({formatPkr(delAccount.current_liability_pkr)}). Administration will review this credit manually.
                  </div>
                </div>
              )}

              {delAccount.has_unacknowledged_changes && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <strong>New or modified approved students detected:</strong> Live billable campus liability is now{' '}
                    <strong>{formatPkr(delegation.live_billable_liability_pkr)}</strong> (projected balance after prior approved payments:{' '}
                    <strong>{formatPkr(delAccount.projected_outstanding_pkr)}</strong>). Submit the complete delegation below so administration can acknowledge and issue an updated invoice.
                  </div>
                </div>
              )}

              {/* C. Delegation Financial Summary, Submission, Active Invoice & Payment Upload */}
              <div className="grid gap-5 lg:grid-cols-3">
                <div className="min-w-0 space-y-5 lg:col-span-2">
                  {/* Track Fee Breakdown */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <h3 className="text-sm font-bold text-slate-900">
                        Delegation Budget Breakdown by Event / Track
                      </h3>
                      <span className="font-mono text-xs font-bold text-slate-900">
                        Live Billable Total: {delegation.has_unresolved_fees ? 'Unresolved' : formatPkr(delegation.live_billable_liability_pkr)}
                      </span>
                    </div>
                    {delBreakdown.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-400">
                        No approved billable students yet. Only admin-approved students (excluding pending, endorsed, rejected, waitlisted, and stalls) are billed.
                      </p>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            <tr>
                              <th className="py-2 pr-3">Event / Track</th>
                              <th className="py-2 px-2 text-right">Team</th>
                              <th className="py-2 px-2 text-right">Solo</th>
                              <th className="py-2 px-2 text-right">Total Approved</th>
                              <th className="py-2 px-2 text-right">Fee / Student</th>
                              <th className="py-2 pl-2 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {delBreakdown.map((row) => (
                              <tr key={row.event_slug}>
                                <td className="py-2 pr-3 font-semibold text-slate-900">
                                  {row.event_title || row.event_slug}
                                </td>
                                <td className="py-2 px-2 text-right font-mono text-slate-600">{row.team_members}</td>
                                <td className="py-2 px-2 text-right font-mono text-slate-600">{row.solo_members}</td>
                                <td className="py-2 px-2 text-right font-mono font-bold text-slate-900">
                                  {row.approved_count}
                                </td>
                                <td className="py-2 px-2 text-right font-mono text-slate-600">
                                  {row.unit_fee_pkr != null ? formatPkr(row.unit_fee_pkr) : 'Unresolved'}
                                </td>
                                <td className="py-2 pl-2 text-right font-mono font-bold text-slate-900">
                                  {row.subtotal_pkr != null ? formatPkr(row.subtotal_pkr) : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Active Invoice & Payment Upload */}
                  {activeDelInvoice && (
                    <div className="space-y-4">
                      <InvoiceSummaryCard
                        invoice={activeDelInvoice}
                        teamReference={
                          activeDelInvoice.scope === 'team'
                            ? `Legacy Team Invoice`
                            : `${delegation.university || 'Campus'} Delegation`
                        }
                        university={delegation.university || data.ambassador?.university}
                        ambassadorName={data.ambassador?.full_name}
                        paymentAccounts={data.payment_accounts}
                      />

                      {latestRejectedOnDelActive && (
                        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                          <p className="flex items-center gap-1.5 font-bold">
                            <XCircle className="h-4 w-4 shrink-0" />
                            Previous receipt was rejected ({latestRejectedOnDelActive.transaction_reference})
                          </p>
                          <p className="mt-1">
                            <strong>Reason:</strong> {latestRejectedOnDelActive.rejection_reason}
                          </p>
                        </div>
                      )}

                      {activeDelInvoice.status === 'payment_submitted' ? (
                        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <strong>Payment Receipt Pending Verification:</strong> Your receipt for{' '}
                            <strong>{activeDelInvoice.invoice_number}</strong> is awaiting admin review.
                          </div>
                        </div>
                      ) : !canUploadDelReceipt ? (
                        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                          <Info className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <strong>Receipt submission paused:</strong> Your campus delegation changed after{' '}
                            {activeDelInvoice.invoice_number} was issued. Submit the updated delegation for admin acknowledgement to issue a replacement consolidated invoice.
                          </div>
                        </div>
                      ) : (
                        <ReceiptUploadForm
                          invoice={activeDelInvoice}
                          paymentAccounts={data.payment_accounts}
                          receiptForm={receiptForm}
                          setReceiptForm={setReceiptForm}
                          receiptError={receiptError}
                          setReceiptError={setReceiptError}
                          busyKey={busyKey}
                          onSubmit={handleReceiptSubmit}
                        />
                      )}
                    </div>
                  )}

                  {viewingInvoice && viewingInvoice.id !== activeDelInvoice?.id && (
                    <InvoiceSummaryCard
                      invoice={viewingInvoice}
                      teamReference={
                        viewingInvoice.scope === 'delegation'
                          ? `${delegation.university || 'Campus'} Delegation`
                          : 'Historical Team Invoice'
                      }
                      university={delegation.university || data.ambassador?.university}
                      ambassadorName={data.ambassador?.full_name}
                      paymentAccounts={data.payment_accounts}
                      onClose={() => setViewingInvoice(null)}
                    />
                  )}

                  {/* Consolidated Invoice & Payment History */}
                  <div className="grid gap-5 md:grid-cols-2">
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <Receipt className="h-3.5 w-3.5" />
                        Delegation &amp; Team Invoices ({delInvoices.length})
                      </h3>
                      {delInvoices.length === 0 ? (
                        <p className="mt-4 text-xs text-slate-400">No invoices issued yet.</p>
                      ) : (
                        <ul className="mt-3 divide-y divide-slate-100 text-xs">
                          {delInvoices.map((inv) => (
                            <li key={inv.id} className="flex items-center justify-between gap-2 py-3">
                              <div className="min-w-0">
                                <p className="font-mono font-bold text-slate-900">
                                  {inv.invoice_number}{' '}
                                  <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] uppercase text-slate-600">
                                    {inv.scope || 'team'}
                                  </span>
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {formatPkr(inv.amount_due_pkr)} · {inv.status.replace('_', ' ')}
                                </p>
                                <p className="text-[10px] text-slate-400">{formatDateTime(inv.issued_at)}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setViewingInvoice(inv)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" />
                                View
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <CreditCard className="h-3.5 w-3.5" />
                        Campus Payment Submissions ({delPayments.length})
                      </h3>
                      {delPayments.length === 0 ? (
                        <p className="mt-4 text-xs text-slate-400">No payment receipts submitted yet.</p>
                      ) : (
                        <ul className="mt-3 divide-y divide-slate-100 text-xs">
                          {delPayments.map((pay) => (
                            <li key={pay.id} className="space-y-1.5 py-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-bold text-slate-900">
                                  {formatPkr(pay.amount_pkr)}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${
                                    paymentStatusBadge[pay.status] || paymentStatusBadge.pending_review
                                  }`}
                                >
                                  {pay.status.replace('_', ' ')}
                                </span>
                              </div>
                              <p className="font-mono text-[11px] text-slate-500">
                                {pay.payment_method} · Ref: {pay.transaction_reference} · Paid {formatDateOnly(pay.paid_on)}
                              </p>
                              {pay.rejection_reason && (
                                <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                                  <strong>Rejected:</strong> {pay.rejection_reason}
                                </p>
                              )}
                              <button
                                type="button"
                                onClick={() => setViewingReceipt(pay)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <FileText className="h-3 w-3" />
                                View Private Receipt
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Sidebar: Submit Complete Delegation */}
                <aside className="min-w-0 space-y-5">
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Submit Campus Delegation
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600">
                      Create an immutable snapshot of all{' '}
                      <strong>{delCounts.approved_billable_total || 0} approved billable student(s)</strong> (
                      {delCounts.approved_team_members || 0} team + {delCounts.approved_solos || 0} solo) for consolidated invoice generation.
                    </p>
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-[11px] space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Live Billable Total</span>
                        <span className="font-mono font-bold text-slate-900">
                          {delegation.has_unresolved_fees ? 'Unresolved' : formatPkr(delegation.live_billable_liability_pkr)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Prior Approved Payments</span>
                        <span className="font-mono font-semibold text-emerald-700">
                          − {formatPkr(delAccount.total_approved_paid_pkr)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-1">
                        <span className="font-bold text-slate-700">Projected Invoice Due</span>
                        <span className="font-mono font-bold text-blue-700">
                          {delegation.has_unresolved_fees ? '—' : formatPkr(delAccount.projected_outstanding_pkr)}
                        </span>
                      </div>
                    </div>

                    {delCounts.pending_approval > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
                        {delCounts.pending_approval} pending/endorsed student(s) are not yet admin-approved and will not be billed in this snapshot.
                      </div>
                    )}

                    {delSubmitBlockedReason ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
                        {delSubmitBlockedReason}
                      </div>
                    ) : null}

                    <button
                      type="button"
                      disabled={Boolean(delSubmitBlockedReason) || Boolean(busyKey)}
                      onClick={confirmSubmitDelegationForFinance}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busyKey === 'submit-delegation' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      Submit Delegation for Finance
                    </button>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Delegation Revisions ({delRevisions.length})
                    </h3>
                    {delRevisions.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-400">No delegation revisions submitted yet.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-slate-100 text-xs">
                        {delRevisions.map((rev) => (
                          <li key={rev.id} className="space-y-1 py-2.5">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-900">Revision #{rev.revision_number}</span>
                              <span className="font-mono text-[10px] uppercase text-slate-500">
                                {rev.status.replace('_', ' ')}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {rev.eligible_member_count} students ({rev.eligible_team_member_count} team + {rev.eligible_solo_count} solo)
                              {rev.computed_liability_pkr != null ? ` · ${formatPkr(rev.computed_liability_pkr)}` : ''}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              Submitted {formatDateTime(rev.submitted_at)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </aside>
              </div>

              {/* B. Complete Consolidated Delegation Roster */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Users className="h-4 w-4 text-slate-600" />
                      Complete Delegation Roster ({delRoster.length})
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Every team member and solo student linked to your referral code ({delCounts.rejected_or_waitlisted || 0} rejected/waitlisted excluded from billing).
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Filter className="mr-1 h-3.5 w-3.5 text-slate-400" />
                    {ROSTER_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setRosterFilter(f.id)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          rosterFilter === f.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredRoster.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    No students match this filter.
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left text-xs">
                      <thead className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <tr>
                          <th className="py-2 pr-3">Student</th>
                          <th className="py-2 px-2">Reg ID</th>
                          <th className="py-2 px-2">Type</th>
                          <th className="py-2 px-2">Team Ref</th>
                          <th className="py-2 px-2">Event / Track</th>
                          <th className="py-2 px-2">Approval</th>
                          <th className="py-2 px-2">Endorsement</th>
                          <th className="py-2 px-2 text-right">Fee</th>
                          <th className="py-2 pl-2 text-right">Billable</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRoster.map((student) => (
                          <tr key={student.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 pr-3">
                              <div className="font-semibold text-slate-900">{student.full_name}</div>
                              <div className="font-mono text-[10px] text-slate-500">{student.user_email}</div>
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[11px] text-slate-600">
                              {student.reference || '—'}
                            </td>
                            <td className="py-2.5 px-2">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  student.registration_type === 'team'
                                    ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                                    : 'border-teal-200 bg-teal-50 text-teal-700'
                                }`}
                              >
                                {student.registration_type === 'team' ? 'Team' : 'Solo'}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[11px] text-slate-700">
                              {student.team_reference ? (
                                <button
                                  type="button"
                                  onClick={() => handleSelectTeam(student.team_id)}
                                  className="font-bold text-blue-700 hover:underline"
                                >
                                  {student.team_reference}
                                </button>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-slate-700">{student.event_title}</td>
                            <td className="py-2.5 px-2">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                  memberStatusBadge[student.status] || memberStatusBadge.pending
                                }`}
                              >
                                {student.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-[11px] text-slate-600">
                              {student.endorsement_status}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                              {student.track_kind === 'stall'
                                ? 'N/A (Stall)'
                                : student.unit_fee_pkr != null
                                  ? formatPkr(student.unit_fee_pkr)
                                  : 'Unresolved'}
                            </td>
                            <td className="py-2.5 pl-2 text-right">
                              {student.is_billable ? (
                                <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700">
                                  Billable
                                </span>
                              ) : (
                                <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
                                  Excluded
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Individual Team Management Section (Preserved) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm font-bold text-slate-900">
                Competition Teams ({data.teams.length})
              </h3>
              <span className="text-[11px] text-slate-500">
                Open a team to add, edit, endorse, or remove non-leader members
              </span>
            </div>

            {data.teams.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
                No competition teams are linked to your ambassador referral code yet.
                {delCounts.solo_registrations > 0
                  ? ' Your solo registrations are included in the campus delegation roster above.'
                  : ''}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {data.teams.map((team) => {
                  const acc = team.finance_account || {};
                  const meta = financeStatusMeta(acc.finance_status);
                  const openInvoice = (team.invoices || []).find((i) =>
                    ['issued', 'payment_submitted'].includes(i.status)
                  );
                  const pendingApproval = (team.counts?.pending || 0) + (team.counts?.endorsed || 0);

                  return (
                    <div
                      key={team.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-slate-300"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-slate-900">{team.reference}</h3>
                            <p className="text-xs font-medium text-slate-600">{team.event_name}</p>
                          </div>
                          <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${meta.cls}`}>
                            {meta.label}
                          </span>
                        </div>

                        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Approved</div>
                            <div className="font-mono font-bold text-slate-900">
                              {team.counts?.approved || 0} / {team.track?.max_team_size || 1}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Paid</div>
                            <div className="font-mono font-bold text-emerald-700">
                              {formatPkr(acc.total_approved_paid_pkr)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Balance</div>
                            <div className="font-mono font-bold text-blue-700">
                              {formatPkr(acc.outstanding_balance_pkr)}
                            </div>
                          </div>
                        </div>

                        {pendingApproval > 0 && (
                          <p className="mt-3 text-[11px] font-medium text-amber-700">
                            {pendingApproval} member(s) awaiting endorsement/admin approval (not yet billable).
                          </p>
                        )}

                        {openInvoice && (
                          <p className="mt-2 text-[11px] text-slate-600">
                            Legacy team invoice: <strong className="font-mono">{openInvoice.invoice_number}</strong> (
                            {formatPkr(openInvoice.amount_due_pkr)} — {openInvoice.status.replace('_', ' ')})
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                        <span className="font-mono text-[11px] text-slate-400">
                          Lead: {team.leader_email}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectTeam(team.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                        >
                          Manage Team
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      <ReceiptViewerModal payment={viewingReceipt} onClose={() => setViewingReceipt(null)} />
      <ConfirmationModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        isDestructive={confirmModal.isDestructive}
        onConfirm={confirmModal.action}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}
