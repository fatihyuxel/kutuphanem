// Mobil alt sayfa ve masaüstü modal kabuğu. Escape, arka plan ve kaydırma kilidi ortaktır.
import { useEffect, useId, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

type SheetSize = 'sm' | 'md' | 'lg' | 'xl';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: SheetSize;
  headerAction?: ReactNode;
  children: ReactNode;
}

const SIZE_CLASS: Record<SheetSize, string> = {
  sm: 'sm:max-w-[420px]',
  md: 'sm:max-w-[520px]',
  lg: 'sm:max-w-[600px]',
  xl: 'sm:max-w-[720px]',
};

export function Sheet({ open, onClose, title, subtitle, size = 'md', headerAction, children }: SheetProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-[#080c13]/60 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={`relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[26px] border border-frame-line bg-paper-bright text-ink shadow-[0_30px_80px_-24px_rgba(0,0,0,0.6)] sm:max-h-[88dvh] sm:rounded-[24px] ${SIZE_CLASS[size]}`}
            initial={{ opacity: 0, y: 38, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 28, scale: 0.985 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.8 }}
          >
            <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-frame-line sm:hidden" aria-hidden="true" />
            <header className="flex shrink-0 items-start justify-between gap-3 px-4 pb-3 pt-2.5 sm:px-6 sm:pt-5">
              <div className="min-w-0">
                <h2 id={titleId} className="font-display text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  {title}
                </h2>
                {subtitle ? <p className="mt-0.5 text-xs text-ink-muted sm:text-[13px]">{subtitle}</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {headerAction}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Kapat"
                  className="flex size-9 items-center justify-center rounded-full border border-frame-line bg-paper text-ink-muted transition-colors hover:border-brass hover:text-ink"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6">
              {children}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
