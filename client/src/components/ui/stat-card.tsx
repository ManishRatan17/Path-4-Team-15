import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react';
import { Card } from './card';
import { CountUp } from './motion';
import { cn } from '@/lib/utils';

export function StatCard({
  label,
  value,
  displayValue,
  prefix = '',
  suffix = '',
  decimals = 0,
  icon: Icon,
  trend,
  trendLabel,
  tone = 'default',
  onClick,
  className,
}: {
  label: string;
  value?: number;
  displayValue?: ReactNode;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  icon?: LucideIcon;
  trend?: number;
  trendLabel?: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info';
  onClick?: () => void;
  className?: string;
}) {
  const iconColors: Record<string, string> = {
    default: 'bg-navy-100 text-navy-800 dark:bg-navy-800 dark:text-amber-400',
    success: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300',
    warning: 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300',
    danger: 'bg-red-100 text-red-700 dark:bg-red-950/80 dark:text-red-300',
    info: 'bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300',
  };

  const Comp = onClick ? 'button' : 'div';

  return (
    <Card
      className={cn(
        'relative overflow-hidden transition-all duration-150',
        onClick &&
          'hover:-translate-y-0.5 hover:border-signal/60 hover:shadow-elevated cursor-pointer',
        className,
      )}
    >
      <Comp
        type={onClick ? 'button' : undefined}
        onClick={onClick}
        className={cn(
          'flex w-full flex-col justify-between gap-3 p-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {label}
          </span>
          {Icon && (
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                iconColors[tone],
              )}
              aria-hidden="true"
            >
              <Icon className="h-4 w-4" />
            </span>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div className="font-display text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            {displayValue !== undefined ? (
              displayValue
            ) : (
              <CountUp
                value={value ?? 0}
                decimals={decimals}
                prefix={prefix}
                suffix={suffix}
              />
            )}
          </div>
          {(trend !== undefined || trendLabel) && (
            <span
              className={cn(
                'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold',
                trend !== undefined && trend < 0
                  ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
              )}
            >
              {trend !== undefined &&
                (trend < 0 ? (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                ) : (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ))}
              {trend !== undefined ? `${Math.abs(trend)}%` : ''}
              {trendLabel ? ` ${trendLabel}` : ''}
            </span>
          )}
        </div>
      </Comp>
    </Card>
  );
}
