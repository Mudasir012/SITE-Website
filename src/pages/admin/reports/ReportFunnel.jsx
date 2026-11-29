import { Metric } from './reportBits';

const formatHours = (hours) => {
  if (hours == null) return '—';
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  if (hours < 48) return `${hours} h`;
  return `${Math.round((hours / 24) * 10) / 10} days`;
};

export default function ReportFunnel({ result }) {
  const { stages, statusCounts, turnaround, waitingOnAdmin } = result;
  const maxStage = Math.max(1, ...stages.map((stage) => stage.value));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Metric label="Submitted" value={statusCounts.pending + statusCounts.endorsed + statusCounts.approved + statusCounts.waitlisted + statusCounts.rejected} />
        <Metric label="Pending" value={statusCounts.pending} tone="text-amber-600" note="Not reviewed" />
        <Metric label="Endorsed" value={statusCounts.endorsed} tone="text-sky-600" note="Awaiting admin" />
        <Metric label="Approved" value={statusCounts.approved} tone="text-emerald-600" note="Participants" />
        <Metric label="Rejected" value={statusCounts.rejected} tone="text-rose-600" />
      </div>

      {/* Funnel */}
      <div>
        <h4 className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Stage flow
        </h4>
        <div className="space-y-2.5">
          {stages.map((stage, index) => {
            const width = Math.max(4, Math.round((stage.value / maxStage) * 100));
            return (
              <div key={stage.key}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
                  <span className="font-semibold text-slate-700">
                    {index + 1}. {stage.label}
                  </span>
                  <span className="flex items-center gap-2">
                    {stage.dropOff != null && stage.dropOff > 0 && (
                      <span className="font-mono text-[10px] font-bold text-rose-500">
                        −{stage.dropOff} ({stage.dropPct}%)
                      </span>
                    )}
                    <span className="font-mono text-sm font-bold text-slate-900">{stage.value}</span>
                  </span>
                </div>
                <div className="h-7 w-full overflow-hidden rounded-lg bg-slate-100 print:h-3">
                  <div
                    className={`h-full rounded-lg ${
                      index === 3 ? 'bg-emerald-500' : index === 0 ? 'bg-slate-400' : 'bg-sky-500'
                    }`}
                    style={{ width: `${width}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Turnaround */}
      <div>
        <h4 className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Average turnaround
        </h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Submit → endorsed
            </div>
            <div className="mt-1 text-xl font-black tabular-nums text-sky-700">
              {formatHours(turnaround.toEndorseHours)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              {turnaround.endorseSampleSize} sample
              {turnaround.endorseSampleSize === 1 ? '' : 's'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Endorsed → decided
            </div>
            <div className="mt-1 text-xl font-black tabular-nums text-violet-700">
              {formatHours(turnaround.endorseToDecisionHours)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">Admin response time</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Submit → decided
            </div>
            <div className="mt-1 text-xl font-black tabular-nums text-slate-900">
              {formatHours(turnaround.toDecisionHours)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              {turnaround.decisionSampleSize} sample
              {turnaround.decisionSampleSize === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      </div>

      {/* Bottleneck */}
      <div>
        <h4 className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Longest waiting on the admin
        </h4>
        {waitingOnAdmin.length === 0 ? (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-800">
            Nothing is waiting — every endorsement has been decided.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {waitingOnAdmin.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">{item.participant}</p>
                  <p className="mt-0.5 text-[10px] text-slate-400">{item.track}</p>
                </div>
                <span
                  className={`font-mono text-xs font-bold ${
                    item.hoursWaiting > 48
                      ? 'text-rose-600'
                      : item.hoursWaiting > 12
                        ? 'text-amber-600'
                        : 'text-slate-500'
                  }`}
                >
                  {formatHours(item.hoursWaiting)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="text-[10px] leading-relaxed text-slate-400">
        Turnaround averages use <code>created_at</code>, the ambassador review timestamp and{' '}
        <code>updated_at</code>. Entries still awaiting a decision are excluded from averages, so a
        long queue does not inflate them.
      </p>
    </div>
  );
}
