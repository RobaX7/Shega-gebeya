import { createContext, useCallback, useContext, useState, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Toast = { id: string; message: string; type: 'success' | 'error' | 'info' };
interface Ctx {
  push: (msg: string, type?: Toast['type']) => void;
}
const ToastCtx = createContext<Ctx>({ push: () => {} });
export const useToast = () => useContext(ToastCtx);

const DURATION_MS = 1500;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((message: string, type: Toast['type'] = 'info') => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), DURATION_MS);
  }, []);

  return (
    <ToastCtx.Provider value={{ push }}>
      {children}

      {/* Centered pill toasts */}
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-[100] px-6">
        <div className="flex flex-col items-center gap-2 max-w-[90vw]">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={cn(
                'toast-enter px-5 py-2.5 rounded-full text-[13px] font-semibold shadow-2xl whitespace-nowrap',
                t.type === 'success' && 'bg-ok-solid text-onbrand',
                t.type === 'error' && 'bg-danger-solid text-onink',
                t.type === 'info' && 'bg-inkcard text-onink'
              )}
            >
              {t.message}
            </div>
          ))}
        </div>
      </div>
    </ToastCtx.Provider>
  );
}
