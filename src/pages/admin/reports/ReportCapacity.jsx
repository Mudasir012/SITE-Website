import { Bar, EmptyRow, Metric, TableWrap, Td, Th, formatDate } from './reportBits';

const HEADLINE_STYLES = {
  Full: 'bg-rose-50 text-rose-700 border-rose-200',
  'Nearly full': 'bg-amber-50 text-amber-700 border-amber-200',
  Healthy: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Empty: 'bg-slate-100 text-slate-600 border-slate-200',
  'No limit set': 'bg-slate-100 text-slate-500 border-slate-200',
};

export default function ReportCapacity({ result }) {
  const totals = result.reduce(
    (acc, row) => {
      acc.approved += row.approved;
      acc.endorsed += row.endorsed;
      acc.waitlisted += row.waitlisted;
      acc.pending += row.pending;
      if (row.capacity != null) {
        acc.capacity += row.capacity;
        acc.remaining += row.remaining || 0;
      }
      return acc;
    },
    { approved: 0, endorsed: 0, waitlisted: 0, pending: 0, capacity: 0, remaining: 0 }
  );

  const fullCount = result.filter((row) => row.headline === 'Full').length;
  const emptyCount = result.filter((row) => row.headline === 'Empty').length;

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Metric label="Tracks" value={result.length} note={`${fullCount} full · ${emptyCount} empty`} />
        <Metric label="Seats used" value={totals.approved} tone="text-emerald-600" note="Approved participants" />
        <Metric label="Seats left" value={totals.remaining} tone="text-sky-600" note="Across capped tracks" />
        <Metric label="Endorsed" value={totals.endorsed} tone="text-sky-600" note="Awaiting admin" />
        <Metric label="Waitlisted" value={totals.waitlisted} tone="text-indigo-600" note="Over capacity" />
      </div>

      <TableWrap>
        <thead>
          <tr>
            <Th>Track</Th>
            <Th align="right">Capacity</Th>
            <Th align="right">Approved</Th>
            <Th align="right">Remaining</Th>
            <Th>Fill</Th>
            <Th align="right">Endorsed</Th>
            <Th align="right">Waitlist</Th>
            <Th align="right">Pending</Th>
            <Th>Status</Th>
            <Th>Deadline</Th>
          </tr>
        </thead>
        <tbody>
          {result.length === 0 ? (
            <EmptyRow colSpan={10} message="No tracks match these filters." />
          ) : (
            result.map((row) => (
              <tr key={row.slug} className="align-middle hover:bg-slate-50/70">
                <Td bold>
                  <div className="flex flex-col">
                    <span>{row.title}</span>
                    <span className="mt-0.5 font-mono text-[10px] font-normal text-slate-400">
                      {row.category || row.slug}
                      {!row.registrationOpen && ' · registration closed'}
                    </span>
                  </div>
                </Td>
                <Td align="right" mono>
                  {row.capacity ?? '—'}
                </Td>
                <Td align="right" bold>
                  {row.approved}
                </Td>
                <Td align="right" mono>
                  {row.remaining ?? '—'}
                </Td>
                <Td>
                  <div className="flex min-w-[110px] flex-col gap-1">
                    <span className="font-mono text-[10px] font-bold text-slate-600">
                      {row.fillPct == null ? 'No cap' : `${row.fillPct}%`}
                    </span>
                    <Bar
                      value={row.fillPct || 0}
                      tone={
                        row.fillPct >= 100
                          ? 'bg-rose-500'
                          : row.fillPct >= 80
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                      }
                    />
                  </div>
                </Td>
                <Td align="right" mono>
                  {row.endorsed || '—'}
                </Td>
                <Td align="right" mono>
                  {row.waitlisted || '—'}
                </Td>
                <Td align="right" mono>
                  {row.pending || '—'}
                </Td>
                <Td>
                  <span
                    className={`inline-flex whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      HEADLINE_STYLES[row.headline] || HEADLINE_STYLES.Empty
                    }`}
                  >
                    {row.headline}
                  </span>
                </Td>
                <Td mono>
                  {row.deadline ? (
                    <div className="flex flex-col">
                      <span>{formatDate(row.deadline)}</span>
                      {row.deadlineDays != null && (
                        <span
                          className={`text-[10px] font-bold ${
                            row.deadlineDays < 0
                              ? 'text-rose-600'
                              : row.deadlineDays <= 7
                                ? 'text-amber-600'
                                : 'text-slate-400'
                          }`}
                        >
                          {row.deadlineDays < 0
                            ? `${Math.abs(row.deadlineDays)}d past`
                            : `${row.deadlineDays}d left`}
                        </span>
                      )}
                    </div>
                  ) : (
                    '—'
                  )}
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </TableWrap>

      <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
        Remaining seats count approved participants only. Endorsed entries are waiting on an admin
        decision and are not seated yet.
      </p>
    </div>
  );
}
