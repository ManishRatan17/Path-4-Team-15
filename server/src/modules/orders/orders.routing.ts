import { lookupPincode } from 'india-post-pincode';
import { Failure } from '../../common/failure.js';
import { type Site } from '../inventory/inventory.schema.js';

import { warehouses } from '../inventory/warehouse.model.js';
export async function destinationFor(pin: string) {
  const location = /^[1-9]\d{5}$/.test(pin) ? lookupPincode(pin) : null;
  if (
    !location ||
    location.latitude == null ||
    location.longitude == null ||
    location.latitude < 6 ||
    location.latitude > 38 ||
    location.longitude < 68 ||
    location.longitude > 98
  )
    throw new Failure(
      400,
      'Enter a valid Indian delivery PIN with available coordinates.',
    );
  const rad = Math.PI / 180;
  const lat = location.latitude * rad,
    lon = location.longitude * rad;
  const active = await warehouses();
  if (!active.length) throw new Failure(409, 'No warehouses available.');
  function distance({ latitude: a, longitude: b }: (typeof active)[number]) {
    return (
      Math.sin((a * rad - lat) / 2) ** 2 +
      Math.cos(lat) * Math.cos(a * rad) * Math.sin((b * rad - lon) / 2) ** 2
    );
  }
  const nearest = active.reduce((best, s) =>
    distance(s) < distance(best) ? s : best,
  )._id;
  const destination = location.district
    .replace(/^Ahmadabad$/i, 'Ahmedabad')
    .replace(/^Bengaluru Urban$/i, 'Bengaluru');
  return {
    pin,
    nearest,
    destination,
    pinCenter: [location.latitude, location.longitude] as [number, number],
  };
}
export function eligible(nearest: Site): Site[] {
  return nearest === 'Bengaluru' ? [nearest] : [nearest, 'Bengaluru'];
}
export function customerRoute(origin: Site, destination: string) {
  return [origin, destination];
}
