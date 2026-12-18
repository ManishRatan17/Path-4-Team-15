import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gauge, Pause, Play } from 'lucide-react';
import { api, type Simulation } from '../services';
import { Button, Card, CardContent } from '@/components';
import { cn } from '@/lib/utils';

export function SimulationControls({ live }: { live: boolean }) {
  const cache = useQueryClient();
  const { data, error, refetch } = useQuery({
    queryKey: ['simulation'],
    queryFn: () => api<Simulation>('/shipments/simulation'),
    refetchInterval: live ? false : 5000,
  });

  const change = useMutation({
    mutationFn: (body: { multiplier: number } | { paused: boolean }) =>
      api<Simulation>('/shipments/simulation', 'PATCH', {
        ...body,
        revision: data?.revision,
      }),
    onSuccess: (next) =>
      cache.setQueryData<Simulation>(['simulation'], (old) =>
        old && old.revision > next.revision ? old : next,
      ),
    onError: () => void refetch(),
  });

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-4 py-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-100 text-navy-800 dark:bg-navy-800 dark:text-amber-400">
            <Gauge className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <b className="font-display text-sm font-bold text-foreground">
              Fleet Simulation Controls
            </b>
            <p role="status" className="text-xs text-muted-foreground">
              {data
                ? (data.paused ? 'Paused' : 'Running') +
                  ' · ' +
                  data.multiplier +
                  '× · Simulated shipments only'
                : 'Loading simulation…'}
            </p>
          </div>
        </div>

        {data && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className="rates inline-flex items-center gap-1 rounded-xl border border-border bg-muted/70 p-1"
              role="group"
              aria-label="Simulation speed"
            >
              {[1, 10, 60, 100].map((multiplier) => {
                const active = multiplier === data.multiplier;
                return (
                  <button
                    key={multiplier}
                    type="button"
                    aria-pressed={active}
                    disabled={change.isPending}
                    onClick={() => {
                      if (multiplier !== data.multiplier)
                        change.mutate({ multiplier });
                    }}
                    className={cn(
                      'rounded-lg px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-navy-800 text-white shadow-sm dark:bg-signal dark:text-navy-900'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {multiplier}×
                  </button>
                );
              })}
            </div>

            <Button
              variant={data.paused ? 'accent' : 'outline'}
              size="sm"
              disabled={change.isPending}
              onClick={() => change.mutate({ paused: !data.paused })}
            >
              {data.paused ? (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Resume
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </>
              )}
            </Button>
          </div>
        )}

        {(change.error || error) && (
          <p role="alert" className="w-full text-xs font-medium text-destructive">
            {(change.error ?? error)?.message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
