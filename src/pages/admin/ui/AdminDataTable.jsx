import { RefreshCw } from 'lucide-react';
import { Skeleton } from './AdminUI';

/**
 * One table shell for every admin list: consistent header, spacing, alignment,
 * hover, and loading/empty/error states. Columns are data-driven so pages stop
 * hand-rolling table markup.
 *
 * column = {
 *   key, label,
 *   align?: 'left' | 'center' | 'right',
 *   className?: string,       // applied to every body cell
 *   headerClassName?: string, // applied to the header cell
 *   render?: (row) => node
 * }
 */
export function AdminDataTable({
  columns,
  rows = [],
  rowKey = (row) => row.id,
  loading = false,
  error = '',
  onRetry,
  emptyTitle = 'Nothing here yet',
  emptyDescription,
  emptyAction,
  caption,
  footer,
  dense = false,
  minWidth = '720px',
  rowClassName,
  className = '',
}) {
  const cellPadding = dense ? 'px-3 py-2' : 'px-4 py-3';
  const headPadding = dense ? 'px-3 py-2' : 'px-4 py-2.5';
  const alignClass = (align) =>
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';

  return (
    <div className={`overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${className}`}>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" style={{ minWidth }}>
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={`whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-slate-500 ${headPadding} ${alignClass(column.align)} ${column.headerClassName || ''}`}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              Array.from({ length: 6 }).map((_, rowIndex) => (
                <tr key={`skeleton-${rowIndex}`} aria-hidden="true">
                  {columns.map((column, colIndex) => (
                    <td key={column.key} className={cellPadding}>
                      <Skeleton className={colIndex === 0 ? 'h-4 w-3/4' : 'h-4 w-full'} />
                    </td>
                  ))}
                </tr>
              ))
            ) : error ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center">
                  <p className="text-sm font-semibold text-rose-700">{error}</p>
                  {onRetry ? (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Try again
                    </button>
                  ) : null}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-14 text-center">
                  <p className="text-sm font-bold text-slate-700">{emptyTitle}</p>
                  {emptyDescription ? (
                    <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                      {emptyDescription}
                    </p>
                  ) : null}
                  {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  key={rowKey(row, index)}
                  className={`transition-colors hover:bg-slate-50 ${rowClassName ? rowClassName(row) : ''}`}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={`${cellPadding} ${alignClass(column.align)} ${column.className || ''}`}
                    >
                      {column.render ? column.render(row) : row[column.key]}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {footer ? <div className="border-t border-slate-200 bg-slate-50/60 px-4 py-3">{footer}</div> : null}
    </div>
  );
}
