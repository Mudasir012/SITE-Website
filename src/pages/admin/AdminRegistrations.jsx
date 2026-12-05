import { useState, useEffect, useMemo } from 'react';
import {
  Search,
  Download,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  Eye,
  Trash2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  Award,
} from 'lucide-react';
import { adminService } from '../../lib/supabase';
import { mergeTracks } from '../../lib/tracks';
import { teamRefFromId, personRef } from '../../lib/references';
import PagePanel from '../../components/PagePanel.jsx';
import ConfirmationModal from './ConfirmationModal';

export default function AdminRegistrations({ initialFilterStatus = 'all', onNavigateToReports }) {
  const [registrations, setRegistrations] = useState([]);
  const [ambassadors, setAmbassadors] = useState([]);
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialFilterStatus);
  const [eventFilter, setEventFilter] = useState('all');
  const [universityFilter, setUniversityFilter] = useState('all');
  const [entryFilter, setEntryFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [allUniversities, setAllUniversities] = useState([]);
  const [endorsedCount, setEndorsedCount] = useState(0);
  const [teamRefMap, setTeamRefMap] = useState(() => new Map());

  const [selectedIds, setSelectedIds] = useState([]);
  const [activeParticipant, setActiveParticipant] = useState(null);
  const [activeTeamMembers, setActiveTeamMembers] = useState([]);
  const [internalNote, setInternalNote] = useState('');

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    action: null,
    isDestructive: false,
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [regData, trackRows, ambassadorList, pendingEndorsements, teamRows] = await Promise.all([
        adminService.getRegistrations({
          search,
          status: statusFilter,
          eventSlug: eventFilter,
          university: universityFilter,
          entryType: entryFilter,
          page,
          limit,
          sortBy,
          sortOrder,
        }),
        adminService.getTrackOverrides(),
        adminService.getAmbassadors(),
        adminService.getEndorsedCount().catch(() => 0),
        adminService.getTeamReferences().catch(() => []),
      ]);

      setRegistrations(regData.items);
      setTotalPages(regData.totalPages);
      setTotalCount(regData.total);
      setTracks(mergeTracks(trackRows));
      setAmbassadors(ambassadorList);
      setEndorsedCount(pendingEndorsements);
      // id -> { reference } so team rows can show their T-number.
      setTeamRefMap(new Map(teamRows.map((t) => [t.id, t])));
      setSelectedIds([]);
    } catch (err) {
      console.error('Error fetching registrations from Supabase:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [search, statusFilter, eventFilter, universityFilter, entryFilter, sortBy, sortOrder, page, limit]);

  // Load the full university list once at mount — never re-fetches when filters
  // change, so the dropdown never collapses after selecting an institution.
  useEffect(() => {
    adminService.getRegistrations({ limit: 2000, sortBy: 'university', sortOrder: 'asc' })
      .then(({ items }) => {
        const names = Array.from(
          new Set((items || []).map((r) => String(r.university || '').trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));
        setAllUniversities(names);
      })
      .catch(() => {});
  }, []);

  const handleStatusChange = async (id, status, notes = '') => {
    try {
      // A team decision must move every member, not just the lead's row.
      const target = registrations.find((reg) => reg.id === id);

      if (target?.team_id) {
        await adminService.reviewTeamAsAdmin(target.team_id, status, notes);
      } else {
        await adminService.updateRegistrationStatus(id, status, notes);
      }

      await loadData();
      if (activeParticipant && activeParticipant.id === id) {
        setActiveParticipant(prev => ({ ...prev, status }));
      }
    } catch (err) {
      console.error('Error updating registration:', err);
      alert(err?.message || 'Unable to update this registration. Please try again.');
    }
  };

  const triggerBulkAction = (actionStatus) => {
    if (!selectedIds.length) return;
    setConfirmModal({
      isOpen: true,
      title: `Bulk ${actionStatus.toUpperCase()} Registrations`,
      message: `Set the status of ${selectedIds.length} registration(s) to "${actionStatus}"?`,
      isDestructive: actionStatus === 'rejected',
      action: async () => {
        await adminService.bulkUpdateRegistrations(selectedIds, actionStatus);
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        loadData();
      },
    });
  };

  const handleSoftDelete = (id, name) => {
    setConfirmModal({
      isOpen: true,
      title: 'Move Registration to Trash',
      message: `Are you sure you want to soft-delete the registration for "${name}"? You can restore it anytime from Safety & Trash.`,
      isDestructive: true,
      action: async () => {
        await adminService.softDeleteRegistration(id);
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        if (activeParticipant) setActiveParticipant(null);
        loadData();
      },
    });
  };

  // Exporting now lives in Admin ? Reports ? Registration Master, which is the
  // single source of truth for roster exports.
  const openReports = () => onNavigateToReports?.();

  const toggleSelectAll = () => {
    if (selectedIds.length === visibleRows.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleRows.map(r => r.id));
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const getEventTitle = (reg) => {
    if (!reg) return 'Track Event';
    const track = tracks.find(t => t.slug === reg.event_slug);
    return track ? track.name : (reg.event_name || reg.event_slug || 'Track Event');
  };

  const getReviewerName = (reg) => {
    if (!reg?.ambassador_reviewed_by) return '';
    const amb = ambassadors.find(a => a.id === reg.ambassador_reviewed_by);
    return amb?.full_name || amb?.referral_code || '';
  };

  // Server handles all filtering. Only hide non-leader team members from the
  // table (they appear in the detail panel) — this is display-only, not filtering.
  const visibleRows = useMemo(() => {
    return registrations.filter((reg) => !reg.team_id || reg.is_leader);
  }, [registrations]);

  // Member rows for a selected team, used by the detail modal.
  const teamMembers = activeTeamMembers;

  const openParticipant = async (reg) => {
    setActiveParticipant(reg);
    setInternalNote(reg.notes || '');
    setActiveTeamMembers([]);

    if (reg.team_id) {
      try {
        setActiveTeamMembers(await adminService.getTeamMembers(reg.team_id));
      } catch (err) {
        console.warn('Could not load team roster:', err);
      }
    }
  };

  const universityOptions = allUniversities;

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
            <Clock className="w-3.5 h-3.5 text-amber-600" /> Pending
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
            <XCircle className="w-3.5 h-3.5 text-rose-600" /> Rejected
          </span>
        );
      case 'waitlisted':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
            <AlertTriangle className="w-3.5 h-3.5 text-indigo-600" /> Waitlisted
          </span>
        );
      default:
        return <span className="text-xs text-slate-500 font-medium">{status}</span>;
    }
  };

  // ── Detail view (page-in-page, replaces the old modal) ──
  if (activeParticipant) {
    // Both pending and endorsed entries still need an admin decision.
    const canDecide = ['pending', 'endorsed'].includes(activeParticipant.status);
    const isTeamEntry = Boolean(activeParticipant.team_id);
    const teamReference = isTeamEntry
      ? teamRefFromId(teamRefMap, activeParticipant.team_id)
      : null;
    const participantReference = personRef(activeParticipant);

    return (
      <PagePanel
        onBack={() => setActiveParticipant(null)}
        backLabel="Back to registrations"
        breadcrumb={[
          { label: 'Registrations', onClick: () => setActiveParticipant(null) },
          { label: teamReference || activeParticipant.full_name },
        ]}
        meta={
          teamReference
            ? `Team ${teamReference} · participant ${participantReference}`
            : `Participant ${participantReference}`
        }
        title={teamReference || activeParticipant.full_name}
        subtitle={
          isTeamEntry
            ? `Led by ${activeParticipant.full_name} · ${getEventTitle(activeParticipant)} · ${teamMembers.length} members`
            : `${getEventTitle(activeParticipant)} · solo entry`
        }
        actions={getStatusBadge(activeParticipant.status)}
      >
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Details */}
          <div className="lg:col-span-2 space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Contact & identity
              </h2>
              <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {[
                  ['Email', activeParticipant.user_email, true],
                  ['Phone', activeParticipant.phone, true],
                  ['CNIC', activeParticipant.cnic || '—', true],
                  ['Institution', activeParticipant.university || '—'],
                  ['Roll number', activeParticipant.roll_number || '—', true],
                  ['Referral code', activeParticipant.referral_code || 'None', true],
                ].map(([label, value, mono]) => (
                  <div key={label}>
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {label}
                    </dt>
                    <dd
                      className={`mt-0.5 text-sm text-slate-900 ${
                        mono ? 'font-mono text-xs' : 'font-semibold'
                      }`}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {isTeamEntry ? `Team roster (${teamMembers.length})` : 'Entry'}
              </h2>

              {isTeamEntry ? (
                <ul className="mt-4 divide-y divide-slate-100">
                  {teamMembers.map((member) => (
                    <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">
                          {member.full_name}
                          {member.is_leader && (
                            <span className="ml-2 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-700">
                              Lead
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {member.user_email} · {member.phone}
                        </p>
                      </div>
                      <span
                        className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          member.status === 'approved'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : member.status === 'rejected'
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : 'border-amber-200 bg-amber-50 text-amber-700'
                        }`}
                      >
                        {member.status}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm leading-relaxed text-slate-500">
                  This is an individual entry — one participant, one seat.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <label
                htmlFor="admin-verification-notes"
                className="block text-xs font-bold uppercase tracking-wider text-slate-400"
              >
                Verification notes
              </label>
              <textarea
                id="admin-verification-notes"
                rows={4}
                value={internalNote}
                onChange={(e) => setInternalNote(e.target.value)}
                placeholder="Add verification remarks, eligibility checks, or interview notes…"
                className="mt-3 w-full rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-900 placeholder-slate-400 shadow-sm transition-all focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          {/* Decisions */}
          <aside className="space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Decision
              </h2>
              <div className="mt-3 space-y-1 text-xs text-slate-500">
                <p>
                  <span className="font-bold text-slate-700">
                    {activeParticipant.status === 'endorsed' ? 'Endorsed by:' : 'Reviewed by:'}
                  </span>{' '}
                  {activeParticipant.ambassador_reviewed_by
                    ? `Ambassador${getReviewerName(activeParticipant) ? ` · ${getReviewerName(activeParticipant)}` : ''}`
                    : canDecide
                      ? 'Pending review'
                      : 'Admin committee'}
                </p>
                {activeParticipant.status === 'endorsed' && (
                  <p className="font-semibold text-sky-700">
                    Awaiting your confirmation — not yet counted as a participant.
                  </p>
                )}
                {activeParticipant.ambassador_reviewed_at && (
                  <p>
                    <span className="font-bold text-slate-700">Reviewed at:</span>{' '}
                    {new Date(activeParticipant.ambassador_reviewed_at).toLocaleString()}
                  </p>
                )}
              </div>

              {canDecide ? (
                <div className="mt-4 space-y-2">
                  <button
                    onClick={() => handleStatusChange(activeParticipant.id, 'approved', internalNote)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
                  >
                    <CheckCircle className="h-4 w-4" />
                    Approve {isTeamEntry ? 'team' : 'participant'}
                  </button>
                  <button
                    onClick={() => handleStatusChange(activeParticipant.id, 'waitlisted', internalNote)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-indigo-700"
                  >
                    <AlertTriangle className="h-4 w-4" />
                    Move to waitlist
                  </button>
                  <button
                    onClick={() => handleStatusChange(activeParticipant.id, 'rejected', internalNote)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-rose-700"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject {isTeamEntry ? 'team' : 'participant'}
                  </button>
                </div>
              ) : (
                <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                  This entry is already{' '}
                  <strong className="text-slate-900">{activeParticipant.status}</strong>. Use the
                  row actions in the list to change it.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Housekeeping
              </h2>
              <button
                onClick={() => handleSoftDelete(activeParticipant.id, activeParticipant.full_name)}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Move to trash
              </button>
              <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
                Trashed entries can be restored from Safety &amp; Trash.
              </p>
            </div>
          </aside>
        </div>
      </PagePanel>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <span>Registrations Management</span>
              <span className="text-xs font-mono font-bold bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-full border border-slate-200">
                {totalCount} Total
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Filter applicants, inspect details, approve or waitlist participants, and export verified rosters.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={openReports}
              className="px-3.5 py-2 text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl transition-all flex items-center gap-1.5 shadow-sm"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Export via Reports</span>
            </button>
            <button
              onClick={loadData}
              className="p-2 text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors shadow-sm"
              title="Refresh Records"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search name, email, team ID (T-001), participant ID (P-001)…"
              title="Team and participant reference numbers are searchable"
              className="w-full bg-white border border-slate-200 rounded-xl py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 shadow-sm transition-all"
            />
          </div>

          <div>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-700 focus:outline-none focus:border-slate-900 shadow-sm font-medium"
            >
              <option value="all">All Application Statuses</option>
              <option value="pending">Pending Review</option>
              <option value="endorsed">
                Endorsed by ambassador{endorsedCount > 0 ? ` (${endorsedCount})` : ''}
              </option>
              <option value="approved">Approved</option>
              <option value="waitlisted">Waitlisted</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div>
            <select
              value={eventFilter}
              onChange={(e) => { setEventFilter(e.target.value); setPage(1); }}
              className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-700 focus:outline-none focus:border-slate-900 shadow-sm font-medium"
            >
              <option value="all">All Events & Competitions</option>
              {tracks.map((track) => (
                <option key={track.slug} value={track.slug}>{track.name}</option>
              ))}
            </select>
          </div>

          <div>
            <select
              value={universityFilter}
              onChange={(e) => { setUniversityFilter(e.target.value); setPage(1); }}
              className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-700 focus:outline-none focus:border-slate-900 shadow-sm font-medium"
            >
              <option value="all">All Institutions</option>
              {universityOptions.map((university) => (
                <option key={university} value={university}>{university}</option>
              ))}
            </select>
          </div>

          <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {[
              { value: 'all', label: 'All' },
              { value: 'solo', label: 'Solo' },
              { value: 'team', label: 'Teams' },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => { setEntryFilter(option.value); setPage(1); }}
                aria-pressed={entryFilter === option.value}
                className={`flex-1 rounded-lg px-2 py-1.5 font-bold transition-colors ${
                  entryFilter === option.value
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div>
            <select
              value={`${sortBy}-${sortOrder}`}
              onChange={(e) => {
                const [sb, so] = e.target.value.split('-');
                setSortBy(sb);
                setSortOrder(so);
              }}
              className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-700 focus:outline-none focus:border-slate-900 shadow-sm font-medium"
            >
              <option value="created_at-desc">Registered: Newest First</option>
              <option value="created_at-asc">Registered: Oldest First</option>
              <option value="full_name-asc">Name: A to Z</option>
              <option value="university-asc">University: A to Z</option>
              <option value="status-asc">Status</option>
            </select>
          </div>
        </div>

        {/* Bulk Action Strip */}
        {selectedIds.length > 0 && (
          <div className="bg-slate-900 text-white rounded-xl px-4 py-2.5 flex items-center justify-between animate-fadeIn text-xs shadow-md">
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <UserCheck className="w-4 h-4" />
              <span>{selectedIds.length} item(s) selected</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => triggerBulkAction('approved')}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition-colors flex items-center gap-1 shadow-sm"
              >
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Bulk Approve</span>
              </button>
              <button
                onClick={() => triggerBulkAction('waitlisted')}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition-colors flex items-center gap-1 shadow-sm"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Bulk Waitlist</span>
              </button>
              <button
                onClick={() => triggerBulkAction('rejected')}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition-colors flex items-center gap-1 shadow-sm"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Bulk Reject</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                <th className="py-3.5 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={visibleRows.length > 0 && selectedIds.length === visibleRows.length}
                    onChange={toggleSelectAll}
                    className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                </th>
                <th className="py-3.5 px-4">Participant</th>
                <th className="py-3.5 px-4">Institution & Roll</th>
                <th className="py-3.5 px-4">Track Event</th>
                <th className="py-3.5 px-4">Role / Team</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <div className="inline-flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-slate-500" />
                      <span>Loading records…</span>
                    </div>
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No registrations found.
                  </td>
                </tr>
              ) : (
                visibleRows.map((reg) => {
                  const isSelected = selectedIds.includes(reg.id);
                  return (
                    <tr
                      key={reg.id}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        isSelected ? 'bg-slate-100/70' : ''
                      }`}
                    >
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(reg.id)}
                          className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">
                          {reg.team_id ? teamRefFromId(teamRefMap, reg.team_id) : reg.full_name}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {reg.team_id ? `${reg.full_name} (lead)` : reg.user_email}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-slate-700 font-medium">{reg.university || '—'}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{reg.roll_number || '—'}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-slate-800 font-medium line-clamp-1 max-w-xs">
                          {getEventTitle(reg)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          {reg.team_id ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-50 text-blue-700 font-bold border border-blue-200">
                              Team
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-600 font-bold border border-slate-200">
                              Solo
                            </span>
                          )}
                          {reg.is_leader && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-100 text-amber-800 font-bold border border-amber-200">
                              Lead
                            </span>
                          )}
                          <span className="text-slate-500 text-[11px]">
                            {reg.team_id
                              ? `${registrations.filter((m) => m.team_id === reg.team_id).length} members`
                              : 'Individual'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-1">
                          {getStatusBadge(reg.status)}
                          {reg.ambassador_reviewed_by && (
                            <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                              <Award className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="truncate max-w-[140px]">
                                Ambassador{getReviewerName(reg) ? `: ${getReviewerName(reg)}` : ''}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openParticipant(reg)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors shadow-sm"
                            title="View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {reg.status !== 'approved' && (
                            <button
                              onClick={() => handleStatusChange(reg.id, 'approved')}
                              className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition-colors border border-emerald-200"
                              title="Approve"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {reg.status !== 'rejected' && (
                            <button
                              onClick={() => handleStatusChange(reg.id, 'rejected')}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 transition-colors border border-rose-200"
                              title="Reject"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => handleSoftDelete(reg.id, reg.full_name)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition-colors"
                            title="Move to Trash"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Strip */}
        <div className="bg-slate-50 border-t border-slate-200 px-4 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-500">
            <span>Rows per page:</span>
            <select
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
              className="bg-white border border-slate-200 text-slate-700 rounded-lg px-2 py-1 text-xs font-medium"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
              <option value={300}>300</option>
            </select>
            <span>of {totalCount} records</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-medium">
              Page {page} of {totalPages}
            </span>
            <div className="inline-flex rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <button
                disabled={page <= 1}
                onClick={() => setPage(1)}
                className="px-2 py-1.5 hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:pointer-events-none transition-colors text-[11px] font-bold"
                title="First page"
              >
                «
              </button>
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="p-1.5 hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:pointer-events-none transition-colors border-l border-slate-200"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className="p-1.5 hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:pointer-events-none transition-colors border-l border-slate-200"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(totalPages)}
                className="px-2 py-1.5 hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:pointer-events-none transition-colors border-l border-slate-200 text-[11px] font-bold"
                title="Last page"
              >
                »
              </button>
            </div>
          </div>
        </div>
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
