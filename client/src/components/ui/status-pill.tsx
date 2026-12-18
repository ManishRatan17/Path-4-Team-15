import { Badge, type BadgeProps } from './badge';
import { cn } from '@/lib/utils';

type Tone = NonNullable<BadgeProps['variant']>;

function resolveTone(status: string): Tone {
  const s = status.toLowerCase();
  if (
    s.includes('deliver') ||
    s.includes('receiv') ||
    s.includes('closed') ||
    s === 'active' ||
    s === 'healthy' ||
    s === 'completed' ||
    s === 'approved' ||
    s === 'ok'
  ) {
    return 'success';
  }
  if (
    s.includes('transit') ||
    s.includes('out for') ||
    s.includes('dispatch') ||
    s.includes('process') ||
    s.includes('confirm') ||
    s.includes('assign') ||
    s.includes('open') ||
    s.includes('reserved') ||
    s.includes('incoming')
  ) {
    return 'info';
  }
  if (
    s.includes('cancel') ||
    s.includes('reject') ||
    s.includes('critical') ||
    s.includes('shortage') ||
    s.includes('stale') ||
    s.includes('overdue') ||
    s.includes('fail') ||
    s.includes('supply risk')
  ) {
    return 'danger';
  }
  if (
    s.includes('delay') ||
    s.includes('low') ||
    s.includes('pending') ||
    s.includes('placed') ||
    s.includes('created') ||
    s.includes('partial') ||
    s.includes('inspection') ||
    s.includes('draft') ||
    s.includes('paused')
  ) {
    return 'warning';
  }
  return 'default';
}

const dotColor: Record<Tone, string> = {
  default: 'bg-navy-600 dark:bg-navy-300',
  secondary: 'bg-muted-foreground',
  accent: 'bg-amber-500',
  success: 'bg-emerald-500',
  info: 'bg-blue-500',
  warning: 'bg-amber-500',
  danger: 'bg-red-500',
};

export function StatusPill({
  status,
  pulse = false,
  className,
}: {
  status: string;
  pulse?: boolean;
  className?: string;
}) {
  const tone = resolveTone(status);
  return (
    <Badge variant={tone} className={cn('gap-1.5', className)}>
      <span className="relative flex h-2 w-2" aria-hidden="true">
        {pulse && (
          <span
            className={cn(
              'absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping motion-reduce:hidden',
              dotColor[tone],
            )}
          />
        )}
        <span
          className={cn('relative inline-flex h-2 w-2 rounded-full', dotColor[tone])}
        />
      </span>
      {status}
    </Badge>
  );
}
