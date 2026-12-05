import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  EmptyRow,
  StatusPill,
  TableWrap,
  Td,
  Th,
  formatDate,
} from './reportBits';

const PAGE_SIZE = 25;

export default function ReportMaster({ result }) {
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return result;
    return result.filter((row) =>
      [
        row.reference,
        row.participant,
        row.email,
        row.phone,
        row.institution,
        row.track,
        row.teamReference,
        row.ambassador,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term))
    );
  }, [result, search]);

  const visible = rows.slice(0, limit);
  const soloCount = rows.filter((r) => r.role === 'Solo').length;
  const teamEntryCount = rows.filter((r) => r.role === 'Team').length;
  const totalMembers = rows.reduce((acc, r) => acc + (r.role === 'Team' ? (r.teamSize || 1) : 1), 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setLimit(PAGE_SIZE);
            }}
            placeholder="Search name, email, institution…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 shadow-sm focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-500">
          <span>
            <strong className="text-slate-900">{rows.length}</strong> entries
          </span>
          <span className="text-slate-300">|</span>
          <span><strong className="text-slate-900">{soloCount}</strong> solo</span>
          <span className="text-slate-300">|</span>
          <span><strong className="text-slate-900">{teamEntryCount}</strong> teams</span>
          <span className="text-slate-300">|</span>
          <span><strong className="text-slate-900">{totalMembers}</strong> total members</span>
        </div>
      </div>

      <TableWrap>
        <thead>
          <tr>
            <Th>Participant</Th>
            <Th>Contact</Th>
            <Th>Institution</Th>
            <Th>Track</Th>
            <Th>Entry</Th>
            <Th>Ambassador</Th>
            <Th>Status</Th>
            <Th>Registered</Th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 ? (
            <EmptyRow colSpan={8} message="No registrations match these filters." />
          ) : (
            visible.map((row) => (
              <tr key={row.id} className="align-top hover:bg-slate-50/70">
                <Td bold>
                  <div className="flex flex-col">
                    <span className="flex items-center gap-1.5">
                      {row.reference && (
                        <span className="font-mono text-[10px] font-bold text-slate-400">
                          {row.reference}
                        </span>
                      )}
                      <span>{row.participant}</span>
                    </span>
                    {row.cnic && (
                      <span className="mt-0.5 font-mono text-[10px] font-normal text-slate-400">
                        {row.cnic}
                      </span>
                    )}
                  </div>
                </Td>
                <Td mono>
                  <div className="flex flex-col gap-0.5">
                    <span className="break-all">{row.email}</span>
                    <span>{row.phone}</span>
                  </div>
                </Td>
                <Td>{row.institution || '—'}</Td>
                <Td>{row.track}</Td>
                <Td>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold text-slate-700">{row.role}</span>
                    {row.teamReference && (
                      <span className="font-mono text-[10px] text-slate-400">
                        {row.teamReference} · {row.teamSize} members
                      </span>
                    )}
                    {row.memberNames && (
                      <span className="text-[10px] text-slate-500 leading-relaxed">
                        {row.memberNames}
                      </span>
                    )}
                  </div>
                </Td>
                <Td>{row.ambassador || '—'}</Td>
                <Td>
                  <StatusPill status={row.status} />
                </Td>
                <Td mono>{formatDate(row.registeredAt)}</Td>
              </tr>
            ))
          )}
        </tbody>
      </TableWrap>

      {rows.length > visible.length && (
        <div className="mt-4 flex items-center justify-between print:hidden">
          <span className="text-[11px] text-slate-500">
            Showing {visible.length} of {rows.length}
          </span>
          <button
            onClick={() => setLimit((current) => current + PAGE_SIZE * 2)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
          >
            Show more
          </button>
        </div>
      )}
    </div>
  );
}
