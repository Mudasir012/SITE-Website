import { Bar, EmptyRow, Metric, TableWrap, Td, Th } from './reportBits';

export default function ReportAmbassadors({ result }) {
  const active = result.filter((row) => row.referred > 0);
  const inactive = result.filter((row) => row.referred === 0);

  const totals = active.reduce(
    (acc, row) => {
      acc.referred += row.referred;
      acc.endorsed += row.endorsed;
      acc.confirmed += row.confirmed;
      acc.rejected += row.rejected;
      return acc;
    },
    { referred: 0, endorsed: 0, confirmed: 0, rejected: 0 }
  );

  const maxReferred = Math.max(1, ...result.map((row) => row.referred));
  const conversion =
    totals.referred > 0 ? Math.round((totals.confirmed / totals.referred) * 1000) / 10 : 0;

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Metric
          label="Ambassadors"
          value={result.length}
          note={`${active.length} active · ${inactive.length} idle`}
        />
        <Metric label="Referred" value={totals.referred} note="Entries they brought in" />
        <Metric
          label="Endorsed"
          value={totals.endorsed}
          tone="text-sky-600"
          note="Waiting on admin"
        />
        <Metric
          label="Confirmed"
          value={totals.confirmed}
          tone="text-emerald-600"
          note="Admin approved"
        />
        <Metric
          label="Conversion"
          value={`${conversion}%`}
          tone="text-violet-600"
          note="Referred → confirmed"
        />
      </div>

      <TableWrap>
        <thead>
          <tr>
            <Th align="right">#</Th>
            <Th>Ambassador</Th>
            <Th>Institution</Th>
            <Th align="right">Referred</Th>
            <Th>Volume</Th>
            <Th align="right">Endorsed</Th>
            <Th align="right">Confirmed</Th>
            <Th align="right">Pending</Th>
            <Th align="right">Rejected</Th>
            <Th align="right">Approval</Th>
            <Th align="right">Endorsement</Th>
          </tr>
        </thead>
        <tbody>
          {result.length === 0 ? (
            <EmptyRow colSpan={11} message="No approved ambassadors match these filters." />
          ) : (
            result.map((row, index) => {
              const idle = row.referred === 0;
              return (
                <tr
                  key={row.id}
                  className={`align-middle hover:bg-slate-50/70 ${idle ? 'opacity-70' : ''}`}
                >
                  <Td align="right" mono>
                    {row.rank ?? '—'}
                  </Td>
                  <Td bold>
                    <div className="flex flex-col">
                      <span>{row.name}</span>
                      <span className="mt-0.5 font-mono text-[10px] font-normal text-slate-400">
                        {row.referralCode}
                      </span>
                    </div>
                  </Td>
                  <Td>{row.university || '—'}</Td>
                  <Td align="right" bold>
                    {row.referred}
                  </Td>
                  <Td>
                    <div className="min-w-[80px]">
                      <Bar value={row.referred} max={maxReferred} tone="bg-violet-500" />
                    </div>
                  </Td>
                  <Td align="right" mono>
                    {row.endorsed || '—'}
                  </Td>
                  <Td align="right" mono>
                    {row.confirmed || '—'}
                  </Td>
                  <Td align="right" mono>
                    {row.pending || '—'}
                  </Td>
                  <Td align="right" mono>
                    {row.rejected || '—'}
                  </Td>
                  <Td align="right">
                    <span
                      className={`font-mono text-xs font-bold ${
                        idle
                          ? 'text-slate-300'
                          : row.approvalRatePct >= 50
                            ? 'text-emerald-600'
                            : 'text-amber-600'
                      }`}
                    >
                      {idle ? '—' : `${row.approvalRatePct}%`}
                    </span>
                  </Td>
                  <Td align="right" mono>
                    {idle ? '—' : `${row.endorsedRatePct}%`}
                  </Td>
                </tr>
              );
            })
          )}
        </tbody>
      </TableWrap>

      {inactive.length > 0 && (
        <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
          <strong>{inactive.length}</strong> ambassador{inactive.length === 1 ? ' has' : 's have'}{' '}
          no referrals yet: {inactive.map((row) => row.name).join(', ')}.
        </p>
      )}
      <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
        Approval = confirmed ÷ (referred − rejected). Endorsement = (endorsed + confirmed) ÷ (referred
        − rejected). Teams count once, through their lead.
      </p>
    </div>
  );
}
