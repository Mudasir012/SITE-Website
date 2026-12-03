import { ArrowLeft } from 'lucide-react';

/**
 * Page-in-page shell.
 *
 * Replaces modal dialogs for anything a person needs to *read* or *fill in*.
 * The content renders inside the normal document flow, keeps the surrounding
 * layout, has a real back affordance, and never traps scroll or focus.
 *
 * Confirmations for destructive actions stay as small dialogs — those are
 * interrupts, not pages.
 */
export default function PagePanel({
  title,
  subtitle,
  meta,
  onBack,
  backLabel = 'Back',
  actions,
  breadcrumb,
  children,
  tone = 'light',
}) {
  const isDark = tone === 'dark';

  return (
    <div className={isDark ? 'text-arcade-bone' : 'text-slate-900'}>
      {/* Breadcrumb + back */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {breadcrumb?.length > 0 && (
            <nav aria-label="Breadcrumb" className="mb-2">
              <ol
                className={`flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] ${
                  isDark ? 'text-arcade-mute' : 'text-slate-400'
                }`}
              >
                {breadcrumb.map((crumb, index) => (
                  <li key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
                    {index > 0 && <span aria-hidden="true">/</span>}
                    {crumb.onClick ? (
                      <button
                        type="button"
                        onClick={crumb.onClick}
                        className={`transition-colors ${
                          isDark ? 'hover:text-arcade-lime' : 'hover:text-slate-900'
                        }`}
                      >
                        {crumb.label}
                      </button>
                    ) : (
                      <span aria-current="page" className={isDark ? 'text-arcade-bone' : 'text-slate-700'}>
                        {crumb.label}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
          )}

          <button
            type="button"
            onClick={onBack}
            className={`inline-flex items-center gap-2 border-b pb-0.5 text-[10px] font-bold uppercase tracking-[0.18em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
              isDark
                ? 'border-white/25 text-arcade-mute hover:border-arcade-lime hover:text-arcade-lime focus-visible:ring-arcade-lime focus-visible:ring-offset-arcade-ink'
                : 'border-slate-300 text-slate-500 hover:border-slate-900 hover:text-slate-900 focus-visible:ring-slate-900 focus-visible:ring-offset-white'
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {backLabel}
          </button>
        </div>

        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>

      {/* Header */}
      {(title || subtitle || meta) && (
        <header
          className={`mb-6 border-b pb-5 ${
            isDark ? 'border-white/10' : 'border-slate-200'
          }`}
        >
          {meta && (
            <p
              className={`text-[10px] font-bold uppercase tracking-[0.2em] ${
                isDark ? 'text-arcade-lime' : 'text-slate-500'
              }`}
            >
              {meta}
            </p>
          )}
          {title && (
            <h1
              className={`mt-1 break-words font-display text-2xl font-bold uppercase leading-[1.05] tracking-[-0.04em] sm:text-3xl ${
                isDark ? 'text-arcade-bone' : 'text-slate-900'
              }`}
            >
              {title}
            </h1>
          )}
          {subtitle && (
            <p
              className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
                isDark ? 'text-arcade-mute' : 'text-slate-500'
              }`}
            >
              {subtitle}
            </p>
          )}
        </header>
      )}

      {children}
    </div>
  );
}
