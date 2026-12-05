import { useState, useEffect, useRef } from 'react';
import {
  Award,
  Search,
  CheckCircle,
  RefreshCw,
  Trophy,
  Users,
  Copy,
  Check,
  Eye,
  MailPlus,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { adminService, describeAdminError } from '../../lib/supabase';
import PagePanel from '../../components/PagePanel.jsx';
import ConfirmationModal from './ConfirmationModal';
import { AdminButton, AdminPageHeader, AdminToolbar, StatCard } from './ui/AdminUI';
import { AdminDataTable } from './ui/AdminDataTable';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatCnic = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 13) return value || '—';
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
};

const formatPhone = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 11) return value || '—';
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
};

function StatusBadge({ ambassador }) {
  if (!ambassador.signup_completed_at) {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
        Invite sent
      </span>
    );
  }

  if (ambassador.status === 'approved') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
        Approved
      </span>
    );
  }

  if (ambassador.status === 'rejected') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
        Rejected
      </span>
    );
  }

  return (
    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
      Pending approval
    </span>
  );
}

export default function AdminAmbassadors() {
  const [ambassadors, setAmbassadors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const requestRef = useRef(0);
  const [copiedCode, setCopiedCode] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [portalMessage, setPortalMessage] = useState('');
  const [portalError, setPortalError] = useState('');
  const [detailAmbassador, setDetailAmbassador] = useState(null);

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    action: null,
    isDestructive: false,
  });

  const loadAmbassadors = async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    try {
      setLoading(true);
      setLoadError('');
      const list = await adminService.getAmbassadors({ search, status: statusFilter });
      // Ignore a response superseded by a newer search/filter.
      if (requestId !== requestRef.current) return;
      setAmbassadors(list);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('Error fetching ambassadors from Supabase:', err);
      setLoadError(describeAdminError(err, 'Could not load ambassadors. Please try again.'));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  // Debounce typing so the expensive ambassador + referral recount does not run
  // on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    loadAmbassadors();
  }, [search, statusFilter]);

  const showResult = (message, error = '') => {
    setPortalMessage(message);
    setPortalError(error);
    if (message || error) {
      window.setTimeout(() => {
        setPortalMessage('');
        setPortalError('');
      }, 7000);
    }
  };

  const handleInvite = async (event) => {
    event.preventDefault();
    const email = inviteEmail.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showResult('', 'Enter a valid email address.');
      return;
    }

    setInviting(true);
    try {
      const result = await adminService.inviteAmbassador(email);
      showResult(
        result.mock
          ? `Invitation for ${email} was captured by the mock email provider. Check server/.mail-outbox.`
          : `Invitation sent to ${email}.`
      );
      setInviteEmail('');
      loadAmbassadors();
    } catch (err) {
      showResult('', describeAdminError(err, 'Could not send the invitation.'));
    } finally {
      setInviting(false);
    }
  };

  const handleResendInvite = async (ambassador) => {
    setBusyId(ambassador.id);
    try {
      const result = await adminService.inviteAmbassador(ambassador.email);
      showResult(
        result.mock
          ? `Fresh invitation for ${ambassador.email} captured in server/.mail-outbox.`
          : `Fresh invitation sent to ${ambassador.email}.`
      );
      loadAmbassadors();
    } catch (err) {
      showResult('', describeAdminError(err, 'Could not resend the invitation.'));
    } finally {
      setBusyId('');
    }
  };

  const handleUpdateStatus = (id, status, name) => {
    const isReject = status === 'rejected';
    setConfirmModal({
      isOpen: true,
      title: `${isReject ? 'Reject' : 'Approve'} Ambassador`,
      message: `${isReject ? 'Reject' : 'Approve'} the ambassador account for "${name}"? This change is recorded in the audit log.`,
      isDestructive: isReject,
      action: async () => {
        try {
          await adminService.updateAmbassadorStatus(id, status);
          showResult(`Ambassador account ${status}.`);
          setDetailAmbassador(null);
          loadAmbassadors();
        } catch (err) {
          showResult('', describeAdminError(err, 'Could not update the ambassador account.'));
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const handleDelete = (ambassador) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Ambassador Account',
      message: `Permanently delete the sign-in account for "${ambassador.full_name || ambassador.email}"? Their profile will be removed from the active list and this action will be written to the audit log.`,
      isDestructive: true,
      action: async () => {
        try {
          await adminService.deleteAmbassadorAccount(ambassador.id);
          showResult(`Account for ${ambassador.email} was deleted.`);
          setDetailAmbassador(null);
          loadAmbassadors();
        } catch (err) {
          showResult('', describeAdminError(err, 'Could not delete the ambassador account.'));
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const handleCopyCode = (code) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(''), 2000);
  };

  const createdCount = ambassadors.filter((a) => a.signup_completed_at).length;
  const approvedCount = ambassadors.filter((a) => a.status === 'approved').length;
  const pendingCount = ambassadors.filter((a) => a.signup_completed_at && a.status === 'pending').length;
  const totalReferrals = ambassadors.reduce((acc, a) => acc + (a.referral_count || 0), 0);

  // ── Ambassador detail (page-in-page, replaces the old modal) ──
  if (detailAmbassador) {
    const canReview = Boolean(detailAmbassador.signup_completed_at);

    return (
      <PagePanel
        onBack={() => setDetailAmbassador(null)}
        backLabel="Back to ambassadors"
        breadcrumb={[
          { label: 'Campus Ambassadors', onClick: () => setDetailAmbassador(null) },
          { label: detailAmbassador.full_name || detailAmbassador.email },
        ]}
        meta="Ambassador account"
        title={detailAmbassador.full_name || 'Account not created yet'}
        subtitle={detailAmbassador.email}
        actions={<StatusBadge ambassador={detailAmbassador} />}
      >
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Account details
            </h2>
            <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[
                ['Email', detailAmbassador.email],
                ['Phone', formatPhone(detailAmbassador.phone)],
                ['CNIC', formatCnic(detailAmbassador.cnic)],
                ['University', detailAmbassador.university],
                ['Referral code', detailAmbassador.referral_code],
                ['Referrals', detailAmbassador.referral_count || 0],
                ['Invited at', formatDate(detailAmbassador.portal_invited_at)],
                ['Signed up at', formatDate(detailAmbassador.signup_completed_at)],
                ['Reviewed at', formatDate(detailAmbassador.reviewed_at)],
                ['Reviewed by', detailAmbassador.reviewed_by || '—'],
                ['Invited by', detailAmbassador.invited_by || '—'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {label}
                  </dt>
                  <dd className="mt-0.5 break-words text-sm font-medium text-slate-800">
                    {value || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <aside className="space-y-4">
            {canReview && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Decision
                </h2>
                <div className="mt-3 space-y-2">
                  <button
                    onClick={() =>
                      handleUpdateStatus(detailAmbassador.id, 'approved', detailAmbassador.full_name || detailAmbassador.email)
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
                  >
                    <CheckCircle className="h-4 w-4" />
                    Approve ambassador
                  </button>
                  <button
                    onClick={() =>
                      handleUpdateStatus(detailAmbassador.id, 'rejected', detailAmbassador.full_name || detailAmbassador.email)
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject ambassador
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Housekeeping
              </h2>
              <button
                onClick={() => handleDelete(detailAmbassador)}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete account
              </button>
            </div>
          </aside>
        </div>
      </PagePanel>
    );
  }

  const ambassadorColumns = [
    {
      key: 'ambassador',
      label: 'Ambassador',
      render: (amb) => (
        <div>
          <div className="font-semibold text-slate-900">
            {amb.full_name || 'Account not created yet'}
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-500">
            {amb.email}
            {amb.phone ? ` · ${amb.phone}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'university',
      label: 'Campus / University',
      render: (amb) => (
        <span className="font-medium text-slate-700">{amb.university || '—'}</span>
      ),
    },
    {
      key: 'code',
      label: 'Referral code',
      render: (amb) => (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold text-slate-800">
          <span>{amb.referral_code}</span>
          <button
            type="button"
            onClick={() => handleCopyCode(amb.referral_code)}
            className="rounded p-0.5 text-slate-400 transition-colors hover:text-slate-900"
            aria-label={`Copy referral code ${amb.referral_code}`}
          >
            {copiedCode === amb.referral_code ? (
              <Check className="h-3 w-3 text-emerald-600" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </button>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Account status',
      render: (amb) => (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge ambassador={amb} />
          {amb.portal_invited_at ? (
            <span className="text-[11px] text-slate-400">
              Invited {formatDate(amb.portal_invited_at)}
            </span>
          ) : null}
          {amb.signup_completed_at ? (
            <span className="text-[11px] text-slate-400">
              Signed up {formatDate(amb.signup_completed_at)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'referrals',
      label: 'Referrals',
      align: 'right',
      render: (amb) => (
        <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
          {amb.referral_count || 0}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (amb) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setDetailAmbassador(amb)}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition-colors hover:bg-slate-50"
            aria-label={`View details for ${amb.full_name || amb.email}`}
            title="View details"
          >
            <Eye className="h-3.5 w-3.5" />
          </button>

          {!amb.signup_completed_at && (
            <button
              type="button"
              onClick={() => handleResendInvite(amb)}
              disabled={busyId === amb.id}
              className="rounded-lg bg-slate-900 p-1.5 text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
              aria-label={`Resend invite to ${amb.email}`}
              title="Resend invite"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          )}

          {amb.signup_completed_at && amb.status === 'pending' && (
            <>
              <button
                type="button"
                onClick={() => handleUpdateStatus(amb.id, 'approved', amb.full_name || amb.email)}
                className="rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 transition-colors hover:bg-emerald-100"
                aria-label={`Approve ${amb.full_name || amb.email}`}
                title="Approve"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleUpdateStatus(amb.id, 'rejected', amb.full_name || amb.email)}
                className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 transition-colors hover:bg-rose-100"
                aria-label={`Reject ${amb.full_name || amb.email}`}
                title="Reject"
              >
                <XCircle className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => handleDelete(amb)}
            className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 transition-colors hover:bg-rose-50"
            aria-label={`Delete ${amb.full_name || amb.email}`}
            title="Delete account"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Admissions"
        title="Campus Ambassadors"
        subtitle="Invite ambassadors by email, review created accounts, and manage access."
        badge={
          <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-bold text-slate-700">
            {ambassadors.length} records
          </span>
        }
        actions={
          <AdminButton
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            onClick={loadAmbassadors}
          >
            Refresh
          </AdminButton>
        }
      />

      <form onSubmit={handleInvite} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <label
              htmlFor="ambassador-invite-email"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              Invite a new ambassador
            </label>
            <input
              id="ambassador-invite-email"
              type="email"
              required
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              placeholder="ambassador@example.com"
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 shadow-sm transition-colors focus:border-cite-blue focus:outline-none focus:ring-2 focus:ring-cite-blue/15"
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              We email a one-time setup link. The ambassador chooses a password and submits their
              details; the account then waits for your approval.
            </p>
          </div>
          <AdminButton type="submit" variant="primary" icon={MailPlus} disabled={inviting}>
            {inviting ? 'Sending…' : 'Send invitation'}
          </AdminButton>
        </div>
      </form>

      {(portalMessage || portalError) && (
        <div
          className={`border rounded-2xl px-4 py-3 text-xs leading-relaxed ${
            portalError
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {portalError || portalMessage}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Total referrals"
          value={totalReferrals}
          hint="Across all ambassadors"
          icon={Trophy}
          tone="amber"
        />
        <StatCard
          label="Accounts created"
          value={createdCount}
          hint="Completed setup"
          icon={Users}
          tone="sky"
        />
        <StatCard
          label="Awaiting approval"
          value={pendingCount}
          hint="Needs review"
          icon={RefreshCw}
          tone="indigo"
        />
        <StatCard
          label="Active ambassadors"
          value={approvedCount}
          hint="Approved accounts"
          icon={CheckCircle}
          tone="emerald"
        />
      </div>

      <AdminToolbar className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, email, university, CNIC or referral code…"
            aria-label="Search ambassadors"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 shadow-sm transition-colors focus:border-cite-blue focus:outline-none focus:ring-2 focus:ring-cite-blue/15"
          />
        </div>

        <div className="w-full sm:w-52">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter ambassadors by status"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 shadow-sm focus:border-cite-blue focus:outline-none focus:ring-2 focus:ring-cite-blue/15"
          >
            <option value="all">All statuses</option>
            <option value="invited">Invite sent</option>
            <option value="pending">Pending approval</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </AdminToolbar>

      <AdminDataTable
        caption="Campus ambassadors"
        columns={ambassadorColumns}
        rows={ambassadors}
        loading={loading}
        error={loadError}
        onRetry={loadAmbassadors}
        emptyTitle="No ambassador records found"
        emptyDescription="Invite an ambassador by email above. Their account appears here once they set up a password."
        rowKey={(amb) => amb.id}
        minWidth="860px"
      />

      <ConfirmationModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        isDestructive={confirmModal.isDestructive}
        onConfirm={confirmModal.action}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}
