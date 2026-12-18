import { divIcon } from 'leaflet';
import { renderToStaticMarkup } from 'react-dom/server';
import { Truck, Warehouse, MapPin } from 'lucide-react';

function icon(symbol: typeof Truck, kind: string) {
  const Symbol = symbol;
  return divIcon({
    className: 'road-icon ' + kind,
    html: renderToStaticMarkup(<Symbol size={18} strokeWidth={2.25} />),
    iconSize: [34, 34],
    iconAnchor: kind === 'truck' ? [17, 45] : [17, 17],
    popupAnchor: [0, -18],
  });
}

export const truck = icon(Truck, 'truck'),
  source = icon(Warehouse, 'origin'),
  destination = icon(MapPin, 'destination');
