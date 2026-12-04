import { useEffect, useState } from 'react';
import {
  Users,
  Award,
  Clock,
  CheckCircle,
  XCircle,
  BarChart3,
  AlertTriangle,
  ArrowUpRight,
  Send,
  Layers,
  Activity,
} from 'lucide-react';
import { adminService } from '../../lib/supabase';
import { AdminButton, AdminPageHeader, ErrorState, Skeleton, StatCard } from './ui/AdminUI';

const ACTION_LABELS = {
  ADMIN_LOGIN: 'Signed in',
  ADMIN_LOGOUT: 'Signed out',
  UPDATE_REGISTRATION_STATUS: 'Updated a registration',
  APPROVE_REGISTRATION: 'Approved an entry',
  REJECT_REGISTRATION: 'Rejected an entry',
  BULK_UPDATE_REGISTRATIONS: 'Bulk-updated registrations',
  SOFT_DELETE_REGISTRATION: 'Moved a registration to trash',
  RESTORE_REGISTRATION: 'Restored a registration',
  UPDATE_TEAM_STATUS: 'Updated a team',
  AMBASSADOR_REVIEW_TEAM: 'Reviewed a team',
  AMBASSADOR_REVIEW_REFERRAL: 'Reviewed a referral',
  SEND_ANNOUNCEMENT: 'Sent an announcement',
  SEND_TEST_EMAIL: 'Sent a test email',
  REMOVE_ADMIN: 'Revoked admin access',
  INVITE_ADMIN: 'Invited an admin',
  UPDATE_TRACK: 'Updated a track',
  UPDATE_SETTINGS: 'Changed site settings',
};

function humanizeAction(action) {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const words = String(action || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Action';
}

function summarizeDetails(details) {
  if (!details || typeof details !== 'object') return '';
  const order = ['newStatus', 'status', 'decision', 'subject', 'count', 'email', 'team', 'event'];
  for (const key of order) {
    const value = details[key];
    if (value !== undefined && value !== null && value !== '') {
      return `${key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase()}: ${value}`;
    }
  }
  return '';
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="mt-2 h-3 w-72" />
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-7 w-12" />
            <Skeleton className="mt-2 h-3 w-24" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="mt-6 h-40 w-full" />
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="mt-6 h-40 w-full" />
        </div>
      </div>
    </div>
  );
}

export default function AdminDashboard({ onNavigateTab }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadStats = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await adminService.getDashboardStats();
      setData(res);
    } catch (err) {
      console.error('Dashboard load failed:', err);
      setError(err?.message || 'The dashboard could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  if (loading) return <DashboardSkeleton />;

  if (error || !data) {
    return (
      <ErrorState
        title="Couldn't load the dashboard"
        message={error || 'The dashboard returned no data.'}
        onRetry={loadStats}
      />
    );
  }

  const { counts, trend, eventCapacities, recentActivity } = data;
  const maxTrend = Math.max(...(trend?.map((item) => item.count) || [1]), 5);

  const kpis = [
    { label: 'Total', value: counts.total, hint: 'All entries', icon: Users, tone: 'slate' },
    { label: 'Pending', value: counts.pending, hint: 'Needs verification', icon: Clock, tone: 'amber' },
    { label: 'Endorsed', value: counts.endorsed, hint: 'Awaiting approval', icon: Award, tone: 'sky' },
    { label: 'Approved', value: counts.approved, hint: 'Seats confirmed', icon: CheckCircle, tone: 'emerald' },
    { label: 'Rejected', value: counts.rejected, hint: 'Not eligible', icon: XCircle, tone: 'rose' },
    { label: 'Waitlist', value: counts.waitlisted, hint: 'Capacity buffer', icon: AlertTriangle, tone: 'indigo' },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Overview"
        title="Dashboard"
        subtitle="Enrollment health, track capacity, and recent activity at a glance."
        actions={
          <>
            <AdminButton
              variant="primary"
              icon={Clock}
              onClick={() => onNavigateTab('registrations', { status: 'pending' })}
            >
              Review pending ({counts.pending})
            </AdminButton>
            <AdminButton
              variant="secondary"
              icon={Award}
              onClick={() => onNavigateTab('registrations', { status: 'endorsed' })}
            >
              Review endorsed ({counts.endorsed})
            </AdminButton>
            <AdminButton variant="ghost" icon={Send} onClick={() => onNavigateTab('communication')}>
              Announcement
            </AdminButton>
          </>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => (
          <StatCard
            key={kpi.label}
            label={kpi.label}
            value={kpi.value}
            hint={kpi.hint}
            icon={kpi.icon}
            tone={kpi.tone}
          />
        ))}
      </div>

      {/* Charts & Capacity Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Registrations Per Day Trend Chart */}
        <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BarChart3 className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <span>Registrations velocity</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">Daily applications, last 10 days</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-600">
              Peak: {maxTrend} / day
            </div>
          </div>

          <div
            className="flex h-48 w-full items-end gap-2 border-b border-slate-100 px-2 pb-2 pt-8"
            role="img"
            aria-label={`Daily registrations for the last 10 days. Peak ${maxTrend} per day.`}
          >
            {trend && trend.length > 0 ? (
              trend.map((day) => {
                const heightPercent = Math.max(6, Math.round((day.count / maxTrend) * 100));
                return (
                  <div key={day.date} className="group relative flex flex-1 flex-col items-center gap-1">
                    <span className="font-mono text-[10px] font-bold text-slate-500">{day.count}</span>
                    <div className="flex h-32 w-full items-end justify-center">
                      <div
                        style={{ height: `${heightPercent}%` }}
                        className="w-full max-w-[32px] rounded-t-lg bg-slate-900 transition-colors group-hover:bg-slate-700"
                        title={`${day.label}: ${day.count}`}
                      />
                    </div>
                    <span className="w-full truncate text-center font-mono text-[10px] text-slate-500">
                      {String(day.label).split(' ').slice(-1)[0]}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                No registrations logged yet.
              </div>
            )}
          </div>

          {/* Screen-reader equivalent of the chart. */}
          <table className="sr-only">
            <caption>Daily registrations for the last 10 days</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Registrations</th>
              </tr>
            </thead>
            <tbody>
              {(trend || []).map((day) => (
                <tr key={day.date}>
                  <td>{day.label}</td>
                  <td>{day.count}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex items-center justify-between pt-4 text-xs text-slate-500">
            <span>Registrations across all events</span>
            <button
              type="button"
              onClick={() => onNavigateTab('registrations')}
              className="flex items-center gap-1 font-bold text-slate-900 hover:text-cite-blue"
            >
              <span>View all records</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Event Capacities */}
        <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Layers className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <span>Track capacities</span>
              </h2>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-600">
                Auto-waitlist
              </span>
            </div>

            <div className="space-y-4">
              {eventCapacities && eventCapacities.length > 0 ? (
                eventCapacities.map((event) => (
                  <div key={event.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="max-w-[180px] truncate font-bold text-slate-800">{event.title}</span>
                      <span
                        className={`font-mono text-xs font-semibold ${
                          event.isFull ? 'text-rose-600' : 'text-slate-500'
                        }`}
                      >
                        {event.approvedCount} / {event.capacity} ({event.percentage}%)
                      </span>
                    </div>

                    <div className="h-2 w-full overflow-hidden rounded-full border border-slate-200 bg-slate-100">
                      <div
                        style={{ width: `${event.percentage}%` }}
                        className={`h-full rounded-full transition-all duration-500 ${
                          event.percentage >= 100
                            ? 'bg-rose-500'
                            : event.percentage >= 80
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                    </div>

                    {event.isFull && (
                      <p className="flex items-center gap-1 text-[11px] font-medium text-rose-600">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        Cap reached. New applicants go to the waitlist.
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-xs text-slate-400">No active tracks created yet.</div>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
            <span className="font-medium text-slate-500">
              {counts.teams} teams · {counts.approvedTeams} approved · {counts.totalReferrals} referrals
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('tracks')}
              className="font-bold text-slate-900 hover:text-cite-blue"
            >
              Configure tracks →
            </button>
          </div>
        </section>
      </div>

      {/* Recent Activity Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-slate-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">Recent activity</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('audit')}
            className="flex items-center gap-1 text-xs font-bold text-slate-900 hover:text-cite-blue"
          >
            <span>Full audit log</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Recent administrator activity</caption>
            <thead>
              <tr className="border-b border-slate-200 font-bold uppercase tracking-wider text-slate-400">
                <th scope="col" className="px-3 py-2.5">When</th>
                <th scope="col" className="px-3 py-2.5">Who</th>
                <th scope="col" className="px-3 py-2.5">What happened</th>
                <th scope="col" className="px-3 py-2.5">Target</th>
                <th scope="col" className="px-3 py-2.5">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentActivity && recentActivity.length > 0 ? (
                recentActivity.map((log) => (
                  <tr key={log.id} className="transition-colors hover:bg-slate-50">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-500">
                      {new Date(log.created_at).toLocaleString('en-GB', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-medium text-slate-700">{log.actor_email}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-800">{humanizeAction(log.action)}</td>
                    <td className="px-3 py-2.5 capitalize text-slate-600">{log.entity_type}</td>
                    <td className="max-w-xs truncate px-3 py-2.5 text-slate-500">
                      {summarizeDetails(log.details) || '—'}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No recent activity recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
