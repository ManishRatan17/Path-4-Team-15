import { CircleMarker, Tooltip } from 'react-leaflet';
import type { Shipment } from '../services';
export function TripStops({ stops }: { stops: Shipment['itinerary'] }) {
  return (
    <>
      {stops?.map((s, i) => (
        <CircleMarker
          key={i}
          center={s.point}
          radius={7}
          pathOptions={{
            color: 'white',
            weight: 2,
            fillColor: s.done
              ? '#687c92'
              : s.kind === 'pickup'
                ? '#07695f'
                : '#ae412e',
            fillOpacity: 1,
          }}
        >
          <Tooltip>
            {i + 1}.{' '}
            {s.kind === 'drop'
              ? 'Delivery'
              : s.kind === 'pickup'
                ? 'Pickup'
                : 'Checkpoint'}{' '}
            · {s.label}
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  );
}
