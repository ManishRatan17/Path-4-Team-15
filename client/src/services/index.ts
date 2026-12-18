import { clientEnv } from '../lib/env';
export type Actor = {
  id: string;
  role: 'admin' | 'customer' | 'delivery';
  name: string;
};
export type Simulation = {
  multiplier: 1 | 10 | 60 | 100;
  paused: boolean;
  revision: number;
};
export type Fix = {
  simulatedAt?: string;
  lat: number;
  lng: number;
  progress: number;
  at: string;
  step: number;
};
export type Estimate = {
  multiplier?: number;
  paused?: boolean;
  demoEndsAt?: string | null;
  totalMetres: number;
  coveredMetres: number;
  remainingMetres: number;
  currentKph: number;
  estimatedKph: number;
  stopMinutes?: number;
  mode: 'default' | 'route' | 'recent' | 'stopped' | 'arrived' | 'delivered';
  at: string;
  arrival: string;
};
export type Shipment = {
  cities?: {
    distanceMarker?: boolean;
    name: string;
    point: [number, number];
    metres: number;
    progress: number;
    status: 'pending' | 'reached';
    reachedAt?: string;
  }[];
  tripId?: string;
  routeVersion?: string;
  waiting?: string;
  deadline?: string;
  itinerary?: {
    label: string;
    point: [number, number];
    kind: string;
    done: boolean;
    own?: boolean;
    atStop?: boolean;
    eta: string;
  }[];
  estimate?: Estimate;
  gps?: Fix;
  _id: string;
  customer?: string;
  cod?: {
    routeState?: string;
    origin?: string;
    nearest?: string;
    pin?: string;
    id: string;
    contact: string;
    company: string;
    address: string;
    phone: string;
    total: number;
    lines: { sku: string; quantity: number }[];
  };
  sku?: string;
  quantity?: number;
  transfer?: boolean;
  receivedAt?: string;
  driver?: string;
  status: string;
  position: number;
  stops: string[];
  eta: string;
  history: { at: string; label: string }[];
};
export type FleetTruck = Pick<
  Shipment,
  | '_id'
  | 'gps'
  | 'status'
  | 'estimate'
  | 'eta'
  | 'tripId'
  | 'routeVersion'
  | 'itinerary'
  | 'waiting'
> & {
  progress: number;
  members?: { id: string; destination: string }[];
  driverName: string;
  origin: string;
  destination: string;
  dispatchedAt?: string;
  checkpoint?: [number, number];
  orderId?: string;
  routeReady: boolean;
  source: 'simulated' | 'checkpoint' | 'real';
  staleAfterMs: number;
};
export type Options = {
  limits?: { km: number; minutes: number; capacity: number };
  routes: Record<string, string[]>;
  people: (Actor & { _id: string; driver?: { capacityReams?: number } })[];
};
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const token = sessionStorage.getItem('token');
  const response = await fetch(clientEnv.apiBaseUrl + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
    },
    body: JSON.stringify(body),
  });
  if (
    response.status === 401 &&
    token === sessionStorage.getItem('token') &&
    token
  )
    logout();
  if (!response.ok)
    throw Error(
      (await response.json().catch(() => null))?.error ||
        'Request failed. Try again.',
    );
  return response.json();
}
export function logout() {
  sessionStorage.removeItem('token');
  location.replace('/');
}
