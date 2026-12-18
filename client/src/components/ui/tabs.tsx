import { type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

export function TabsList({
  children,
  className,
  ariaLabel,
}: {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'tabs inline-flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-muted/70 p-1',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function TabsTrigger({
  active,
  onClick,
  children,
  layoutId = 'active-tab-pill',
  className,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  layoutId?: string;
  className?: string;
  badge?: number | string;
}) {
  const reduced = useReducedMotion();
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'relative inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active
          ? 'text-primary-foreground'
          : 'text-muted-foreground hover:text-foreground',
        className,
      )}
    >
      {active && (
        <motion.span
          layoutId={layoutId}
          transition={
            reduced
              ? { duration: 0 }
              : { type: 'spring', stiffness: 420, damping: 32 }
          }
          className="absolute inset-0 rounded-lg bg-primary shadow-sm"
          aria-hidden="true"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-1.5">
        {children}
        {badge !== undefined && badge !== 0 && badge !== '' && (
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none',
              active
                ? 'bg-signal text-signal-foreground'
                : 'bg-signal/20 text-amber-800 dark:text-amber-300',
            )}
          >
            {badge}
          </span>
        )}
      </span>
    </button>
  );
}
