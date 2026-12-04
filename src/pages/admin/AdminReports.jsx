import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Building2,
  Download,
  Filter,
  Printer,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import { describeAdminError } from '../../lib/supabase';
import {
  loadReportData,
  buildMasterReport,
  buildCapacityReport,
  buildInstitutionReport,
  buildAmbassadorReport,
  buildFunnelReport,
} from '../../lib/reports';
import ReportMaster from './reports/ReportMaster';
import ReportCapacity from './reports/ReportCapacity';
import ReportInstitutions from './reports/ReportInstitutions';
import ReportAmbassadors from './reports/ReportAmbassadors';
import ReportFunnel from './reports/ReportFunnel';
import { exportCsv } from './reports/reportCsv';

const REPORTS = [
  {
    id: 'master',
    label: 'Registration Master',
    blurb: 'Every registered person with contact, institution, track and status.',
    icon: Users,
    tone: 'text-slate-700 bg-slate-100 border-slate-200',
  },
  {
    id: 'capacity',
    label: 'Capacity & Fill',
    blurb: 'Seats used, remaining, waitlist depth and days left per track.',
    icon: BarChart3,
    tone: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  },
  {
    id: 'institutions',
    label: 'Institution Breakdown',
    blurb: 'Registrations and conversion per university.',
    icon: Building2,
    tone: 'text-sky-700 bg-sky-50 border-sky-200',
  },
  {
    id: 'ambassadors',
    label: 'Ambassador Performance',
    blurb: 'Referred, endorsed, confirmed and conversion per ambassador.',
    icon: Award,
    tone: 'text-violet-700 bg-violet-50 border-violet-200',
  },
  {
    id: 'funnel',
    label: 'Approval Funnel',
    blurb: 'Stage counts, drop-off and average turnaround times.',
    icon: Filter,
    tone: 'text-amber-700 bg-amber-50 border-amber-200',
  },
];

const EMPTY_FILTERS = {
  from: '',
  to: '',
  eventSlug: 'all',
  university: 'all',
  status: 'all',
  entryType: 'all',
};

export default function AdminReports() {
  const [activeReport, setActiveReport] = useState('master');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestRef = useRef(0);

  const load = async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    try {
      setLoading(true);
      setError('');
      const snapshot = await loadReportData(filters);
      // A newer filter may have started while this snapshot was loading.
      if (requestId !== requestRef.current) return;
      setData(snapshot);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('Report load failed:', err);
      setError(describeAdminError(err, 'Could not load report data.'));
      setData(null);
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  // Filter option lists come from the unfiltered snapshot so they do not
  // collapse as soon as a filter is applied.
  const universities = useMemo(() => {
    if (!data) return [];
    const set = new Set();
    data.registrations.forEach((r) => {
      const value = String(r.university || '').trim();
      if (value) set.add(value);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const tracks = useMemo(() => {
    if (!data) return [];
    return data.tracks
      .slice()
      .sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
  }, [data]);

  const report = REPORTS.find((r) => r.id === activeReport) || REPORTS[0];

  const result = useMemo(() => {
    if (!data) return null;
    switch (activeReport) {
      case 'capacity':
        return buildCapacityReport(data);
      case 'institutions':
        return buildInstitutionReport(data);
      case 'ambassadors':
        return buildAmbassadorReport(data);
      case 'funnel':
        return buildFunnelReport(data);
      case 'master':
      default:
        return buildMasterReport(data);
    }
  }, [activeReport, data]);

  const setFilter = (key) => (event) => {
    setFilters((prev) => ({ ...prev, [key]: event.target.value }));
  };

  const clearFilters = () => setFilters(EMPTY_FILTERS);
  const hasFilters = Object.entries(filters).some(
    ([key, value]) => value !== EMPTY_FILTERS[key]
  );

  const handleExport = () => {
    if (!result) return;
    exportCsv(activeReport, result, { filters, tracks });
  };

  const reportProps = { result, filters };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:flex-row md:items-center md:justify-between print:hidden">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-slate-900">
            <BarChart3 className="h-5 w-5 text-slate-700" />
            <span>Reports</span>
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Read-only analysis of registrations, capacity and ambassador activity. Figures reflect
            the snapshot loaded below.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={load}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleExport}
            disabled={!result}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Report picker */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 print:hidden">
        {REPORTS.map(({ id, label, blurb, icon: Icon, tone }) => {
          const active = id === activeReport;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveReport(id)}
              aria-pressed={active}
              className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white shadow-md'
                  : 'border-slate-200 bg-white text-slate-900 shadow-sm hover:border-slate-300'
              }`}
            >
              <span
                className={`grid h-8 w-8 place-items-center rounded-lg border ${
                  active ? 'border-white/20 bg-white/10 text-white' : tone
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-xs font-bold leading-tight">{label}</span>
              <span
                className={`text-[10px] leading-snug ${active ? 'text-white/70' : 'text-slate-500'}`}
              >
                {blurb}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Filters
          </span>
          {hasFilters && (
            <button
              onClick={clearFilters}
              className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-900"
            >
              <X className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              From
            </span>
            <input
              type="date"
              value={filters.from}
              onChange={setFilter('from')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 shadow-sm focus:border-slate-900 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              To
            </span>
            <input
              type="date"
              value={filters.to}
              onChange={setFilter('to')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 shadow-sm focus:border-slate-900 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Track
            </span>
            <select
              value={filters.eventSlug}
              onChange={setFilter('eventSlug')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-slate-900 focus:outline-none"
            >
              <option value="all">All tracks</option>
              {tracks.map((track) => (
                <option key={track.slug} value={track.slug}>
                  {track.title || track.slug}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Institution
            </span>
            <select
              value={filters.university}
              onChange={setFilter('university')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-slate-900 focus:outline-none"
            >
              <option value="all">All institutions</option>
              {universities.map((university) => (
                <option key={university} value={university}>
                  {university}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Status
            </span>
            <select
              value={filters.status}
              onChange={setFilter('status')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-slate-900 focus:outline-none"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="endorsed">Endorsed by ambassador</option>
              <option value="approved">Approved</option>
              <option value="waitlisted">Waitlisted</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Entry
            </span>
            <select
              value={filters.entryType}
              onChange={setFilter('entryType')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-slate-900 focus:outline-none"
            >
              <option value="all">Solo &amp; teams</option>
              <option value="solo">Solo only</option>
              <option value="team">Teams only</option>
            </select>
          </label>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs leading-relaxed text-rose-700 print:hidden">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center shadow-sm">
          <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-slate-400" />
          <span className="text-xs text-slate-400">Building report…</span>
        </div>
      ) : data && result ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:border-0 print:p-0 print:shadow-none">
          {/* Print-only heading */}
          <div className="hidden print:mb-4 print:block">
            <h1 className="text-lg font-bold text-slate-900">{report.label}</h1>
            <p className="text-xs text-slate-500">
              Generated {new Date().toLocaleString()} · CITE 2026 Admin
            </p>
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{report.label}</h3>
              <p className="mt-0.5 text-xs text-slate-500">{report.blurb}</p>
            </div>
            {loading && <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400" />}
          </div>

          {activeReport === 'master' && <ReportMaster {...reportProps} />}
          {activeReport === 'capacity' && <ReportCapacity {...reportProps} />}
          {activeReport === 'institutions' && <ReportInstitutions {...reportProps} />}
          {activeReport === 'ambassadors' && <ReportAmbassadors {...reportProps} />}
          {activeReport === 'funnel' && <ReportFunnel {...reportProps} />}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-xs text-slate-400 shadow-sm">
          No data available. Reports need Supabase to be configured.
        </div>
      )}
    </div>
  );
}
