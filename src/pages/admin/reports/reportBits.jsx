// Small shared pieces for the report views.

export const STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  endorsed: 'bg-sky-50 text-sky-700 border-sky-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  waitlisted: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const STATUS_LABEL = {
  pending: 'Pending',
  endorsed: 'Endorsed',
  approved: 'Approved',
  waitlisted: 'Waitlisted',
  rejected: 'Rejected',
};

export function StatusPill({ status }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
        STATUS_STYLES[status] || 'border-slate-200 bg-slate-50 text-slate-600'
      }`}
    >
      {STATUS_LABEL[status] || status}
    </span>
  );
}

export function EmptyRow({ colSpan, message }) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-14 text-center text-xs text-slate-400">
        {message}
      </td>
    </tr>
  );
}

export function Metric({ label, value, note, tone = 'text-slate-900' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`mt-1 text-xl font-black tabular-nums ${tone}`}>{value}</div>
      {note && <div className="mt-0.5 text-[10px] text-slate-400">{note}</div>}
    </div>
  );
}

export function Bar({ value, max = 100, tone = 'bg-emerald-500' }) {
  const width = max > 0 ? Math.min(100, Math.round((Number(value) || 0) / max * 100)) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 print:hidden">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
    </div>
  );
}

export function TableWrap({ children }) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-xs">{children}</table>
    </div>
  );
}

export function Th({ children, align = 'left' }) {
  return (
    <th
      className={`whitespace-nowrap border-b border-slate-200 py-2.5 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 ${
        align === 'right' ? 'text-right' : ''
      }`}
    >
      {children}
    </th>
  );
}

export function Td({ children, align = 'left', mono = false, bold = false }) {
  return (
    <td
      className={`border-b border-slate-100 py-2.5 px-3 align-top ${
        align === 'right' ? 'text-right' : ''
      } ${mono ? 'font-mono text-[11px] text-slate-500' : 'text-slate-700'} ${
        bold ? 'font-bold text-slate-900' : ''
      }`}
    >
      {children}
    </td>
  );
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
