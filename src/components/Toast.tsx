import React, { useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  text: string;
  variant: ToastVariant;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      className="fixed top-[calc(3.75rem+env(safe-area-inset-top))] md:top-6 right-3 left-3 md:left-auto md:right-6 z-[200] flex flex-col gap-2 pointer-events-none max-w-md md:w-96 mx-auto md:mx-0"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
};

const ToastItem: React.FC<{ toast: ToastMessage; onDismiss: (id: string) => void }> = ({
  toast,
  onDismiss,
}) => {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), 4000);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  const styles: Record<ToastVariant, string> = {
    success: 'bg-emerald-950 text-emerald-50 border-emerald-800',
    error: 'bg-rose-950 text-rose-50 border-rose-800',
    info: 'bg-slate-900 text-slate-50 border-slate-700',
  };

  const Icon =
    toast.variant === 'success'
      ? CheckCircle2
      : toast.variant === 'error'
      ? AlertCircle
      : Info;

  return (
    <div
      className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-xl animate-toast-in ${styles[toast.variant]}`}
    >
      <Icon size={18} className="shrink-0" />
      <p className="text-xs font-semibold flex-1 leading-snug">{toast.text}</p>
      <button
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="p-1 rounded-lg hover:bg-white/10 transition-colors shrink-0"
      >
        <X size={14} />
      </button>
    </div>
  );
};
