import { Bar, EmptyRow, Metric, TableWrap, Td, Th } from './reportBits';

export default function ReportInstitutions({ result }) {
  const totals = result.reduce(
    (acc, row) => {
      acc.total += row.total;
      acc.approved += row.approved;
      acc.institutions += row.total > 0 ? 1 : 0;
      return acc;
    },
    { total: 0, approved: 0, institutions: 0 }
  );

  const dormant = result.filter((row) => row.hasNoRegistrations && row.ambassadors > 0);
  const orphan = result.filter((row) => row.total > 0 && row.ambassadors === 0);
  const maxTotal = Math.max(1, ...result.map((row) => row.total));

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label="Institutions"
          value={totals.institutions}
          note="With at least one registration"
        />
        <Metric label="Registrations" value={totals.total} note="Across all institutions" />
        <Metric
          label="Approved"
          value={totals.approved}
          tone="text-emerald-600"
          note="Admin-confirmed"
        />
        <Metric
          label="Dormant campuses"
          value={dormant.length}
          tone="text-amber-600"
          note="Ambassador, no sign-ups"
        />
      </div>

      {(dormant.length > 0 || orphan.length > 0) && (
        <div className="mb-5 space-y-2 print:hidden">
          {dormant.length > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800">
              <strong>{dormant.length}</strong> institution
              {dormant.length === 1 ? ' has' : 's have'} an approved ambassador but no
              registrations: {dormant.map((row) => row.university).join(', ')}.
            </p>
          )}
          {orphan.length > 0 && (
            <p className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs leading-relaxed text-sky-800">
              <strong>{orphan.length}</strong> institution
              {orphan.length === 1 ? ' has' : 's have'} registrations but no approved ambassador:{' '}
              {orphan.map((row) => row.university).join(', ')}. Consider recruiting there.
            </p>
          )}
        </div>
      )}

      <TableWrap>
        <thead>
          <tr>
            <Th>Institution</Th>
            <Th align="right">Ambassadors</Th>
            <Th align="right">Total</Th>
            <Th>Share</Th>
            <Th align="right">Approved</Th>
            <Th align="right">Endorsed</Th>
            <Th align="right">Pending</Th>
            <Th align="right">Rejected</Th>
            <Th align="right">Teams</Th>
            <Th align="right">Conversion</Th>
          </tr>
        </thead>
        <tbody>
          {result.length === 0 ? (
            <EmptyRow colSpan={10} message="No institutions match these filters." />
          ) : (
            result.map((row) => (
              <tr key={row.university} className="align-middle hover:bg-slate-50/70">
                <Td bold>
                  <div className="flex items-center gap-2">
                    <span>{row.university}</span>
                    {row.hasNoRegistrations && row.ambassadors > 0 && (
                      <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-700">
                        No sign-ups
                      </span>
                    )}
                  </div>
                </Td>
                <Td align="right" mono>
                  {row.ambassadors || '—'}
                </Td>
                <Td align="right" bold>
                  {row.total}
                </Td>
                <Td>
                  <div className="flex min-w-[90px] flex-col gap-1">
                    <span className="font-mono text-[10px] text-slate-500">
                      {totals.total > 0
                        ? `${Math.round((row.total / totals.total) * 100)}%`
                        : '—'}
                    </span>
                    <Bar value={row.total} max={maxTotal} tone="bg-sky-500" />
                  </div>
                </Td>
                <Td align="right" mono>
                  {row.approved || '—'}
                </Td>
                <Td align="right" mono>
                  {row.endorsed || '—'}
                </Td>
                <Td align="right" mono>
                  {row.pending || '—'}
                </Td>
                <Td align="right" mono>
                  {row.rejected || '—'}
                </Td>
                <Td align="right" mono>
                  {row.teams || '—'}
                </Td>
                <Td align="right">
                  <span
                    className={`font-mono text-xs font-bold ${
                      row.conversionPct >= 50
                        ? 'text-emerald-600'
                        : row.conversionPct > 0
                          ? 'text-amber-600'
                          : 'text-slate-400'
                    }`}
                  >
                    {row.total > 0 ? `${row.conversionPct}%` : '—'}
                  </span>
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </TableWrap>

      <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
        Conversion is approved ÷ total registrations for that institution. Only institutions tied to
        an approved ambassador can be selected at registration.
      </p>
    </div>
  );
}
