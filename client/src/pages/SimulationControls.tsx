import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, Play } from 'lucide-react';
import { api, type Simulation } from '../services';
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
    <div className="simulation row">
      <div>
        <b>Fleet Simulation Controls</b>
        <p role="status">
          {data
            ? (data.paused ? 'Paused' : 'Running') +
              ' · ' +
              data.multiplier +
              '× · Simulated shipments only'
            : 'Loading simulation…'}
        </p>
      </div>
      {data && (
        <div className="row">
          <div className="rates" role="group" aria-label="Simulation speed">
            {[1, 10, 60, 100].map((multiplier) => (
              <button
                key={multiplier}
                aria-pressed={multiplier === data.multiplier}
                disabled={change.isPending}
                onClick={() => {
                  if (multiplier !== data.multiplier)
                    change.mutate({ multiplier });
                }}
              >
                {multiplier}×
              </button>
            ))}
          </div>
          <button
            disabled={change.isPending}
            onClick={() => change.mutate({ paused: !data.paused })}
          >
            {data.paused ? (
              <>
                <Play size={15} />
                Resume
              </>
            ) : (
              <>
                <Pause size={15} />
                Pause
              </>
            )}
          </button>
        </div>
      )}
      {(change.error || error) && (
        <p role="alert">{(change.error ?? error)?.message}</p>
      )}
    </div>
  );
}
