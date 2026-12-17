import { clientEnv } from '../lib/env';
export type Actor = { role: 'admin' | 'customer' | 'delivery'; name: string };
export type Shipment = {
  _id: string;
  customer?: string;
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
export type Options = {
  routes: Record<string, string[]>;
  people: (Actor & { _id: string })[];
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
