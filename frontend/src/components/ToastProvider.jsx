import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const ToastContext = createContext({ notify: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

function normalizeToast(input, fallbackType = 'info') {
  if (typeof input === 'string') {
    return { type: fallbackType, message: input };
  }
  return {
    type: input?.type || fallbackType,
    message: input?.message || 'Action completed',
    title: input?.title || ''
  };
}

export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((items) => items.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback((input, fallbackType) => {
    const toast = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      ...normalizeToast(input, fallbackType)
    };
    setToasts((items) => [...items.slice(-4), toast]);
    window.setTimeout(() => removeToast(toast.id), 4200);
    return toast.id;
  }, [removeToast]);

  useEffect(() => {
    const originalAlert = window.alert;
    window.alert = (message) => notify(String(message || ''), 'info');
    return () => {
      window.alert = originalAlert;
    };
  }, [notify]);

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast-item toast-item--${toast.type}`}>
            <div>
              {toast.title && <strong>{toast.title}</strong>}
              <p>{toast.message}</p>
            </div>
            <button type="button" onClick={() => removeToast(toast.id)} aria-label="Close notification">
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
