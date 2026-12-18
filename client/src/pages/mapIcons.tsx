import { divIcon } from 'leaflet';
import { renderToStaticMarkup } from 'react-dom/server';
import { Truck, Warehouse, MapPin } from 'lucide-react';
function icon(symbol: typeof Truck, kind: string) {
  const Symbol = symbol;
  return divIcon({
    className: 'road-icon ' + kind,
    html: renderToStaticMarkup(<Symbol size={18} />),
    iconSize: [32, 32],
    iconAnchor: kind === 'truck' ? [16, 44] : [16, 16],
    popupAnchor: [0, -16],
  });
}
export const truck = icon(Truck, 'truck'),
  source = icon(Warehouse, 'origin'),
  destination = icon(MapPin, 'destination');
