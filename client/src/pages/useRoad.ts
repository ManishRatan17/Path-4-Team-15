import { useQuery } from '@tanstack/react-query';
import { api } from '../services';
type Point = [number, number];
export function roadOptions(id: string, manual: boolean, version?: string) {
  return {
    queryKey: ['road', manual, id, version],
    queryFn: () =>
      api<{
        metres: number | null;
        points: Point[];
        checkpoints?: Point[];
      }>(manual ? '/shipments/routes/' + id : '/orders/' + id + '/route'),
    staleTime: Infinity,
  };
}

export function useRoad(id: string, manual: boolean, version?: string) {
  return useQuery(roadOptions(id, manual, version));
}
