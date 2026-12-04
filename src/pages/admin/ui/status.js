/**
 * One semantic status vocabulary for the whole admin portal.
 *
 * Every module used to render its own status colours; this is the single map
 * the UI kit reads so "waitlisted" can never be purple on one page and slate on
 * another.
 */
export const STATUS_META = {
  pending: { label: 'Pending', tone: 'amber' },
  endorsed: { label: 'Endorsed', tone: 'sky' },
  approved: { label: 'Approved', tone: 'emerald' },
  rejected: { label: 'Rejected', tone: 'rose' },
  waitlisted: { label: 'Waitlisted', tone: 'indigo' },
  disqualified: { label: 'Disqualified', tone: 'slate' },
  invited: { label: 'Invite sent', tone: 'sky' },
  unpaid: { label: 'Unpaid', tone: 'amber' },
  paid: { label: 'Paid', tone: 'emerald' },
  failed: { label: 'Failed', tone: 'rose' },
};

const TONE_CLASSES = {
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  sky: 'border-sky-200 bg-sky-50 text-sky-800',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  rose: 'border-rose-200 bg-rose-50 text-rose-800',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  slate: 'border-slate-200 bg-slate-100 text-slate-700',
};

export function statusMeta(status) {
  const key = String(status || '').trim().toLowerCase();
  return STATUS_META[key] || { label: status || '—', tone: 'slate' };
}

export function toneClasses(tone) {
  return TONE_CLASSES[tone] || TONE_CLASSES.slate;
}
