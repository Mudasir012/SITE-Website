import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, AlertCircle, RefreshCw, X } from 'lucide-react';

export default function ConfirmationModal({
  isOpen,
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  isDestructive = false,
  onConfirm,
  onCancel,
}) {
  const [pending, setPending] = useState(false);
  const dialogRef = useRef(null);
  const confirmRef = useRef(null);

  // Reset the busy flag whenever the dialog is (re)opened.
  useEffect(() => {
    if (isOpen) setPending(false);
  }, [isOpen]);

  // Move focus into the dialog so keyboard users do not start behind the overlay.
  useEffect(() => {
    if (isOpen) confirmRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !pending) {
        onCancel();
        return;
      }

      // Keep Tab focus inside the dialog while it is open.
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll(
          'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, pending, onCancel]);

  if (!isOpen) return null;

  // Await async handlers so the buttons can disable and a double-click cannot
  // fire the same destructive action twice.
  const handleConfirm = async () => {
    if (pending) return;
    const result = onConfirm?.();

    if (result && typeof result.then === 'function') {
      setPending(true);
      try {
        await result;
      } catch (err) {
        console.error('Confirmed action failed:', err);
      } finally {
        setPending(false);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn"
      onClick={() => {
        if (!pending) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="bg-white border border-slate-200 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden transform transition-all animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
      >
        {/* Header */}
        <div className="px-6 pt-6 pb-4 flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
              isDestructive
                ? 'bg-rose-50 text-rose-600 border border-rose-200/80'
                : 'bg-amber-50 text-amber-700 border border-amber-200/80'
            }`}
          >
            {isDestructive ? (
              <AlertCircle className="w-5 h-5" />
            ) : (
              <AlertTriangle className="w-5 h-5" />
            )}
          </div>
          <div className="flex-1 pr-2">
            <h3
              id="confirm-modal-title"
              className="text-base font-bold text-slate-900 tracking-tight leading-snug"
            >
              {title}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 leading-relaxed font-normal">
              {message}
            </p>
          </div>
          <button
            onClick={onCancel}
            disabled={pending}
            className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors -mr-1 disabled:pointer-events-none disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Footer */}
        <div className="bg-slate-50/80 px-6 py-3.5 border-t border-slate-100 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-xl transition-colors disabled:pointer-events-none disabled:opacity-40"
          >
            {cancelText}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={handleConfirm}
            disabled={pending}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:pointer-events-none disabled:opacity-60 ${
              isDestructive
                ? 'bg-rose-600 hover:bg-rose-700 text-white focus:ring-rose-500'
                : 'bg-slate-900 hover:bg-slate-800 text-white focus:ring-slate-900'
            }`}
          >
            {pending && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            {pending ? 'Working…' : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
