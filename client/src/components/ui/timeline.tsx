import { motion, useReducedMotion } from 'framer-motion';
import { Check, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';

export type TimelineStep = {
  label: string;
  at?: string;
  done: boolean;
  current?: boolean;
};

export function ShipmentTimeline({
  steps,
  progress,
  compact = false,
}: {
  steps: TimelineStep[];
  progress: number;
  compact?: boolean;
}) {
  const reduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, progress));

  return (
    <div className="space-y-4">
      {/* Animated horizontal track with moving truck */}
      <div className="relative pt-7 pb-1">
        <div
          className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={Math.round(clamped)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Shipment progress"
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-navy-700 via-info to-emerald-500"
            initial={reduced ? false : { width: 0 }}
            animate={{ width: `${clamped}%` }}
            transition={{ duration: reduced ? 0 : 0.65, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
        <motion.div
          className="absolute top-0 -translate-x-1/2 flex items-center justify-center"
          initial={reduced ? false : { left: '0%' }}
          animate={{ left: `${Math.max(4, Math.min(96, clamped))}%` }}
          transition={{ duration: reduced ? 0 : 0.65, ease: [0.22, 1, 0.36, 1] }}
          aria-hidden="true"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-signal text-signal-foreground shadow-sm">
            <Truck className="h-3.5 w-3.5" />
          </div>
        </motion.div>
      </div>

      {/* Vertical milestone list */}
      {!compact && (
        <ol className="relative space-y-3 pl-6">
          <div
            className="absolute left-[11px] top-2 bottom-2 w-0.5 bg-border"
            aria-hidden="true"
          />
          {steps.map((step) => (
            <li key={step.label} className="relative flex items-start justify-between gap-4">
              <span
                className={cn(
                  'absolute -left-6 mt-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors',
                  step.done
                    ? 'border-emerald-500 bg-emerald-500 text-white'
                    : step.current
                      ? 'border-signal bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'border-border bg-card text-muted-foreground',
                )}
                aria-hidden="true"
              >
                {step.done ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                )}
              </span>
              <span
                className={cn(
                  'text-sm font-semibold',
                  step.done
                    ? 'text-foreground'
                    : step.current
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-muted-foreground',
                )}
              >
                {step.label}
              </span>
              <time className="text-xs text-muted-foreground tabular-nums">
                {step.at ? new Date(step.at).toLocaleString('en-IN') : 'Pending'}
              </time>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
