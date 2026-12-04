import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { statusMeta, toneClasses } from './status';

/* ── Buttons ─────────────────────────────────────────────────────────────── */

const BUTTON_SIZES = {
  sm: 'px-2.5 py-1.5 text-[11px]',
  md: 'px-3.5 py-2 text-xs',
  lg: 'px-4 py-2.5 text-sm',
};

const BUTTON_VARIANTS = {
  primary: 'bg-cite-blue text-white shadow-sm hover:bg-cite-deep focus-visible:ring-cite-blue/50',
  secondary:
    'border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:ring-slate-400/40',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-slate-400/40',
  danger: 'bg-rose-600 text-white shadow-sm hover:bg-rose-700 focus-visible:ring-rose-500/50',
  dangerSoft:
    'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 focus-visible:ring-rose-400/40',
  success: 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 focus-visible:ring-emerald-500/50',
};

export function AdminButton({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  className = '',
  children,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-bold transition-colors focus:outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 ${BUTTON_SIZES[size] || BUTTON_SIZES.md} ${BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.secondary} ${className}`}
      {...props}
    >
      {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/* ── Page header ─────────────────────────────────────────────────────────── */

export function AdminPageHeader({ eyebrow, title, subtitle, actions, badge, titleId, className = '' }) {
  return (
    <div className={`flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between ${className}`}>
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{eyebrow}</p>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1
            id={titleId}
            className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl"
          >
            {title}
          </h1>
          {badge}
        </div>
        {subtitle ? <p className="mt-1 text-sm text-slate-500">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ── Status badge ────────────────────────────────────────────────────────── */

export function StatusBadge({ status, label, className = '' }) {
  const meta = statusMeta(status);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${toneClasses(meta.tone)} ${className}`}
    >
      {label || meta.label}
    </span>
  );
}

/* ── Stat card ───────────────────────────────────────────────────────────── */

const STAT_TONES = {
  slate: 'text-slate-900',
  amber: 'text-amber-600',
  sky: 'text-sky-600',
  emerald: 'text-emerald-600',
  rose: 'text-rose-600',
  indigo: 'text-indigo-600',
};

export function StatCard({ label, value, hint, icon: Icon, tone = 'slate', action }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-slate-300">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
        {Icon ? <Icon className={`h-4 w-4 ${STAT_TONES[tone] || STAT_TONES.slate}`} aria-hidden="true" /> : null}
      </div>
      <div className={`text-2xl font-black tabular-nums ${STAT_TONES[tone] || STAT_TONES.slate}`}>
        {value}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        {hint ? <span className="text-[11px] font-medium text-slate-400">{hint}</span> : <span />}
        {action}
      </div>
    </div>
  );
}

/* ── Empty / error / loading states ──────────────────────────────────────── */

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="text-sm font-bold text-slate-800">{title}</p>
      {description ? <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message = 'The data could not be loaded. Please try again.',
  onRetry,
}) {
  return (
    <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-6 py-8 text-center">
      <AlertTriangle className="mx-auto mb-2 h-5 w-5 text-rose-500" aria-hidden="true" />
      <p className="text-sm font-bold text-rose-800">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-rose-700">{message}</p>
      {onRetry ? (
        <AdminButton variant="dangerSoft" size="sm" icon={RefreshCw} onClick={onRetry} className="mt-4 bg-white">
          Try again
        </AdminButton>
      ) : null}
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }) {
  return <div className={`animate-pulse rounded-lg bg-slate-200/70 ${className}`} aria-hidden="true" />;
}

export function TableSkeleton({ rows = 6, cols = 5 }) {
  return (
    <div className="space-y-2 p-2" aria-busy="true" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div key={rowIndex} className="grid gap-3 rounded-lg px-2 py-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, colIndex) => (
            <Skeleton key={colIndex} className={colIndex === 0 ? 'h-4 w-3/4' : 'h-4 w-full'} />
          ))}
        </div>
      ))}
    </div>
  );
}

/* ── Toolbar shell ───────────────────────────────────────────────────────── */

export function AdminToolbar({ children, className = '' }) {
  return (
    <div className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      {children}
    </div>
  );
}
