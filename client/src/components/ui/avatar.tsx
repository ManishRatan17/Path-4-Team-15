import { cn } from '@/lib/utils';

export function Avatar({
  name,
  role,
  className,
}: {
  name: string;
  role?: string;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  const roleStyle =
    role === 'admin'
      ? 'bg-navy-800 text-amber-300 border-amber-400/40'
      : role === 'delivery'
        ? 'bg-emerald-700 text-white border-emerald-400/40'
        : 'bg-blue-700 text-white border-blue-400/40';

  return (
    <span
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-bold tracking-wider shadow-sm',
        roleStyle,
        className,
      )}
      aria-hidden="true"
    >
      {initials || 'DM'}
    </span>
  );
}
