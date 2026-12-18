import { type ReactNode, useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutside = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pressedOutside.current =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
      }}
      onPointerUp={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (pressedOutside.current && outside) onClose();
      }}
      className={cn(
        'm-auto w-[min(94vw,560px)] max-h-[88vh] overflow-y-auto rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-elevated',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4 border-b border-border/70 pb-4">
        <div>
          <h1 id={titleId} className="font-display text-xl font-bold">
            {title}
          </h1>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="pt-4">{children}</div>
    </dialog>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  description,
  side = 'right',
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  side?: 'right' | 'left' | 'bottom';
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const panelVariants = {
    right: {
      initial: { x: '100%' },
      animate: { x: 0 },
      exit: { x: '100%' },
      pos: 'right-0 top-0 bottom-0 h-full w-full max-w-lg border-l',
    },
    left: {
      initial: { x: '-100%' },
      animate: { x: 0 },
      exit: { x: '-100%' },
      pos: 'left-0 top-0 bottom-0 h-full w-80 max-w-[85vw] border-r',
    },
    bottom: {
      initial: { y: '100%' },
      animate: { y: 0 },
      exit: { y: '100%' },
      pos: 'left-0 right-0 bottom-0 max-h-[88vh] w-full rounded-t-2xl border-t',
    },
  }[side];

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-navy-900/60 backdrop-blur-sm"
            aria-hidden="true"
          />
          <motion.div
            initial={reduced ? false : panelVariants.initial}
            animate={panelVariants.animate}
            exit={panelVariants.exit}
            transition={
              reduced
                ? { duration: 0 }
                : { type: 'spring', stiffness: 360, damping: 34 }
            }
            className={cn(
              'fixed z-10 flex flex-col border-border bg-card text-card-foreground shadow-elevated',
              panelVariants.pos,
              className,
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border/80 px-5 py-4">
              <div>
                <h2 id={titleId} className="font-display text-lg font-bold">
                  {title}
                </h2>
                {description && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
