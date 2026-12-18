import { Layers } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Brand({
  compact = false,
  inverted = false,
  className,
}: {
  compact?: boolean;
  inverted?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-signal text-navy-900 shadow-sm">
        <Layers className="h-5 w-5 stroke-[2.25]" aria-hidden="true" />
      </span>
      {!compact && (
        <div className="flex flex-col leading-none">
          <span
            className={cn(
              'font-display text-base font-extrabold tracking-tight sm:text-lg',
              inverted ? 'text-white' : 'text-foreground',
            )}
          >
            Dunder Mifflin
          </span>
          <span
            className={cn(
              'mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em]',
              inverted ? 'text-amber-300/90' : 'text-muted-foreground',
            )}
          >
            Paper &amp; Freight
          </span>
        </div>
      )}
    </div>
  );
}
