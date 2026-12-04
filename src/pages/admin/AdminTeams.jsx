import { useState, useEffect, useRef } from 'react';
import {
  Shield,
  Award,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Search,
  RefreshCw,
  Eye,
  Trash2,
  UserMinus,
  Crown,
  Layers,
  X
} from 'lucide-react';
import { adminService, describeAdminError } from '../../lib/supabase';
import PagePanel from '../../components/PagePanel.jsx';
import ConfirmationModal from './ConfirmationModal';
import { useAdminToast } from './ui/Toast';

export default function AdminTeams() {
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const toast = useAdminToast();
  const requestRef = useRef(0);

  const [activeTeam, setActiveTeam] = useState(null);

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    action: null,
    isDestructive: false,
  });

  const loadData = async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    try {
      setLoading(true);
      setLoadError('');
      const teamList = await adminService.getTeams({
        search,
        status: statusFilter,
      });

      // Ignore a response that a newer filter/search has already superseded.
      if (requestId !== requestRef.current) return;

      setTeams(teamList);

      if (activeTeam) {
        const refreshed = teamList.find(t => t.id === activeTeam.id);
        setActiveTeam(refreshed || null);
      }
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('Error fetching teams from Supabase:', err);
      setLoadError(describeAdminError(err, 'Could not load teams. Please try again.'));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  // Debounce typing so one keystroke does not trigger a full team + roster reload.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    loadData();
  }, [search, statusFilter]);

  const handleUpdateStatus = (teamId, status, teamName) => {
    const isDisqualify = status === 'disqualified';
    setConfirmModal({
      isOpen: true,
      title: isDisqualify ? `Disqualify Team "${teamName}"` : `Approve Team "${teamName}"`,
      message: isDisqualify
        ? `Are you sure you want to disqualify this team? Associated member registrations will be set to rejected.`
        : `Approve this team and confirm member participation?`,
      isDestructive: isDisqualify,
      action: async () => {
        try {
          const result = await adminService.updateTeamStatus(teamId, status);
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          toast(
            result?.auto_waitlisted
              ? 'Team approved but waitlisted — this track is at capacity.'
              : isDisqualify
                ? 'Team disqualified.'
                : 'Team approved.',
            { type: result?.auto_waitlisted ? 'warning' : 'success' }
          );
          loadData();
        } catch (err) {
          console.error('Could not update team status:', err);
          toast(describeAdminError(err, 'Could not update this team. Please try again.'), { type: 'error' });
        }
      },
    });
  };

  const handleRemoveMember = (teamId, memberId, memberName) => {
    setConfirmModal({
      isOpen: true,
      title: 'Remove Team Member',
      message: `Remove "${memberName}" from this team? Their registration remains active individually.`,
      isDestructive: true,
      action: async () => {
        try {
          await adminService.removeTeamMember(teamId, memberId);
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          toast('Member removed from the team.', { type: 'success' });
          loadData();
        } catch (err) {
          console.error('Could not remove the team member:', err);
          toast(describeAdminError(err, 'Could not remove this member. Please try again.'), { type: 'error' });
        }
      },
    });
  };

  const handleMemberDecision = (teamId, memberId, memberName, decision) => {
    const isReject = decision === 'rejected';
    setConfirmModal({
      isOpen: true,
      title: isReject ? `Reject Member "${memberName}"` : `Approve Member "${memberName}"`,
      message: isReject
        ? `Reject "${memberName}" from participating in this team? Rejected members are excluded from billing.`
        : `Approve "${memberName}" for participation (subject to track capacity)?`,
      isDestructive: isReject,
      action: async () => {
        try {
          await adminService.reviewTeamMemberAsAdmin(teamId, memberId, decision);
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          toast(isReject ? 'Member rejected.' : 'Member approved.', { type: 'success' });
          loadData();
        } catch (err) {
          console.error('Could not review the team member:', err);
          toast(describeAdminError(err, 'Could not update this member. Please try again.'), { type: 'error' });
        }
      },
    });
  };

  const handleSoftDeleteTeam = (teamId, teamName) => {
    setConfirmModal({
      isOpen: true,
      title: 'Move Team to Trash',
      message: `Move team "${teamName}" to trash?`,
      isDestructive: true,
      action: async () => {
        try {
          await adminService.softDeleteTeam(teamId);
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          if (activeTeam && activeTeam.id === teamId) setActiveTeam(null);
          toast('Team moved to trash.', { type: 'success' });
          loadData();
        } catch (err) {
          console.error('Could not move the team to trash:', err);
          toast(describeAdminError(err, 'Could not move this team to trash. Please try again.'), { type: 'error' });
        }
      },
    });
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-600" /> Approved
          </span>
        );
      case 'endorsed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-50 text-sky-800 border border-sky-200">
            <Award className="w-3.5 h-3.5 text-sky-600" /> Endorsed by ambassador
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Pending Review
          </span>
        );
      case 'disqualified':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
            <XCircle className="w-3.5 h-3.5 text-rose-600" /> Disqualified
          </span>
        );
      default:
        return <span className="text-xs text-slate-500 font-medium">{status}</span>;
    }
  };

  // ── Team detail (page-in-page, replaces the old modal) ──
  if (activeTeam) {
    const canDecide = ['pending', 'endorsed'].includes(activeTeam.status);

    return (
      <PagePanel
        onBack={() => setActiveTeam(null)}
        backLabel="Back to teams"
        breadcrumb={[
          { label: 'Teams Management', onClick: () => setActiveTeam(null) },
          { label: activeTeam.reference || 'Team' },
        ]}
        meta={`Track: ${activeTeam.eventTitle} · Team ${activeTeam.reference || 'unknown'}`}
        title={activeTeam.reference || 'Team'}
        subtitle={`${activeTeam.members?.length || 0} enrolled members · leader ${activeTeam.leader_email || '—'}`}
        actions={getStatusBadge(activeTeam.status)}
      >
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Enrolled members ({activeTeam.members?.length || 0})
            </h2>

            <div className="mt-4 space-y-2">
              {(activeTeam.members || []).length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-400">
                  No members assigned to this team.
                </p>
              ) : (
                activeTeam.members.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                        {m.full_name}
                        {m.is_leader && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-800">
                            Leader
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                            m.status === 'approved'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : m.status === 'endorsed'
                                ? 'border-sky-200 bg-sky-50 text-sky-700'
                                : m.status === 'rejected'
                                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-700'
                          }`}
                        >
                          {m.status || 'pending'}
                        </span>
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {m.user_email} · {m.phone}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {['pending', 'endorsed'].includes(m.status) && (
                        <>
                          <button
                            onClick={() => handleMemberDecision(activeTeam.id, m.id, m.full_name, 'approved')}
                            className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                          >
                            <CheckCircle className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            onClick={() => handleMemberDecision(activeTeam.id, m.id, m.full_name, 'rejected')}
                            className="flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => handleRemoveMember(activeTeam.id, m.id, m.full_name)}
                        className="flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Decision</h2>
              {canDecide ? (
                <div className="mt-3 space-y-2">
                  <button
                    onClick={() => handleUpdateStatus(activeTeam.id, 'approved', activeTeam.reference)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
                  >
                    <CheckCircle className="h-4 w-4" />
                    Approve team
                  </button>
                  <button
                    onClick={() => handleUpdateStatus(activeTeam.id, 'disqualified', activeTeam.reference)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-rose-700"
                  >
                    <XCircle className="h-4 w-4" />
                    Disqualify team
                  </button>
                </div>
              ) : (
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  This team is already {activeTeam.status}. Use the row actions in the list to change
                  it.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Housekeeping
              </h2>
              <button
                onClick={() => handleSoftDeleteTeam(activeTeam.id, activeTeam.reference)}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Move to trash
              </button>
            </div>
          </aside>
        </div>
      </PagePanel>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Shield className="w-5 h-5 text-slate-700" />
              <span>Teams Management</span>
              <span className="text-xs font-mono font-bold bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-full border border-slate-200">
                {teams.length} {search || statusFilter !== 'all' ? 'results' : 'teams'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Verify student rosters, appoint team leaders, approve eligibility, or resolve member disputes.
            </p>
          </div>

          <button
            onClick={loadData}
            className="p-2 text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors shadow-sm self-start md:self-auto"
            title="Refresh Teams"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Filter Toolbar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search T-001, name, email, CNIC or university…"
              className="w-full bg-white border border-slate-200 rounded-xl py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 shadow-sm transition-all"
            />
          </div>

          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-700 focus:outline-none focus:border-slate-900 shadow-sm font-medium"
            >
              <option value="all">All Team Statuses</option>
              <option value="pending">Pending</option>
              <option value="endorsed">Endorsed by ambassador</option>
              <option value="approved">Approved</option>
              <option value="disqualified">Disqualified</option>
            </select>
          </div>

        </div>
      </div>

      {/* Teams Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {loading ? (
          <div className="col-span-full py-12 text-center text-slate-400">
            <RefreshCw className="w-5 h-5 animate-spin text-slate-500 mx-auto mb-2" />
            <span>Loading teams…</span>
          </div>
        ) : loadError ? (
          <div className="col-span-full rounded-2xl border border-rose-200 bg-rose-50 px-5 py-8 text-center text-rose-700">
            <p className="text-sm font-semibold">{loadError}</p>
            <button
              type="button"
              onClick={loadData}
              className="mt-3 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              Try again
            </button>
          </div>
        ) : teams.length === 0 ? (
          <div className="col-span-full flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
            <p className="text-sm font-bold text-slate-700">
              {search || statusFilter !== 'all' ? 'No teams match your search.' : 'No teams registered yet.'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {search || statusFilter !== 'all'
                ? 'Try a team reference like T-001, a leader or member name, an email, a CNIC, or a different status.'
                : 'Teams appear here as soon as participants register as a team.'}
            </p>
            {(search || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSearch('');
                  setStatusFilter('all');
                }}
                className="mt-4 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          teams.map((tm) => (
            <div
              key={tm.id}
              className="bg-white border border-slate-200 hover:border-slate-300 rounded-2xl p-5 shadow-sm flex flex-col justify-between transition-all"
            >
              <div>
                <div className="flex justify-between items-start gap-2 mb-2">
                  <h3 className="font-bold text-slate-900 text-base tracking-tight flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-slate-700" />
                    <span>{tm.reference || 'Team'}</span>
                  </h3>
                  {getStatusBadge(tm.status)}
                </div>

                <div className="text-xs text-slate-500 space-y-1.5 my-3">
                  <div className="flex items-center gap-1.5 font-medium text-slate-800">
                    <Layers className="w-3.5 h-3.5 text-slate-400" />
                    <span>{tm.eventTitle}</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
                    <Crown className="w-3.5 h-3.5 text-amber-500" />
                    <span className="truncate">{tm.leader_email}</span>
                  </div>
                </div>

                {/* Member Preview */}
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <div className="flex justify-between items-center text-[11px] text-slate-400 font-semibold mb-2">
                    <span>Enrolled Roster: {tm.memberCount} member(s)</span>
                    {tm.members.some((m) => ['pending', 'endorsed'].includes(m.status)) && (
                      <span className="text-[10px] font-bold text-amber-600">
                        {tm.members.filter((m) => ['pending', 'endorsed'].includes(m.status)).length} awaiting approval
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {tm.members.length === 0 ? (
                      <span className="text-[11px] text-slate-400 italic">No members assigned yet</span>
                    ) : (
                      tm.members.map((m) => (
                        <span
                          key={m.id}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${
                            m.is_leader
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {m.full_name} {m.is_leader && '★'}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-5 pt-3 border-t border-slate-100 flex justify-between items-center gap-2">
                <button
                  onClick={() => setActiveTeam(tm)}
                  className="px-3 py-1.5 text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl transition-colors flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Roster Details</span>
                </button>

                <div className="flex items-center gap-1">
                  {tm.status !== 'approved' && (
                    <button
                      onClick={() => handleUpdateStatus(tm.id, 'approved', tm.reference)}
                      className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors border border-emerald-200"
                      title="Approve Team"
                    >
                      <CheckCircle className="w-4 h-4" />
                    </button>
                  )}
                  {tm.status !== 'disqualified' && (
                    <button
                      onClick={() => handleUpdateStatus(tm.id, 'disqualified', tm.reference)}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors border border-rose-200"
                      title="Disqualify Team"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => handleSoftDeleteTeam(tm.id, tm.reference)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition-colors"
                    title="Soft Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <ConfirmationModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        isDestructive={confirmModal.isDestructive}
        onConfirm={confirmModal.action}
        onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}
