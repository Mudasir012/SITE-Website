import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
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
  X,
} from 'lucide-react';
import { adminService, describeAdminError } from '../../lib/supabase';
import { mergeTracks } from '../../lib/tracks';
import { personRef } from '../../lib/references';
import PagePanel from '../../components/PagePanel.jsx';
import ConfirmationModal from './ConfirmationModal';

/** Page numbers with first/last and ellipses, capped to a compact strip. */
function buildPageNumbers(current, total) {
  if (total <= 1) return [1];

  const pages = [];
  const start = Math.max(1, current - 2);
  const end = Math.min(total, current + 2);

  if (start > 1) {
    pages.push(1);
    if (start > 2) pages.push('start-ellipsis');
  }

  for (let page = start; page <= end; page += 1) pages.push(page);

  if (end < total) {
    if (end < total - 1) pages.push('end-ellipsis');
    pages.push(total);
  }

  return pages;
}

/** Pulses a handful of placeholder rows while the first page loads. */
function TableLoadingRows({ rows = 8, cols = 7 }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <tr key={`loading-${rowIndex}`} className="animate-pulse">
          {Array.from({ length: cols }).map((__, colIndex) => (
            <td key={colIndex} className="px-4 py-4">
              <div
                className={`h-3 rounded bg-slate-200 ${
                  colIndex === 0
                    ? 'w-4'
                    : colIndex === 1
                      ? 'w-32'
                      : colIndex === 6
                        ? 'ml-auto w-16'
                        : 'w-full'
                }`}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export default function AdminRegistrations({ initialFilterStatus = 'all', onNavigateToReports }) {
  const [registrations, setRegistrations] = useState([]);
  const [facets, setFacets] = useState({ universities: [], counts: {}, totalEntries: 0 });
  const [ambassadors, setAmbassadors] = useState([]);
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchInput, setSearchInput] = useState('');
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
  const [totalParticipants, setTotalParticipants] = useState(0);
  const [endorsedCount, setEndorsedCount] = useState(0);
  const [teamRefMap, setTeamRefMap] = useState(() => new Map());

  const [selectedIds, setSelectedIds] = useState([]);
  const [activeParticipant, setActiveParticipant] = useState(null);
  const [activeTeamMembers, setActiveTeamMembers] = useState([]);
  const [teamMembersLoading, setTeamMembersLoading] = useState(false);
  const [internalNote, setInternalNote] = useState('');

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    action: null,
    isDestructive: false,
  });

  const [toast, setToast] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [actionPendingId, setActionPendingId] = useState(null);
  const requestRef = useRef(0);
  const silentRefreshRef = useRef(0);

  const refreshFacets = useCallback(async () => {
    try {
      const [trackRows, facetData, ambassadorList, pendingEndorsements, teamRows] = await Promise.all([
        adminService.getTrackOverrides(),
        adminService.getRegistrationFacets(),
        adminService.getAmbassadors(),
        adminService.getEndorsedCount().catch(() => 0),
        adminService.getTeamReferences().catch(() => []),
      ]);

      setTracks(mergeTracks(trackRows));
      setFacets(facetData);
      setAmbassadors(ambassadorList);
      setEndorsedCount(pendingEndorsements);
      // id -> { reference } so team rows can show their T-number.
      setTeamRefMap(new Map(teamRows.map((t) => [t.id, t])));
    } catch (err) {
      console.warn('Could not refresh registration lookups:', err);
    }
  }, []);

  const loadRegistrations = useCallback(async ({ silent = false } = {}) => {
    const requestId = ++silentRefreshRef.current;
    if (silent) setRefreshing(true);
    else setLoading(true);

    try {
      const data = await adminService.getRegistrations({
        search,
        status: statusFilter,
        eventSlug: eventFilter,
        university: universityFilter,
        entry: entryFilter,
        page,
        limit,
        sortBy,
        sortOrder,
      });

      // A newer request started while this one was in flight.
      if (requestId !== silentRefreshRef.current) return;

      // If the current page fell past the end after a filter change, clamp it.
      // Guard: only clamp when there are actual pages (totalPages >= 1).
      if (data.totalPages >= 1 && data.totalPages < page) {
        setPage(data.totalPages);
        return;
      }

      setRegistrations(
        data.items.map((r) => {
          const team = r.team_id ? teamRefMap.get(r.team_id) : null;
          return {
            ...r,
            teamReference: r.team_reference || team?.reference || '',
            teamMemberCount:
              r.team_member_count ?? (r.team_id ? team?.member_count || 1 : 1),
            ambassadorName: r.reviewer_name || r.reviewer_referral || '',
          };
        })
      );
      setTotalPages(data.totalPages);
      setTotalCount(data.total);
      setTotalParticipants(data.totalParticipants ?? data.total);
      setSelectedIds([]);
      setLoadError('');
    } catch (err) {
      if (requestId === silentRefreshRef.current) {
        console.error('Error fetching registrations from Supabase:', err);
        const message = describeAdminError(err, 'Could not load registrations. Please try again.');
        setLoadError(message);
        setToast({ type: 'error', message });
      }
    } finally {
      if (requestId === silentRefreshRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [search, statusFilter, eventFilter, universityFilter, entryFilter, sortBy, sortOrder, page, limit]);

  // Static lookups: loaded once, not on every page or filter change.
  useEffect(() => {
    void refreshFacets();
  }, [refreshFacets]);

  // Keep the status filter in sync when the portal deep-links to a status.
  useEffect(() => {
    setStatusFilter(initialFilterStatus);
    setPage(1);
  }, [initialFilterStatus]);

  // Wait for typing to settle before querying.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);

    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    loadRegistrations();
  }, [loadRegistrations]);

  const handleStatusChange = async (id, status, notes = '') => {
    // The detail view keeps its own copy, so fall back to it when a background
    // reload has filtered the row out of the current page.
    const target =
      registrations.find((reg) => reg.id === id) ||
      (activeParticipant && activeParticipant.id === id ? activeParticipant : null);
    if (!target) {
      setToast({
        type: 'warning',
        message: 'This entry is no longer in the current view. Refresh the list and try again.',
      });
      return;
    }

    setActionPendingId(id);

    try {
      // A team decision must move every member, not just the lead's row.
      const result = target.team_id
        ? await adminService.reviewTeamAsAdmin(target.team_id, status, notes)
        : await adminService.updateRegistrationStatus(id, status, notes);

      const finalStatus = result?.status || status;

      // Optimistically update every row for this entry (team rows share team_id).
      setRegistrations((prev) =>
        prev.map((reg) => {
          const sameEntry = target.team_id ? reg.team_id === target.team_id : reg.id === id;
          return sameEntry ? { ...reg, status: finalStatus } : reg;
        })
      );

      setActiveParticipant((prev) => {
        if (!prev) return prev;
        const sameEntry = target.team_id ? prev.team_id === target.team_id : prev.id === id;
        return sameEntry ? { ...prev, status: finalStatus } : prev;
      });

      setActiveTeamMembers((prev) => prev.map((member) => ({ ...member, status: finalStatus })));

      setToast({
        type: result?.auto_waitlisted ? 'warning' : 'success',
        message: result?.auto_waitlisted
          ? `Approved, but auto-waitlisted because ${getEventTitle(target)} is at capacity.`
          : `${target.team_id ? 'Team' : 'Registration'} marked ${finalStatus}.${
              finalStatus === 'approved' ? ' Confirmation email is being sent.' : ''
            }`,
      });

      // Reconcile with the server in the background without blocking the row.
      void refreshFacets();
      void loadRegistrations({ silent: true });
    } catch (err) {
      console.error('Error updating registration:', err);
      setToast({
        type: 'error',
        message: describeAdminError(err, 'Unable to update this registration. Please try again.'),
      });
    } finally {
      setActionPendingId(null);
    }
  };

  const triggerBulkAction = (actionStatus) => {
    if (!selectedIds.length) return;
    const selectedCount = selectedIds.length;
    setConfirmModal({
      isOpen: true,
      title: `Bulk ${actionStatus.toUpperCase()} Registrations`,
      message: `Set the status of ${selectedCount} selected entr${selectedCount === 1 ? 'y' : 'ies'} to "${actionStatus}"? Team selections update every member.`,
      isDestructive: actionStatus === 'rejected',
      action: async () => {
        try {
          const result = await adminService.bulkUpdateRegistrations(selectedIds, actionStatus);
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
          setSelectedIds([]);
          setToast({
            type: actionStatus === 'rejected' ? 'warning' : 'success',
            message: `Bulk action applied to ${result?.teams || 0} team(s) and ${result?.solos || 0} solo entr${result?.solos === 1 ? 'y' : 'ies'}.`,
          });
          void refreshFacets();
          void loadRegistrations({ silent: true });
        } catch (err) {
          console.error('Error updating registrations:', err);
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
          setToast({
            type: 'error',
            message: describeAdminError(err, 'Bulk update failed. Please try again.'),
          });
        }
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
        try {
          await adminService.softDeleteRegistration(id);
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
          setRegistrations((prev) => prev.filter((reg) => reg.id !== id));
          if (activeParticipant) setActiveParticipant(null);
          setToast({ type: 'success', message: 'Registration moved to trash.' });
          void refreshFacets();
          void loadRegistrations({ silent: true });
        } catch (err) {
          console.error('Error deleting registration:', err);
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
          setToast({
            type: 'error',
            message: describeAdminError(err, 'Could not move this registration to trash.'),
          });
        }
      },
    });
  };

  // Exporting now lives in Admin ? Reports ? Registration Master, which is the
  // single source of truth for roster exports.
  const openReports = () => onNavigateToReports?.();

  const toggleSelectAll = () => {
    if (selectedIds.length === registrations.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(registrations.map((r) => r.id));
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

  const getReviewerName = (reg) =>
    reg?.reviewer_name || reg?.reviewer_referral || reg?.ambassadorName || '';

  // The list RPC already returns exactly one row per entry (solo or team lead),
  // so the table must not filter again — doing so made a 50-row page show fewer.
  const visibleRows = registrations;

  const pageNumbers = useMemo(() => buildPageNumbers(page, totalPages), [page, totalPages]);
  const isFetching = loading || refreshing;

  // Member rows for a selected team, used by the detail modal.
  const teamMembers = activeTeamMembers;

  const openParticipant = async (reg) => {
    setActiveParticipant(reg);
    setInternalNote(reg.notes || '');
    setActiveTeamMembers([]);

    if (reg.team_id) {
      setTeamMembersLoading(true);
      try {
        setActiveTeamMembers(await adminService.getTeamMembers(reg.team_id));
      } catch (err) {
        console.warn('Could not load team roster:', err);
      } finally {
        setTeamMembersLoading(false);
      }
    }
  };

  const universityOptions = useMemo(
    () =>
      (facets.universities || [])
        .map((item) => (typeof item === 'string' ? item : item.name))
        .filter(Boolean),
    [facets.universities]
  );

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
    const isBusy = actionPendingId === activeParticipant.id;
    const isTeamEntry = Boolean(activeParticipant.team_id);
    const teamReference = isTeamEntry
      ? activeParticipant.team_reference || 'Team'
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
            ? `Led by ${activeParticipant.full_name} · ${getEventTitle(activeParticipant)} · ${
                teamMembers.length || activeParticipant.team_member_count || 0
              } members`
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

            {activeParticipant.vehicle_details &&
              typeof activeParticipant.vehicle_details === 'object' && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Vehicle details
                  </h2>
                  <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {[
                      ['Model', activeParticipant.vehicle_details.model],
                      ['Registration', activeParticipant.vehicle_details.registrationNumber, true],
                      ['Type', activeParticipant.vehicle_details.category],
                      ['Colour', activeParticipant.vehicle_details.color],
                      ['Year', activeParticipant.vehicle_details.year],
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
                          {value || '—'}
                        </dd>
                      </div>
                    ))}
                    {activeParticipant.vehicle_details.modifications && (
                      <div className="sm:col-span-2">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Modifications / details
                        </dt>
                        <dd className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                          {activeParticipant.vehicle_details.modifications}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {isTeamEntry
                  ? `Team roster (${teamMembers.length || activeParticipant.team_member_count || 0})`
                  : 'Entry'}
              </h2>

              {isTeamEntry ? (
                teamMembersLoading ? (
                  <div className="mt-4 space-y-3" aria-busy="true" aria-label="Loading team roster">
                    {Array.from({ length: 3 }).map((_, index) => (
                      <div key={index} className="flex items-center justify-between gap-3 animate-pulse">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="h-3 w-32 rounded bg-slate-200" />
                          <div className="h-2.5 w-48 rounded bg-slate-100" />
                        </div>
                        <div className="h-5 w-16 rounded bg-slate-100" />
                      </div>
                    ))}
                  </div>
                ) : (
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
              )) : (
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
                    disabled={isBusy}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:pointer-events-none disabled:opacity-50"
                  >
                    {isBusy ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle className="h-4 w-4" />
                    )}
                    Approve {isTeamEntry ? 'team' : 'participant'}
                  </button>
                  <button
                    onClick={() => handleStatusChange(activeParticipant.id, 'waitlisted', internalNote)}
                    disabled={isBusy}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:pointer-events-none disabled:opacity-50"
                  >
                    {isBusy ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <AlertTriangle className="h-4 w-4" />
                    )}
                    Move to waitlist
                  </button>
                  <button
                    onClick={() => handleStatusChange(activeParticipant.id, 'rejected', internalNote)}
                    disabled={isBusy}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-rose-700 disabled:pointer-events-none disabled:opacity-50"
                  >
                    {isBusy ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <XCircle className="h-4 w-4" />
                    )}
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
                disabled={isBusy}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100 disabled:pointer-events-none disabled:opacity-50"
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
                {totalCount} {totalCount === 1 ? 'Entry' : 'Entries'}
              </span>
              {totalParticipants > totalCount && (
                <span className="text-xs font-mono font-bold bg-sky-50 text-sky-700 px-2.5 py-0.5 rounded-full border border-sky-200">
                  {totalParticipants} Participants
                </span>
              )}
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
              onClick={() => {
                void loadRegistrations({ silent: true });
                void refreshFacets();
              }}
              className="p-2 text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors shadow-sm"
              title="Refresh Records"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, email, team ID (T-001), participant ID (P-001)…"
              title="Team and participant reference numbers are searchable"
              className="w-full bg-white border border-slate-200 rounded-xl py-2 pl-9 pr-8 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 shadow-sm transition-all"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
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
                setPage(1);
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
              <span>
                {selectedIds.length} {selectedIds.length === 1 ? 'entry' : 'entries'} selected
              </span>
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
      <div
        className="relative bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden"
        aria-busy={isFetching}
      >
        <span className="sr-only" role="status" aria-live="polite">
          {isFetching ? 'Updating registrations…' : ''}
        </span>
        {isFetching && (
          <div className="absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden bg-slate-100">
            <div className="h-full w-1/3 animate-admin-progress rounded-full bg-cite-blue" />
          </div>
        )}
        <div className="relative overflow-x-auto">
          {isFetching && registrations.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-start justify-center bg-white/45 backdrop-blur-[1px]">
              <div className="mt-20 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 shadow-lg">
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-cite-blue" />
                Updating records…
              </div>
            </div>
          )}
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                <th className="py-3.5 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={registrations.length > 0 && selectedIds.length === registrations.length}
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
              {isFetching && registrations.length === 0 ? (
                <TableLoadingRows rows={Math.min(Math.max(limit, 6), 10)} cols={7} />
              ) : loadError ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <p className="text-sm font-semibold text-rose-700">{loadError}</p>
                    <button
                      type="button"
                      onClick={() => loadRegistrations()}
                      className="mt-3 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      Try again
                    </button>
                  </td>
                </tr>
              ) : registrations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No registrations found.
                  </td>
                </tr>
              ) : (
                visibleRows.map((reg) => {
                  const isSelected = selectedIds.includes(reg.id);
                  const isBusy = actionPendingId === reg.id;
                  return (
                    <tr
                      key={reg.id}
                      className={`transition-all hover:bg-slate-50/70 ${
                        isSelected ? 'bg-slate-100/70' : ''
                      } ${isBusy ? 'opacity-60' : ''}`}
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
                          {reg.team_id
                            ? reg.teamReference || `Team`
                            : reg.full_name}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {reg.team_id
                            ? `${reg.full_name} (lead)`
                            : reg.user_email}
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
                              ? `${reg.teamMemberCount || 1} member${(reg.teamMemberCount || 1) === 1 ? '' : 's'}`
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
                              disabled={isBusy}
                              className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition-colors border border-emerald-200 disabled:opacity-40"
                              title="Approve"
                            >
                              {isBusy ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          {reg.status !== 'rejected' && (
                            <button
                              onClick={() => handleStatusChange(reg.id, 'rejected')}
                              disabled={isBusy}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 transition-colors border border-rose-200 disabled:opacity-40"
                              title="Reject"
                            >
                              {isBusy ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => handleSoftDelete(reg.id, reg.full_name)}
                            disabled={isBusy}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition-colors disabled:opacity-40"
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
          <div className="flex flex-wrap items-center gap-2 text-slate-500">
            <span>Rows per page:</span>
            <select
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
              disabled={isFetching}
              className="bg-white border border-slate-200 text-slate-700 rounded-lg px-2 py-1 text-xs font-medium disabled:opacity-60"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
            </select>
            <span>
              {totalCount === 0
                ? '0 entries'
                : `Showing ${(page - 1) * limit + 1}–${Math.min(page * limit, totalCount)} of ${totalCount} entries`}
              {totalParticipants > totalCount ? ` · ${totalParticipants} participants` : ''}
              {isFetching ? ' · Updating…' : ''}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-medium">
              Page {page} of {totalPages}
            </span>
            <div className="inline-flex overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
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
                <ChevronLeft className="h-4 w-4" />
              </button>

              {pageNumbers.map((pageNumber) =>
                typeof pageNumber === 'number' ? (
                  <button
                    key={pageNumber}
                    onClick={() => setPage(pageNumber)}
                    aria-current={pageNumber === page ? 'page' : undefined}
                    className={`min-w-[2rem] border-l border-slate-200 px-2 py-1.5 text-xs font-semibold transition-colors ${
                      pageNumber === page
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {pageNumber}
                  </button>
                ) : (
                  <span
                    key={pageNumber}
                    className="border-l border-slate-200 px-2 py-1.5 text-xs text-slate-400"
                  >
                    …
                  </span>
                )
              )}

              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="border-l border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-100 disabled:pointer-events-none disabled:opacity-30"
                aria-label="Next page"
              >
                <ChevronRight className="h-4 w-4" />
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

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-2 rounded-xl border px-4 py-3 text-xs font-semibold shadow-lg ${
            toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : toast.type === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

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
