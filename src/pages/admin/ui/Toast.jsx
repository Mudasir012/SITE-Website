import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, Info, X, XCircle } from 'lucide-react';

const ToastContext = createContext(null);

const TOAST_TYPES = {
  success: {
    icon: CheckCircle,
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    iconClass: 'text-emerald-600',
    role: 'status',
  },
  error: {
    icon: XCircle,
    classes: 'border-rose-200 bg-rose-50 text-rose-900',
    iconClass: 'text-rose-600',
    role: 'alert',
  },
  warning: {
    icon: AlertTriangle,
    classes: 'border-amber-200 bg-amber-50 text-amber-900',
    iconClass: 'text-amber-600',
    role: 'status',
  },
  info: {
    icon: Info,
    classes: 'border-sky-200 bg-sky-50 text-sky-900',
    iconClass: 'text-sky-600',
    role: 'status',
  },
};

/**
 * One notification surface for the whole admin portal. Pages call
 * `toast('Saved', { type: 'success' })` instead of wiring their own banner or
 * calling alert().
 */
export function AdminToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map());

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const notify = useCallback(
    (message, { type = 'info', duration = 5000 } = {}) => {
      const id = idRef.current + 1;
      idRef.current = id;
      // Keep at most four visible so a burst of errors never covers the page.
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);

      if (duration > 0) {
        const timer = setTimeout(() => dismiss(id), duration);
        timersRef.current.set(id, timer);
      }
      return id;
    },
    [dismiss]
  );

  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => clearTimeout(timer));
      timersRef.current.clear();
    },
    []
  );

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
        role="region"
        aria-label="Notifications"
      >
        {toasts.map((toast) => {
          const config = TOAST_TYPES[toast.type] || TOAST_TYPES.info;
          const Icon = config.icon;
          return (
            <div
              key={toast.id}
              role={config.role}
              aria-live="polite"
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs font-semibold shadow-lg animate-fadeIn ${config.classes}`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${config.iconClass}`} aria-hidden="true" />
              <span className="flex-1 leading-relaxed">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

/** Returns `notify(message, { type, duration })`, or a no-op outside a provider. */
export function useAdminToast() {
  return useContext(ToastContext) || (() => {});
}
