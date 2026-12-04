import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle,
  Clock,
  CreditCard,
  Eye,
  FileText,
  Loader2,
  Lock,
  Mail,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import InvoiceSummaryCard from '../../components/finance/InvoiceSummaryCard.jsx';
import ReceiptViewerModal from '../../components/finance/ReceiptViewerModal.jsx';
import PagePanel from '../../components/PagePanel.jsx';
import {
  financeApi,
  financeStatusMeta,
  formatCnic,
  formatDateOnly,
  formatDateTime,
  formatPhone,
  formatPkr,
} from '../../lib/financeApi.js';
import { describeAdminError } from '../../lib/supabase';
import ConfirmationModal from './ConfirmationModal.jsx';

const paymentStatusBadge = {
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  pending_review: 'bg-amber-50 text-amber-800 border-amber-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
};

const memberStatusBadge = {
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  endorsed: 'bg-sky-50 text-sky-700 border-sky-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  waitlisted: 'bg-slate-100 text-slate-600 border-slate-200',
};

/**
 * The delegation overview and the legacy-team overview each sum only their own
 * accounts, so the KPI strip must add them. `pending_payment_reviews` is the
 * exception: both RPCs count the same global payments table, so taking the max
 * avoids double-counting it.
 */
function mergeFinanceSummaries(...summaries) {
  const sum = (key) =>
    summaries.reduce((total, summary) => total + (Number(summary?.[key]) || 0), 0);

  return {
    total_liability_pkr: sum('total_liability_pkr'),
    total_collected_pkr: sum('total_collected_pkr'),
    total_outstanding_pkr: sum('total_outstanding_pkr'),
    pending_acknowledgements: sum('pending_acknowledgements'),
    overpayment_cases: sum('overpayment_cases'),
    pending_payment_reviews: Math.max(
      0,
      ...summaries.map((summary) => Number(summary?.pending_payment_reviews) || 0)
    ),
  };
}

export default function AdminFinance() {
  const [overview, setOverview] = useState({
    team_management_open: false,
    payment_accounts: [],
    unresolved_tracks: [],
    summary: {},
    delegations: [],
    teams: [],
    email_deliveries: [],
  });
  const [accountDrafts, setAccountDrafts] = useState([]);
  const submissionLockRef = useRef(false);
  const [newAccount, setNewAccount] = useState({
    payment_type: '',
    account_number: '',
    account_name: '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [subTab, setSubTab] = useState('queue');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [busyKey, setBusyKey] = useState('');

  // Detail & Revision Review state (Team & Delegation)
  const [selectedAmbassadorId, setSelectedAmbassadorId] = useState('');
  const [delegationRevDetail, setDelegationRevDetail] = useState(null);
  const [delegationRevLoading, setDelegationRevLoading] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [revisionDetail, setRevisionDetail] = useState(null);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [ackNotes, setAckNotes] = useState('');

  // Receipt & Invoice modals
  const [viewingReceipt, setViewingReceipt] = useState(null);
  const [viewingInvoice, setViewingInvoice] = useState(null);

  // Payment rejection dialog
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    isDestructive: false,
    action: null,
  });

  const loadOverview = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const [delResult, teamResult] = await Promise.allSettled([
        financeApi.getAdminDelegationOverview(),
        financeApi.getAdminOverview(),
      ]);

      const delRes = delResult.status === 'fulfilled' ? delResult.value : null;
      const teamRes = teamResult.status === 'fulfilled' ? teamResult.value : null;
      const warnings = [];

      if (delResult.status === 'rejected') {
        console.error('Delegation finance overview failed:', delResult.reason);
        warnings.push('Delegation finance data failed to load, so the totals below are incomplete.');
      }
      if (teamResult.status === 'rejected') {
        console.error('Legacy team finance overview failed:', teamResult.reason);
        warnings.push('Legacy team finance data failed to load, so the totals below are incomplete.');
      }

      if (!delRes && !teamRes) {
        throw (
          (teamResult.status === 'rejected' ? teamResult.reason : null) ||
          (delResult.status === 'rejected' ? delResult.reason : null) ||
          new Error('Could not load finance overview.')
        );
      }

      const paymentAccounts = delRes?.payment_accounts || teamRes?.payment_accounts || [];
      setOverview({
        team_management_open: Boolean(delRes?.team_management_open ?? teamRes?.team_management_open),
        payment_accounts: paymentAccounts,
        unresolved_tracks: delRes?.unresolved_tracks || teamRes?.unresolved_tracks || [],
        summary: mergeFinanceSummaries(delRes?.summary, teamRes?.summary),
        delegations: delRes?.delegations || [],
        teams: teamRes?.teams || [],
        email_deliveries: delRes?.email_deliveries || teamRes?.email_deliveries || [],
        warnings,
      });
      setAccountDrafts(paymentAccounts);
    } catch (err) {
      setError(describeAdminError(err, 'Could not load finance overview.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const activeDelegation = useMemo(
    () =>
      overview.delegations.find((d) => d.ambassador?.id === selectedAmbassadorId) || null,
    [overview.delegations, selectedAmbassadorId]
  );

  const activeTeam = useMemo(
    () => overview.teams.find((t) => t.id === selectedTeamId) || null,
    [overview.teams, selectedTeamId]
  );

  const openDelegationReview = async (ambassadorId, revisionId) => {
    setSelectedTeamId('');
    setRevisionDetail(null);
    setSelectedAmbassadorId(ambassadorId);
    setViewingInvoice(null);
    setAckNotes('');
    setNotice('');
    setError('');

    if (!revisionId) {
      setDelegationRevDetail(null);
      return;
    }

    try {
      setDelegationRevLoading(true);
      const detail = await financeApi.getAdminDelegationRevisionDetail(revisionId);
      setDelegationRevDetail(detail);
    } catch (err) {
      setError(err?.message || 'Could not load delegation revision details.');
      setDelegationRevDetail(null);
    } finally {
      setDelegationRevLoading(false);
    }
  };

  const openRevisionReview = async (teamId, revisionId) => {
    setSelectedAmbassadorId('');
    setDelegationRevDetail(null);
    setSelectedTeamId(teamId);
    setViewingInvoice(null);
    setAckNotes('');
    setNotice('');
    setError('');

    if (!revisionId) {
      setRevisionDetail(null);
      return;
    }

    try {
      setRevisionLoading(true);
      const detail = await financeApi.getAdminRevisionDetail(revisionId);
      setRevisionDetail(detail);
    } catch (err) {
      setError(err?.message || 'Could not load revision details.');
      setRevisionDetail(null);
    } finally {
      setRevisionLoading(false);
    }
  };

  const handleAddAccountDraft = (e) => {
    e.preventDefault();
    const pt = newAccount.payment_type.trim();
    const num = newAccount.account_number.trim();
    const name = newAccount.account_name.trim();
    if (pt.length < 2 || num.length < 3 || name.length < 2) {
      setError('Enter Payment Type, Account Number, and Account Name before adding.');
      return;
    }
    setError('');
    const nextDrafts = [
      ...accountDrafts,
      {
        id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `acc-${Date.now()}`,
        payment_type: pt,
        account_number: num,
        account_name: name,
      },
    ];
    setAccountDrafts(nextDrafts);
    setNewAccount({ payment_type: '', account_number: '', account_name: '' });
  };

  const handleUpdateAccountDraft = (index, field, value) => {
    setAccountDrafts((prev) =>
      prev.map((acc, idx) => (idx === index ? { ...acc, [field]: value } : acc))
    );
  };

  const handleRemoveAccountDraft = (index) => {
    setAccountDrafts((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSavePaymentAccounts = async () => {
    if (busyKey) return;
    setBusyKey('save-accounts');
    setError('');
    setNotice('');
    try {
      const res = await financeApi.setPaymentAccounts(accountDrafts);
      const saved = res?.payment_accounts || [];
      setOverview((prev) => ({ ...prev, payment_accounts: saved }));
      setAccountDrafts(saved);
      setNotice(
        saved.length === 0
          ? 'Cleared all payment accounts.'
          : `Saved ${saved.length} payment account(s). Ambassadors will now see them when paying invoices.`
      );
    } catch (err) {
      setError(err?.message || 'Could not save payment account details.');
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleTeamManagement = () => {
    const nextOpen = !overview.team_management_open;
    setConfirmModal({
      isOpen: true,
      title: nextOpen ? 'Open Ambassador Team Management?' : 'Close Ambassador Team Management?',
      message: nextOpen
        ? 'Approved ambassadors will be allowed to add, edit, and remove non-leader members on their existing teams.'
        : 'Ambassadors will no longer be able to add, edit, or remove team members. Existing finance records and receipt uploads remain accessible.',
      confirmText: nextOpen ? 'Open Team Management' : 'Close Team Management',
      isDestructive: !nextOpen,
      action: async () => {
        setConfirmModal((p) => ({ ...p, isOpen: false }));
        setBusyKey('toggle-mgmt');
        setError('');
        setNotice('');
        try {
          const res = await financeApi.setTeamManagementOpen(nextOpen);
          setOverview((prev) => ({ ...prev, team_management_open: Boolean(res.team_management_open) }));
          setNotice(
            res.team_management_open
              ? 'Ambassador team management is now OPEN.'
              : 'Ambassador team management is now CLOSED.'
          );
        } catch (err) {
          setError(err?.message || 'Could not update team management setting.');
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const handleAcknowledgeDelegationRevision = (rev) => {
    if (!rev || busyKey) return;
    const isOverpay =
      delegationRevDetail?.projected_delta_pkr != null &&
      delegationRevDetail.projected_delta_pkr < 0;

    setConfirmModal({
      isOpen: true,
      title: isOverpay
        ? `Acknowledge & Flag Overpayment (Delegation Revision #${rev.revision_number})`
        : `Acknowledge Delegation Revision #${rev.revision_number} & Issue Invoice`,
      message: isOverpay
        ? `Projected campus liability (${formatPkr(delegationRevDetail.projected_liability_pkr)}) is lower than previously approved payments (${formatPkr(delegationRevDetail.approved_paid_pkr)}). No negative invoice will be issued; the delegation account will be flagged for overpayment review.`
        : `Acknowledge ${rev.eligible_member_count} approved student(s) (${rev.eligible_team_member_count} team + ${rev.eligible_solo_count} solo) and issue a consolidated delegation invoice?`,
      confirmText: isOverpay ? 'Flag Overpayment' : 'Acknowledge & Issue',
      isDestructive: isOverpay,
      action: async () => {
        setConfirmModal((p) => ({ ...p, isOpen: false }));
        setBusyKey(`ack-del-${rev.id}`);
        setError('');
        setNotice('');
        try {
          const res = await financeApi.acknowledgeDelegationRevision(rev.id, ackNotes.trim());
          const emailMsg =
            res?.emailNotification?.sent === false && !res?.emailNotification?.skipped
              ? ` (Warning: invoice email failed — ${res.emailNotification.error})`
              : '';

          if (res.revision_status === 'overpayment_review') {
            setNotice(
              `Delegation Revision #${res.revision_number} flagged for overpayment review (${formatPkr(res.overpaid_credit_pkr)} credit).`
            );
          } else if (res.invoice) {
            setNotice(
              `Delegation Revision #${res.revision_number} acknowledged. Issued ${res.invoice.invoice_number} for ${formatPkr(res.invoice.amount_due_pkr)}.${emailMsg}`
            );
          } else {
            setNotice(`Delegation Revision #${res.revision_number} acknowledged. Account is settled (PKR 0 balance).`);
          }

          await loadOverview();
          const refreshed = await financeApi.getAdminDelegationRevisionDetail(rev.id).catch(() => null);
          setDelegationRevDetail(refreshed);
        } catch (err) {
          setError(err?.message || 'Could not acknowledge delegation revision.');
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const handleAcknowledgeRevision = (rev) => {
    if (!rev || busyKey) return;
    const isOverpay = revisionDetail?.projected_delta_pkr != null && revisionDetail.projected_delta_pkr < 0;

    setConfirmModal({
      isOpen: true,
      title: isOverpay
        ? `Acknowledge & Flag Overpayment (Revision #${rev.revision_number})`
        : `Acknowledge Revision #${rev.revision_number} & Issue Invoice`,
      message: isOverpay
        ? `Projected liability (${formatPkr(revisionDetail.projected_liability_pkr)}) is lower than previously approved payments (${formatPkr(revisionDetail.approved_paid_pkr)}). No negative invoice will be issued; the account will be flagged for overpayment review.`
        : `Acknowledge ${rev.eligible_member_count} approved member(s) and calculate the team's cumulative invoice?`,
      confirmText: isOverpay ? 'Flag Overpayment' : 'Acknowledge & Issue',
      isDestructive: isOverpay,
      action: async () => {
        setConfirmModal((p) => ({ ...p, isOpen: false }));
        setBusyKey(`ack-${rev.id}`);
        setError('');
        setNotice('');
        try {
          const res = await financeApi.acknowledgeRevision(rev.id, ackNotes.trim());
          const emailMsg =
            res?.emailNotification?.sent === false && !res?.emailNotification?.skipped
              ? ` (Warning: invoice email failed — ${res.emailNotification.error})`
              : '';

          if (res.revision_status === 'overpayment_review') {
            setNotice(
              `Revision #${res.revision_number} flagged for overpayment review (${formatPkr(res.overpaid_credit_pkr)} credit).`
            );
          } else if (res.invoice) {
            setNotice(
              `Revision #${res.revision_number} acknowledged. Issued ${res.invoice.invoice_number} for ${formatPkr(res.invoice.amount_due_pkr)}.${emailMsg}`
            );
          } else {
            setNotice(`Revision #${res.revision_number} acknowledged. Account is settled (PKR 0 balance).`);
          }

          await loadOverview();
          const refreshed = await financeApi.getAdminRevisionDetail(rev.id).catch(() => null);
          setRevisionDetail(refreshed);
        } catch (err) {
          setError(err?.message || 'Could not acknowledge team revision.');
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const handleApprovePayment = (payment) => {
    if (!payment || busyKey) return;
    setConfirmModal({
      isOpen: true,
      title: 'Approve Payment Receipt',
      message: `Approve payment of ${formatPkr(payment.amount_pkr)} (Ref: ${payment.transaction_reference})? This marks the invoice paid and updates the cumulative balance.`,
      confirmText: 'Approve Payment',
      isDestructive: false,
      action: async () => {
        // A synchronous lock, because React state (`busyKey`) is stale during a
        // fast double-click in the same tick.
        if (submissionLockRef.current) return;
        submissionLockRef.current = true;
        setConfirmModal((p) => ({ ...p, isOpen: false }));
        setBusyKey(`approve-${payment.id}`);
        setError('');
        setNotice('');
        try {
          const res = await financeApi.reviewPayment(payment.id, 'approved');
          const emailWarn =
            res?.emailNotification?.sent === false
              ? ` (Email warning: ${res.emailNotification.error})`
              : '';
          setNotice(
            `Approved ${formatPkr(res.amount_pkr)} for ${res.invoice_number}. Remaining balance: ${formatPkr(res.outstanding_balance_pkr)}.${emailWarn}`
          );
          await loadOverview();
        } catch (err) {
          setError(err?.message || 'Could not approve payment.');
        } finally {
          submissionLockRef.current = false;
          setBusyKey('');
        }
      },
    });
  };

  const handleRejectPaymentSubmit = async (e) => {
    e.preventDefault();
    if (!rejectTarget || busyKey || submissionLockRef.current) return;
    const reason = rejectionReason.trim();
    if (!reason) return;

    submissionLockRef.current = true;
    setBusyKey(`reject-${rejectTarget.id}`);
    setError('');
    setNotice('');
    try {
      const res = await financeApi.reviewPayment(rejectTarget.id, 'rejected', reason);
      const emailWarn =
        res?.emailNotification?.sent === false
          ? ` (Email warning: ${res.emailNotification.error})`
          : '';
      setNotice(
        `Rejected receipt for ${res.invoice_number}. The ambassador can now resubmit a corrected receipt.${emailWarn}`
      );
      setRejectTarget(null);
      setRejectionReason('');
      await loadOverview();
    } catch (err) {
      setError(err?.message || 'Could not reject payment.');
    } finally {
      submissionLockRef.current = false;
      setBusyKey('');
    }
  };

  const handleRetryEmail = async (delivery) => {
    if (!delivery?.related_type || !delivery?.related_id || busyKey) return;
    setBusyKey(`retry-${delivery.id}`);
    setError('');
    setNotice('');
    try {
      const res = await financeApi.retryNotification(delivery.related_type, delivery.related_id, false);
      if (res?.sent) {
        setNotice(`Notification email sent to ${delivery.recipient}.`);
      } else {
        // A failed retry must not look like a success banner.
        setError(`Retry failed: ${res?.error || 'Unknown error'}`);
      }
      await loadOverview();
    } catch (err) {
      setError(err?.message || 'Could not retry email.');
    } finally {
      setBusyKey('');
    }
  };

  const allPayments = useMemo(() => {
    const seen = new Map();
    overview.delegations.forEach((entry) => {
      const del = entry.delegation || {};
      const invMap = new Map((del.invoices || []).map((i) => [i.id, i]));
      (del.payments || []).forEach((pay) => {
        seen.set(pay.id, {
          ...pay,
          ambassador: entry.ambassador,
          delegation: del,
          invoice: invMap.get(pay.invoice_id) || null,
        });
      });
    });
    overview.teams.forEach((team) => {
      const invMap = new Map((team.invoices || []).map((i) => [i.id, i]));
      (team.payments || []).forEach((pay) => {
        const prev = seen.get(pay.id);
        seen.set(pay.id, {
          ...(prev || {}),
          ...pay,
          team,
          invoice: pay.invoice_id ? invMap.get(pay.invoice_id) || prev?.invoice || null : prev?.invoice || null,
        });
      });
    });
    return Array.from(seen.values()).sort(
      (a, b) => new Date(b.submitted_at) - new Date(a.submitted_at)
    );
  }, [overview.delegations, overview.teams]);

  const pendingDelegationRevisions = useMemo(() => {
    const list = [];
    overview.delegations.forEach((entry) => {
      const del = entry.delegation || {};
      (del.revisions || []).forEach((rev) => {
        if (rev.status === 'submitted') list.push({ ambassador: entry.ambassador, delegation: del, rev });
      });
    });
    return list.sort((a, b) => new Date(a.rev.submitted_at) - new Date(b.rev.submitted_at));
  }, [overview.delegations]);

  const pendingRevisions = useMemo(() => {
    const list = [];
    overview.teams.forEach((team) => {
      (team.revisions || []).forEach((rev) => {
        if (rev.status === 'submitted') list.push({ team, rev });
      });
    });
    return list.sort((a, b) => new Date(a.rev.submitted_at) - new Date(b.rev.submitted_at));
  }, [overview.teams]);

  const pendingPayments = useMemo(
    () => allPayments.filter((p) => p.status === 'pending_review'),
    [allPayments]
  );

  const overpaymentDelegations = useMemo(
    () =>
      overview.delegations.filter(
        (d) => d.delegation?.finance_account?.finance_status === 'overpayment_review'
      ),
    [overview.delegations]
  );

  const overpaymentTeams = useMemo(
    () => overview.teams.filter((t) => t.finance_account?.finance_status === 'overpayment_review'),
    [overview.teams]
  );

  const filteredDelegations = useMemo(() => {
    const term = search.trim().toLowerCase();
    return overview.delegations.filter((entry) => {
      const fStatus = entry.delegation?.finance_account?.finance_status || 'draft';
      if (statusFilter !== 'all' && fStatus !== statusFilter) return false;
      if (!term) return true;
      return [
        entry.ambassador?.university,
        entry.ambassador?.full_name,
        entry.ambassador?.email,
        entry.ambassador?.referral_code,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [overview.delegations, search, statusFilter]);

  const filteredTeams = useMemo(() => {
    const term = search.trim().toLowerCase();
    return overview.teams.filter((t) => {
      const fStatus = t.finance_account?.finance_status || 'draft';
      if (statusFilter !== 'all' && fStatus !== statusFilter) return false;
      if (!term) return true;
      return [
        t.reference,
        t.event_name,
        t.university,
        t.leader_email,
        t.ambassador?.full_name,
        t.ambassador?.email,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [overview.teams, search, statusFilter]);

  const summary = overview.summary || {};

  // ── Delegation & Revision Review Detail View ──
  if (activeDelegation) {
    const amb = activeDelegation.ambassador || {};
    const del = activeDelegation.delegation || {};
    const account = del.finance_account || {};
    const counts = del.counts || {};
    const breakdown = del.fee_breakdown || [];
    const revisions = del.revisions || [];
    const invoices = del.invoices || [];
    const payments = del.payments || [];
    const currentRev =
      delegationRevDetail?.revision ||
      revisions.find((r) => r.status === 'submitted') ||
      revisions[0] ||
      null;

    const snapshotMembers = Array.isArray(currentRev?.roster_snapshot)
      ? currentRev.roster_snapshot
      : [];
    const snapshotBreakdown = Array.isArray(currentRev?.fee_breakdown_snapshot)
      ? currentRev.fee_breakdown_snapshot
      : breakdown;
    const liveRoster = delegationRevDetail?.live_delegation?.roster || del.roster || [];
    const liveIds = new Set(liveRoster.filter((m) => m.is_billable).map((m) => m.id));
    const removedSinceSnapshot = snapshotMembers.filter((m) => !liveIds.has(m.id));
    const nonApprovedLive = liveRoster.filter((m) => !m.is_billable);
    const isRevisionPendingAck = currentRev?.status === 'submitted';
    const feeUnresolved = Boolean(del.has_unresolved_fees);

    const projectedLiability =
      delegationRevDetail?.projected_liability_pkr ?? del.live_billable_liability_pkr ?? 0;
    const approvedPaid =
      delegationRevDetail?.approved_paid_pkr ?? account.total_approved_paid_pkr ?? 0;
    const projectedDelta =
      delegationRevDetail?.projected_delta_pkr ?? Number(projectedLiability) - Number(approvedPaid);

    return (
      <div className="space-y-5">
        <PagePanel
          onBack={() => {
            setSelectedAmbassadorId('');
            setDelegationRevDetail(null);
          }}
          backLabel="Back to Finance"
          breadcrumb={[
            {
              label: 'Campus Delegations',
              onClick: () => {
                setSelectedAmbassadorId('');
                setDelegationRevDetail(null);
              },
            },
            { label: `${amb.university || 'Delegation'} (${amb.referral_code || ''})` },
          ]}
          meta={`${counts.team_count || 0} Teams (${counts.approved_team_members || 0} approved) · ${counts.solo_registrations || 0} Solo (${counts.approved_solos || 0} approved) · Code ${amb.referral_code || '—'}`}
          title={`${amb.university || 'Campus'} Delegation — Finance Review`}
          subtitle={`Ambassador: ${amb.full_name || '—'} (${amb.email || '—'})`}
          actions={
            <span
              className={`inline-flex rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase ${financeStatusMeta(account.finance_status).cls
                }`}
            >
              {financeStatusMeta(account.finance_status).label}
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

          {delegationRevLoading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
              Loading delegation revision snapshot…
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                {currentRev ? (
                  <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          Delegation Revision #{currentRev.revision_number} — Frozen Snapshot
                        </h2>
                        <p className="text-[11px] text-slate-500">
                          {currentRev.eligible_member_count} approved student(s) (
                          {currentRev.eligible_team_member_count} team + {currentRev.eligible_solo_count} solo) · Submitted{' '}
                          {formatDateTime(currentRev.submitted_at)} · Status:{' '}
                          <strong className="uppercase">{currentRev.status.replace('_', ' ')}</strong>
                        </p>
                      </div>
                      {revisions.length > 1 && (
                        <select
                          value={currentRev.id}
                          onChange={(e) => openDelegationReview(amb.id, e.target.value)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          {revisions.map((r) => (
                            <option key={r.id} value={r.id}>
                              Revision #{r.revision_number} ({r.status.replace('_', ' ')})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {snapshotBreakdown.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Track Fee Breakdown
                        </h3>
                        <table className="w-full text-left text-xs">
                          <tbody className="divide-y divide-slate-200/70">
                            {snapshotBreakdown.map((row) => (
                              <tr key={row.event_slug}>
                                <td className="py-1.5 font-semibold text-slate-800">
                                  {row.event_title || row.event_slug}
                                </td>
                                <td className="py-1.5 text-slate-500">
                                  {row.team_members} team + {row.solo_members} solo
                                </td>
                                <td className="py-1.5 text-right font-mono text-slate-700">
                                  {row.approved_count} × {row.unit_fee_pkr != null ? formatPkr(row.unit_fee_pkr) : 'Unresolved'}
                                </td>
                                <td className="py-1.5 text-right font-mono font-bold text-slate-900">
                                  {row.subtotal_pkr != null ? formatPkr(row.subtotal_pkr) : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div>
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        Billable Approved Students in Snapshot ({snapshotMembers.length})
                      </h3>
                      <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50 px-3">
                        {snapshotMembers.map((m) => (
                          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                            <div>
                              <span className="font-bold text-slate-900">{m.full_name}</span>{' '}
                              <span className="font-mono text-[10px] text-slate-400">{m.reference}</span>
                              <span
                                className={`ml-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${m.registration_type === 'team'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : 'bg-teal-100 text-teal-800'
                                  }`}
                              >
                                {m.registration_type === 'team' ? m.team_reference || 'Team' : 'Solo'}
                              </span>
                              <div className="font-mono text-[11px] text-slate-500">
                                {m.event_title || m.event_slug} · {m.user_email} · {formatPhone(m.phone)}
                              </div>
                            </div>
                            <span className="font-mono text-[11px] font-bold text-slate-800">
                              {m.unit_fee_pkr != null ? formatPkr(m.unit_fee_pkr) : 'Unresolved'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {nonApprovedLive.length > 0 && (
                      <div>
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Non-Billable Live Registrations Excluded from Billing ({nonApprovedLive.length})
                        </h3>
                        <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3">
                          {nonApprovedLive.map((m) => (
                            <li key={m.id} className="flex items-center justify-between py-2 text-xs">
                              <span>
                                <strong>{m.full_name}</strong> ({m.registration_type === 'team' ? m.team_reference : 'Solo'} ·{' '}
                                {m.event_title})
                              </span>
                              <span
                                className={`rounded border px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${memberStatusBadge[m.status] || memberStatusBadge.waitlisted
                                  }`}
                              >
                                {m.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {removedSinceSnapshot.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <strong>Removed or no longer billable since snapshot ({removedSinceSnapshot.length}):</strong>{' '}
                        {removedSinceSnapshot.map((m) => m.full_name).join(', ')}. Live count will be enforced on acknowledgement.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3 text-xs text-slate-500">
                    <p>The ambassador has not submitted a consolidated delegation revision yet.</p>
                    <p>
                      Current live delegation: <strong>{counts.approved_billable_total || 0}</strong> approved billable students (
                      {counts.approved_team_members || 0} team + {counts.approved_solos || 0} solo),{' '}
                      <strong>{counts.pending_approval || 0}</strong> pending.
                    </p>
                  </div>
                )}

                {viewingInvoice && (
                  <InvoiceSummaryCard
                    invoice={viewingInvoice}
                    teamReference={
                      viewingInvoice.scope === 'delegation'
                        ? `${amb.university || 'Campus'} Delegation`
                        : 'Legacy Team Invoice'
                    }
                    university={amb.university}
                    ambassadorName={amb.full_name}
                    onClose={() => setViewingInvoice(null)}
                  />
                )}

                {/* Historical & Consolidated Invoices + Payments */}
                <div className="grid gap-5 md:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Invoices ({invoices.length})
                    </h3>
                    {invoices.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-400">No invoices issued yet.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-slate-100 text-xs">
                        {invoices.map((inv) => (
                          <li key={inv.id} className="flex items-center justify-between gap-2 py-2.5">
                            <div>
                              <p className="font-mono font-bold text-slate-900">
                                {inv.invoice_number}{' '}
                                <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] uppercase text-slate-600">
                                  {inv.scope || 'team'}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-500">
                                Due {formatPkr(inv.amount_due_pkr)} · {inv.status.replace('_', ' ')}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setViewingInvoice(inv)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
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
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Payments ({payments.length})
                    </h3>
                    {payments.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-400">No payments submitted yet.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-slate-100 text-xs">
                        {payments.map((pay) => (
                          <li key={pay.id} className="space-y-1.5 py-2.5">
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-slate-900">{formatPkr(pay.amount_pkr)}</span>
                              <span
                                className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${paymentStatusBadge[pay.status] || paymentStatusBadge.pending_review
                                  }`}
                              >
                                {pay.status.replace('_', ' ')}
                              </span>
                            </div>
                            <p className="font-mono text-[11px] text-slate-500">
                              Ref: {pay.transaction_reference} · {pay.payment_method}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewingReceipt(pay)}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                View Receipt
                              </button>
                              {pay.status === 'pending_review' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => handleApprovePayment(pay)}
                                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => {
                                      setRejectTarget(pay);
                                      setRejectionReason('');
                                    }}
                                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Column: Delegation Billing Action */}
              <aside className="space-y-5">
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm text-xs">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Delegation Balance Summary
                  </h3>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Current Liability</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatPkr(account.current_liability_pkr)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Prior Approved Paid</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {formatPkr(account.total_approved_paid_pkr)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2">
                    <span className="font-bold text-slate-700">Outstanding</span>
                    <span className="font-mono font-black text-blue-700">
                      {formatPkr(account.outstanding_balance_pkr)}
                    </span>
                  </div>
                  {account.overpaid_credit_pkr > 0 && (
                    <div className="flex justify-between text-rose-700">
                      <span className="font-bold">Overpaid Credit</span>
                      <span className="font-mono font-black">{formatPkr(account.overpaid_credit_pkr)}</span>
                    </div>
                  )}
                </div>

                {isRevisionPendingAck && (
                  <div className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/40 p-5 shadow-sm">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-blue-800">
                      Acknowledge Revision #{currentRev.revision_number}
                    </h3>

                    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Projected Campus Liability</span>
                        <span className="font-mono font-bold text-slate-900">
                          {formatPkr(projectedLiability)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Less Prior Approved Paid</span>
                        <span className="font-mono font-semibold text-emerald-700">
                          − {formatPkr(approvedPaid)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-100 pt-1.5">
                        <span className="font-bold text-slate-800">
                          {projectedDelta < 0 ? 'Overpayment Credit' : 'Invoice Amount Due'}
                        </span>
                        <span
                          className={`font-mono font-black ${projectedDelta < 0 ? 'text-rose-700' : 'text-blue-700'
                            }`}
                        >
                          {formatPkr(Math.abs(projectedDelta))}
                        </span>
                      </div>
                    </div>

                    {feeUnresolved && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700">
                        One or more tracks in this delegation have unresolved fees. Resolve track fees before issuing an invoice.
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Admin Note (Optional)
                      </label>
                      <textarea
                        rows={2}
                        value={ackNotes}
                        onChange={(e) => setAckNotes(e.target.value)}
                        placeholder="Optional acknowledgement note"
                        className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs text-slate-900"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={feeUnresolved || Boolean(busyKey)}
                      onClick={() => handleAcknowledgeDelegationRevision(currentRev)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busyKey === `ack-del-${currentRev.id}` ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-4 w-4" />
                      )}
                      {projectedDelta < 0
                        ? 'Acknowledge & Flag Overpayment'
                        : projectedDelta === 0
                          ? 'Acknowledge (Settled)'
                          : 'Acknowledge & Issue Invoice'}
                    </button>
                  </div>
                )}
              </aside>
            </div>
          )}
        </PagePanel>

        <ReceiptViewerModal payment={viewingReceipt} onClose={() => setViewingReceipt(null)} />

        {rejectTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
            <form
              onSubmit={handleRejectPaymentSubmit}
              className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            >
              <h3 className="text-base font-bold text-slate-900">Reject Payment Receipt</h3>
              <p className="text-xs text-slate-500">
                Provide a clear rejection reason for {formatPkr(rejectTarget.amount_pkr)} (Ref:{' '}
                {rejectTarget.transaction_reference}). The ambassador will see this reason and can resubmit.
              </p>
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Receipt image is cropped / transaction ID does not match bank statement"
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!rejectionReason.trim() || Boolean(busyKey)}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        )}

        <ConfirmationModal
          isOpen={confirmModal.isOpen}
          title={confirmModal.title}
          message={confirmModal.message}
          confirmText={confirmModal.confirmText}
          isDestructive={confirmModal.isDestructive}
          onConfirm={confirmModal.action}
          onCancel={() => setConfirmModal((p) => ({ ...p, isOpen: false }))}
        />
      </div>
    );
  }

  // ── Team & Revision Review Detail View ──
  if (activeTeam) {
    const account = activeTeam.finance_account || {};
    const track = activeTeam.track || {};
    const revisions = activeTeam.revisions || [];
    const invoices = activeTeam.invoices || [];
    const payments = activeTeam.payments || [];
    const currentRev =
      revisionDetail?.revision ||
      revisions.find((r) => r.status === 'submitted') ||
      revisions[0] ||
      null;

    const snapshotMembers = Array.isArray(currentRev?.roster_snapshot)
      ? currentRev.roster_snapshot
      : [];
    const snapshotIds = new Set(snapshotMembers.map((m) => m.id));
    const liveMembers = revisionDetail?.live_members || activeTeam.members || [];
    const liveIds = new Set(liveMembers.map((m) => m.id));

    const removedSinceSnapshot = snapshotMembers.filter((m) => !liveIds.has(m.id));
    const nonApprovedLive = liveMembers.filter((m) => m.status !== 'approved');
    const isRevisionPendingAck = currentRev?.status === 'submitted';
    const feeAmount = Number(track.fee_amount_pkr);
    const feeUnresolved =
      track.fee_resolution_status !== 'resolved' ||
      track.fee_amount_pkr == null ||
      !Number.isFinite(feeAmount) ||
      feeAmount <= 0;

    return (
      <div className="space-y-5">
        <PagePanel
          onBack={() => {
            setSelectedTeamId('');
            setRevisionDetail(null);
          }}
          backLabel="Back to Finance"
          breadcrumb={[
            {
              label: 'Team Finance',
              onClick: () => {
                setSelectedTeamId('');
                setRevisionDetail(null);
              },
            },
            { label: activeTeam.reference },
          ]}
          meta={`${activeTeam.event_name} · ${activeTeam.university || '—'} · Ambassador ${activeTeam.ambassador?.full_name || '—'
            }`}
          title={`${activeTeam.reference} — Finance Review`}
          subtitle={`Unit Fee: ${track.fee_amount_pkr != null ? `${formatPkr(track.fee_amount_pkr)} / member` : 'UNRESOLVED'
            }`}
          actions={
            <span
              className={`inline-flex rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase ${financeStatusMeta(account.finance_status).cls
                }`}
            >
              {financeStatusMeta(account.finance_status).label}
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

          {revisionLoading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
              Loading revision snapshot…
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                {/* Revision Snapshot & Live Roster */}
                {currentRev ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          Revision #{currentRev.revision_number} — Frozen Roster Snapshot
                        </h2>
                        <p className="text-[11px] text-slate-500">
                          Submitted {formatDateTime(currentRev.submitted_at)} · Status:{' '}
                          <strong className="uppercase">{currentRev.status.replace('_', ' ')}</strong>
                        </p>
                      </div>
                      {revisions.length > 1 && (
                        <select
                          value={currentRev.id}
                          onChange={(e) => openRevisionReview(activeTeam.id, e.target.value)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          {revisions.map((r) => (
                            <option key={r.id} value={r.id}>
                              Revision #{r.revision_number} ({r.status.replace('_', ' ')})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div>
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        Billable Approved Members in Snapshot ({snapshotMembers.length})
                      </h3>
                      <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50 px-3">
                        {snapshotMembers.map((m) => (
                          <li key={m.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-bold text-slate-900">{m.full_name}</span>{' '}
                              <span className="font-mono text-[10px] text-slate-400">{m.reference}</span>
                              {m.is_leader && (
                                <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                  Lead
                                </span>
                              )}
                              <div className="font-mono text-[11px] text-slate-500">
                                {m.user_email} · {formatPhone(m.phone)} · {formatCnic(m.cnic)}
                              </div>
                            </div>
                            <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-700">
                              Approved
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {nonApprovedLive.length > 0 && (
                      <div>
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Non-Approved Live Members (Excluded from Billing: {nonApprovedLive.length})
                        </h3>
                        <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3">
                          {nonApprovedLive.map((m) => (
                            <li key={m.id} className="py-2 flex items-center justify-between text-xs">
                              <span>
                                <strong>{m.full_name}</strong> ({m.user_email})
                              </span>
                              <span
                                className={`rounded border px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${memberStatusBadge[m.status] || memberStatusBadge.waitlisted
                                  }`}
                              >
                                {m.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {removedSinceSnapshot.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <strong>Removed since snapshot ({removedSinceSnapshot.length}):</strong>{' '}
                        {removedSinceSnapshot.map((m) => m.full_name).join(', ')}. Ask the ambassador to resubmit before acknowledgement.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
                    The ambassador has not submitted a finance revision for this team yet.
                  </div>
                )}

                {/* Invoices & Payment Submissions */}
                <div className="space-y-4">
                  {viewingInvoice && (
                    <InvoiceSummaryCard
                      invoice={viewingInvoice}
                      teamReference={activeTeam.reference}
                      university={activeTeam.university}
                      ambassadorName={activeTeam.ambassador?.full_name}
                      onClose={() => setViewingInvoice(null)}
                    />
                  )}

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <Receipt className="h-3.5 w-3.5" />
                      Invoices ({invoices.length})
                    </h3>
                    {invoices.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-400">No invoices issued for this team yet.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-slate-100 text-xs">
                        {invoices.map((inv) => (
                          <li key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-slate-900">{inv.invoice_number}</span>
                              <span className="ml-2 text-slate-500">
                                {formatPkr(inv.amount_due_pkr)} ({inv.member_count_snapshot} × {formatPkr(inv.unit_fee_pkr_snapshot)} − {formatPkr(inv.prior_approved_paid_pkr)} paid)
                              </span>
                              <p className="text-[11px] text-slate-400">
                                Status: <strong className="uppercase">{inv.status.replace('_', ' ')}</strong> · Issued{' '}
                                {formatDateTime(inv.issued_at)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setViewingInvoice(inv)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3 w-3" />
                              Inspect
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <CreditCard className="h-3.5 w-3.5" />
                      Payment Attempts &amp; Receipts ({payments.length})
                    </h3>
                    {payments.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-400">No payment receipts submitted yet.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-slate-100 text-xs">
                        {payments.map((pay) => (
                          <li key={pay.id} className="py-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-mono text-sm font-bold text-slate-900">
                                  {formatPkr(pay.amount_pkr)}
                                </span>
                                <span className="ml-2 font-mono text-[11px] text-slate-500">
                                  {pay.payment_method} · Ref: {pay.transaction_reference} · Paid {formatDateOnly(pay.paid_on)}
                                </span>
                              </div>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase ${paymentStatusBadge[pay.status] || paymentStatusBadge.pending_review
                                  }`}
                              >
                                {pay.status.replace('_', ' ')}
                              </span>
                            </div>

                            {pay.rejection_reason && (
                              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
                                <strong>Rejection reason:</strong> {pay.rejection_reason}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setViewingReceipt(pay)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <FileText className="h-3 w-3" />
                                View Private Receipt
                              </button>

                              {pay.status === 'pending_review' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => handleApprovePayment(pay)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    <CheckCircle className="h-3 w-3" />
                                    Approve Payment
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => {
                                      setRejectTarget(pay);
                                      setRejectionReason('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    Reject Payment
                                  </button>
                                </>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Sidebar: Cumulative Calculation & Acknowledgement */}
              <aside className="space-y-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 text-xs">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Cumulative Balance
                  </h3>
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Acknowledged Liability</span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatPkr(account.current_liability_pkr)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Approved Paid</span>
                      <span className="font-mono font-bold text-emerald-700">
                        {formatPkr(account.total_approved_paid_pkr)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-100 pt-1.5">
                      <span className="font-bold text-slate-900">Outstanding Balance</span>
                      <span className="font-mono font-black text-blue-700">
                        {formatPkr(account.outstanding_balance_pkr)}
                      </span>
                    </div>
                    {account.overpaid_credit_pkr > 0 && (
                      <div className="flex justify-between text-rose-700 font-bold">
                        <span>Overpaid Credit</span>
                        <span className="font-mono">{formatPkr(account.overpaid_credit_pkr)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {isRevisionPendingAck && currentRev && (
                  <div className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm space-y-3 text-xs">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700">
                      Acknowledge Revision #{currentRev.revision_number}
                    </h3>

                    {feeUnresolved ? (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">
                        <strong>Fee configuration unresolved:</strong> {track.fee_resolution_note || 'Missing numeric fee.'} Cannot acknowledge until fixed.
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                        <div className="flex justify-between">
                          <span>Eligible Members</span>
                          <span className="font-mono font-bold">{currentRev.eligible_member_count}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Per-Member Rate</span>
                          <span className="font-mono font-bold">{formatPkr(track.fee_amount_pkr)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Projected Liability</span>
                          <span className="font-mono font-bold">
                            {formatPkr(revisionDetail?.projected_liability_pkr)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Already Paid</span>
                          <span className="font-mono font-bold text-emerald-700">
                            − {formatPkr(revisionDetail?.approved_paid_pkr)}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold">
                          <span>Net Delta</span>
                          <span
                            className={`font-mono ${(revisionDetail?.projected_delta_pkr ?? 0) < 0
                                ? 'text-rose-700'
                                : 'text-blue-700'
                              }`}
                          >
                            {formatPkr(revisionDetail?.projected_delta_pkr)}
                          </span>
                        </div>
                      </div>
                    )}

                    {(revisionDetail?.projected_delta_pkr ?? 0) < 0 && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800">
                        <strong>Overpayment Alert:</strong> Liability is lower than paid amount. Acknowledging will flag overpayment review and will NOT create a negative invoice.
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Admin Note (Optional)
                      </label>
                      <textarea
                        rows={2}
                        value={ackNotes}
                        onChange={(e) => setAckNotes(e.target.value)}
                        placeholder="Optional acknowledgement note"
                        className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs text-slate-900"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={feeUnresolved || Boolean(busyKey)}
                      onClick={() => handleAcknowledgeRevision(currentRev)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busyKey === `ack-${currentRev.id}` ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-4 w-4" />
                      )}
                      {(revisionDetail?.projected_delta_pkr ?? 0) < 0
                        ? 'Acknowledge & Flag Overpayment'
                        : (revisionDetail?.projected_delta_pkr ?? 0) === 0
                          ? 'Acknowledge (Settled)'
                          : 'Acknowledge & Issue Invoice'}
                    </button>
                  </div>
                )}
              </aside>
            </div>
          )}
        </PagePanel>

        <ReceiptViewerModal payment={viewingReceipt} onClose={() => setViewingReceipt(null)} />

        {rejectTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
            <form
              onSubmit={handleRejectPaymentSubmit}
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            >
              <h3 className="text-base font-bold text-slate-900">Reject Payment Receipt</h3>
              <p className="text-xs text-slate-500">
                Provide a clear rejection reason for {formatPkr(rejectTarget.amount_pkr)} (Ref:{' '}
                {rejectTarget.transaction_reference}). The ambassador will see this reason and can resubmit.
              </p>
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Receipt image is cropped / transaction ID does not match bank statement"
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!rejectionReason.trim() || Boolean(busyKey)}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        )}

        <ConfirmationModal
          isOpen={confirmModal.isOpen}
          title={confirmModal.title}
          message={confirmModal.message}
          confirmText={confirmModal.confirmText}
          isDestructive={confirmModal.isDestructive}
          onConfirm={confirmModal.action}
          onCancel={() => setConfirmModal((p) => ({ ...p, isOpen: false }))}
        />
      </div>
    );
  }

  // ── Main Admin Finance Overview ──
  return (
    <div className="space-y-6">
      {/* Header & Team Management Switch */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900 tracking-tight">
              <CreditCard className="h-5 w-5 text-slate-700" />
              Team Finance &amp; Billing
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Review submitted team rosters, issue cumulative invoices, verify payment receipts, and control the ambassador team-management window.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSubTab('accounts')}
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100"
            >
              <Building2 className="h-4 w-4 text-blue-600" />
              Bank Accounts ({overview.payment_accounts.length})
            </button>

            <button
              type="button"
              disabled={Boolean(busyKey)}
              onClick={handleToggleTeamManagement}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${overview.team_management_open
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
            >
              {overview.team_management_open ? (
                <>
                  <ToggleRight className="h-4 w-4 text-emerald-600" />
                  Team Management: OPEN
                </>
              ) : (
                <>
                  <ToggleLeft className="h-4 w-4 text-slate-500" />
                  Team Management: CLOSED
                </>
              )}
            </button>

            <button
              type="button"
              onClick={loadOverview}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
              title="Refresh Finance Overview"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}
        {(overview.warnings || []).length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              {(overview.warnings || []).map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
            {notice}
          </div>
        )}

        {overview.unresolved_tracks.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>Unresolved Track Fees ({overview.unresolved_tracks.length}):</strong>{' '}
              {overview.unresolved_tracks.map((t) => `${t.title} (${t.fee_resolution_note || 'unresolved'})`).join(' · ')}
              . Teams in these tracks cannot be acknowledged until a numeric fee is resolved.
            </div>
          </div>
        )}

        {(overpaymentDelegations.length > 0 || overpaymentTeams.length > 0) && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>Overpayment Review Required ({overpaymentDelegations.length + overpaymentTeams.length}):</strong>{' '}
              {[
                ...overpaymentDelegations.map(
                  (d) =>
                    `${d.ambassador?.university || 'Delegation'} (${formatPkr(d.delegation?.finance_account?.overpaid_credit_pkr)} credit)`
                ),
                ...overpaymentTeams.map(
                  (t) => `${t.reference} (${formatPkr(t.finance_account?.overpaid_credit_pkr)} credit)`
                ),
              ].join(', ')}
              .
            </div>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Liability</div>
          <div className="mt-1 font-mono text-lg font-black text-slate-900">
            {formatPkr(summary.total_liability_pkr)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Collected</div>
          <div className="mt-1 font-mono text-lg font-black text-emerald-700">
            {formatPkr(summary.total_collected_pkr)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600">Outstanding</div>
          <div className="mt-1 font-mono text-lg font-black text-blue-700">
            {formatPkr(summary.total_outstanding_pkr)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-600">Awaiting Ack</div>
          <div className="mt-1 font-mono text-lg font-black text-sky-700">
            {summary.pending_acknowledgements ?? 0}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Receipts Queue</div>
          <div className="mt-1 font-mono text-lg font-black text-amber-700">
            {summary.pending_payment_reviews ?? 0}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600">Overpayments</div>
          <div className="mt-1 font-mono text-lg font-black text-rose-700">
            {summary.overpayment_cases ?? 0}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm text-xs">
        {[
          {
            id: 'queue',
            label: `Action Queue (${pendingDelegationRevisions.length + pendingRevisions.length + pendingPayments.length})`,
          },
          { id: 'delegations', label: `Campus Delegations (${overview.delegations.length})` },
          { id: 'teams', label: `Legacy Teams (${overview.teams.length})` },
          { id: 'payments', label: `Payments & Receipts (${allPayments.length})` },
          { id: 'accounts', label: `Bank Accounts (${overview.payment_accounts.length})` },
          { id: 'emails', label: `Finance Emails (${overview.email_deliveries.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`rounded-xl px-4 py-2 font-bold transition-colors ${subTab === tab.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-400">
          <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin" />
          Loading finance records…
        </div>
      ) : subTab === 'queue' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Submitted Delegation & Legacy Team Revisions Queue */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock className="h-4 w-4 text-sky-600" />
              Revisions Awaiting Acknowledgement ({pendingDelegationRevisions.length + pendingRevisions.length})
            </h3>
            {pendingDelegationRevisions.length + pendingRevisions.length === 0 ? (
              <p className="mt-4 text-xs text-slate-400">No submitted revisions awaiting review.</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100 text-xs">
                {pendingDelegationRevisions.map(({ ambassador, rev }) => (
                  <li key={`del-${rev.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="font-bold text-slate-900">
                        <span className="mr-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[9px] uppercase text-blue-800">
                          Delegation
                        </span>
                        {ambassador?.university || rev.university} · Revision #{rev.revision_number}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {rev.eligible_member_count} approved ({rev.eligible_team_member_count} team +{' '}
                        {rev.eligible_solo_count} solo) · {ambassador?.full_name}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Submitted {formatDateTime(rev.submitted_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openDelegationReview(ambassador.id, rev.id)}
                      className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      Review &amp; Acknowledge
                    </button>
                  </li>
                ))}
                {pendingRevisions.map(({ team, rev }) => (
                  <li key={rev.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="font-bold text-slate-900">
                        <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] uppercase text-slate-700">
                          Legacy Team
                        </span>
                        {team.reference} · Revision #{rev.revision_number}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {team.event_name} · {rev.eligible_member_count} approved member(s) ·{' '}
                        {team.ambassador?.full_name}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Submitted {formatDateTime(rev.submitted_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openRevisionReview(team.id, rev.id)}
                      className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                    >
                      Review Legacy Team
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Pending Payment Receipts Queue */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Receipt className="h-4 w-4 text-amber-600" />
              Receipts Awaiting Verification ({pendingPayments.length})
            </h3>
            {pendingPayments.length === 0 ? (
              <p className="mt-4 text-xs text-slate-400">No payment receipts pending verification.</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100 text-xs">
                {pendingPayments.map((pay) => (
                  <li key={pay.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900">
                          {pay.invoice?.invoice_number} ·{' '}
                          {pay.team?.reference || `${pay.ambassador?.university || 'Campus'} Delegation`} (
                          {formatPkr(pay.amount_pkr)})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {pay.ambassador?.full_name || pay.team?.ambassador?.full_name} · {pay.payment_method} · Ref:{' '}
                          <span className="font-mono">{pay.transaction_reference}</span>
                        </p>
                        <p className="text-[10px] text-slate-400">
                          Submitted {formatDateTime(pay.submitted_at)}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setViewingReceipt(pay)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <FileText className="h-3 w-3" />
                        View Receipt
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleApprovePayment(pay)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle className="h-3 w-3" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => {
                          setRejectTarget(pay);
                          setRejectionReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <XCircle className="h-3 w-3" />
                        Reject
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : subTab === 'delegations' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search university, ambassador name, email, referral code…"
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
            >
              <option value="all">All Finance Statuses</option>
              <option value="draft">Not Submitted</option>
              <option value="submitted">Awaiting Admin Ack</option>
              <option value="acknowledged">Invoice Issued</option>
              <option value="payment_submitted">Receipt Under Review</option>
              <option value="settled">Settled</option>
              <option value="overpayment_review">Overpayment Review</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">Campus / Ambassador</th>
                  <th className="py-2.5 px-3">Billable Delegation</th>
                  <th className="py-2.5 px-3">Liability</th>
                  <th className="py-2.5 px-3">Paid</th>
                  <th className="py-2.5 px-3">Balance</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDelegations.map((entry) => {
                  const amb = entry.ambassador || {};
                  const del = entry.delegation || {};
                  const counts = del.counts || {};
                  const acc = del.finance_account || {};
                  const meta = financeStatusMeta(acc.finance_status);
                  const pendingRev = (del.revisions || []).find((r) => r.status === 'submitted');

                  return (
                    <tr key={amb.id} className="hover:bg-slate-50">
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{amb.university || '—'}</div>
                        <div className="text-[11px] text-slate-500">
                          {amb.full_name} · <span className="font-mono">{amb.referral_code}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono font-bold text-slate-900">
                          {counts.approved_billable_total || 0} approved
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {counts.approved_team_members || 0} team ({counts.team_count || 0} teams) +{' '}
                          {counts.approved_solos || 0} solo
                          {(counts.pending_approval || 0) > 0 && (
                            <span className="ml-1 text-amber-600">
                              · {counts.pending_approval} pending
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono">{formatPkr(acc.current_liability_pkr)}</td>
                      <td className="py-3 px-3 font-mono text-emerald-700">
                        {formatPkr(acc.total_approved_paid_pkr)}
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-blue-700">
                        {formatPkr(acc.outstanding_balance_pkr)}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            openDelegationReview(amb.id, pendingRev?.id || del.revisions?.[0]?.id || null)
                          }
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                        >
                          {pendingRev ? 'Review Submission' : 'Open Delegation'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'teams' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team ref, event, university, ambassador…"
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
            >
              <option value="all">All Finance Statuses</option>
              <option value="draft">Not Submitted</option>
              <option value="submitted">Awaiting Admin Ack</option>
              <option value="acknowledged">Invoice Issued</option>
              <option value="payment_submitted">Receipt Under Review</option>
              <option value="settled">Settled</option>
              <option value="overpayment_review">Overpayment Review</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">Team</th>
                  <th className="py-2.5 px-3">Ambassador</th>
                  <th className="py-2.5 px-3">Approved Members</th>
                  <th className="py-2.5 px-3">Liability</th>
                  <th className="py-2.5 px-3">Paid</th>
                  <th className="py-2.5 px-3">Balance</th>
                  <th className="py-2.5 px-3">Finance Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTeams.map((t) => {
                  const acc = t.finance_account || {};
                  const meta = financeStatusMeta(acc.finance_status);
                  const pendingRev = (t.revisions || []).find((r) => r.status === 'submitted');
                  return (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{t.reference}</div>
                        <div className="text-[11px] text-slate-500">{t.event_name}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-800">{t.ambassador?.full_name || '—'}</div>
                        <div className="text-[11px] text-slate-400">{t.university}</div>
                      </td>
                      <td className="py-3 px-3 font-mono">
                        {t.counts?.approved || 0}
                        {(t.counts?.pending || 0) + (t.counts?.endorsed || 0) > 0 && (
                          <span className="ml-1 text-[10px] text-amber-600">
                            (+{(t.counts?.pending || 0) + (t.counts?.endorsed || 0)} pending)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono">{formatPkr(acc.current_liability_pkr)}</td>
                      <td className="py-3 px-3 font-mono text-emerald-700">
                        {formatPkr(acc.total_approved_paid_pkr)}
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-blue-700">
                        {formatPkr(acc.outstanding_balance_pkr)}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => openRevisionReview(t.id, pendingRev?.id || t.revisions?.[0]?.id || null)}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                        >
                          {pendingRev ? 'Review Submission' : 'Open Ledger'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'payments' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-3">Invoice / Team</th>
                <th className="py-2.5 px-3">Ambassador</th>
                <th className="py-2.5 px-3">Amount</th>
                <th className="py-2.5 px-3">Method &amp; Ref</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Submitted</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allPayments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    No payment submissions yet.
                  </td>
                </tr>
              ) : (
                allPayments.map((pay) => (
                  <tr key={pay.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3">
                      <div className="font-mono font-bold text-slate-900">
                        {pay.invoice?.invoice_number || '—'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {pay.team?.reference
                          ? `${pay.team.reference} · ${pay.team.event_name}`
                          : `${pay.ambassador?.university || 'Campus'} Delegation`}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      {pay.ambassador?.full_name || pay.team?.ambassador?.full_name || '—'}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold">{formatPkr(pay.amount_pkr)}</td>
                    <td className="py-3 px-3 font-mono text-[11px]">
                      {pay.payment_method} · {pay.transaction_reference}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${paymentStatusBadge[pay.status] || paymentStatusBadge.pending_review
                          }`}
                      >
                        {pay.status.replace('_', ' ')}
                      </span>
                      {pay.rejection_reason && (
                        <p className="mt-1 text-[10px] text-rose-600">{pay.rejection_reason}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                      {formatDateTime(pay.submitted_at)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingReceipt(pay)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Receipt
                        </button>
                        {pay.status === 'pending_review' && (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              onClick={() => handleApprovePayment(pay)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              onClick={() => {
                                setRejectTarget(pay);
                                setRejectionReason('');
                              }}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : subTab === 'accounts' ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Building2 className="h-4 w-4 text-blue-600" />
                  Receiving Bank &amp; Payment Accounts
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Configure one or more bank/wallet accounts. These details appear automatically on invoices and in the Ambassador Portal when paying a bill.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={handleSavePaymentAccounts}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
              >
                {busyKey === 'save-accounts' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Save Payment Accounts ({accountDrafts.length})
              </button>
            </div>

            {accountDrafts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                No bank or payment accounts configured yet. Add an account below and click Save Payment Accounts.
              </div>
            ) : (
              <div className="space-y-3">
                {accountDrafts.map((acc, idx) => (
                  <div
                    key={acc.id || idx}
                    className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-12 items-end text-xs"
                  >
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Payment Type *
                      </label>
                      <input
                        type="text"
                        value={acc.payment_type}
                        onChange={(e) => handleUpdateAccountDraft(idx, 'payment_type', e.target.value)}
                        placeholder="e.g. Meezan Bank / JazzCash"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Account Number / IBAN *
                      </label>
                      <input
                        type="text"
                        value={acc.account_number}
                        onChange={(e) => handleUpdateAccountDraft(idx, 'account_number', e.target.value)}
                        placeholder="e.g. PK36MEZN0001234567890123"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Account Name *
                      </label>
                      <input
                        type="text"
                        value={acc.account_name}
                        onChange={(e) => handleUpdateAccountDraft(idx, 'account_name', e.target.value)}
                        placeholder="e.g. CITE COMSATS Abbottabad"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveAccountDraft(idx)}
                        className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                        title="Remove account"
                        aria-label="Remove account"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={handleAddAccountDraft}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs"
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Add Another Bank / Payment Account
              </div>
              <div className="grid gap-3 sm:grid-cols-12 items-end">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Payment Type *
                  </label>
                  <input
                    type="text"
                    value={newAccount.payment_type}
                    onChange={(e) => setNewAccount((p) => ({ ...p, payment_type: e.target.value }))}
                    placeholder="e.g. Bank Transfer (HBL)"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Account Number *
                  </label>
                  <input
                    type="text"
                    value={newAccount.account_number}
                    onChange={(e) => setNewAccount((p) => ({ ...p, account_number: e.target.value }))}
                    placeholder="Account number or IBAN"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Account Name *
                  </label>
                  <input
                    type="text"
                    value={newAccount.account_name}
                    onChange={(e) => setNewAccount((p) => ({ ...p, account_name: e.target.value }))}
                    placeholder="Account holder title"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Account
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-3">Time</th>
                <th className="py-2.5 px-3">Recipient</th>
                <th className="py-2.5 px-3">Subject</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Retry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview.email_deliveries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    No finance email deliveries logged yet.
                  </td>
                </tr>
              ) : (
                overview.email_deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                      {formatDateTime(d.created_at)}
                    </td>
                    <td className="py-3 px-3 font-mono">{d.recipient}</td>
                    <td className="py-3 px-3">{d.subject}</td>
                    <td className="py-3 px-3">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${d.status === 'failed'
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          }`}
                      >
                        {d.status}
                      </span>
                      {d.error_message && <p className="mt-1 text-[10px] text-rose-600">{d.error_message}</p>}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {d.status === 'failed' && d.related_type && d.related_id && (
                        <button
                          type="button"
                          disabled={Boolean(busyKey)}
                          onClick={() => handleRetryEmail(d)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                        >
                          <Send className="h-3 w-3" />
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <ReceiptViewerModal payment={viewingReceipt} onClose={() => setViewingReceipt(null)} />

      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleRejectPaymentSubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">Reject Payment Receipt</h3>
            <p className="text-xs text-slate-500">
              Provide a clear rejection reason for {formatPkr(rejectTarget.amount_pkr)} (Ref:{' '}
              {rejectTarget.transaction_reference}).
            </p>
            <textarea
              rows={3}
              required
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Explain why this receipt is rejected…"
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-900"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!rejectionReason.trim() || Boolean(busyKey)}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmationModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        isDestructive={confirmModal.isDestructive}
        onConfirm={confirmModal.action}
        onCancel={() => setConfirmModal((p) => ({ ...p, isOpen: false }))}
      />
    </div>
  );
}
