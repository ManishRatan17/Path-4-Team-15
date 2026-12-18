import { useEffect, useState } from 'react';
import { TripStops } from './TripStops';
import { useRoad } from './useRoad';
import {
  CircleMarker,
  Tooltip,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMapEvents,
  useMap,
} from 'react-leaflet';
import { latLngBounds } from 'leaflet';
import { truck, source, destination } from './mapIcons';
import { Truck, Warehouse, MapPin } from 'lucide-react';
import { type Shipment } from '../services';
import { Button, Skeleton } from '@/components';
import 'leaflet/dist/leaflet.css';
import './map.css';

type Point = [number, number];
type Picker = { center: Point; point?: Point; select: (point: Point) => void };
type Route = { id: string; shipment?: Shipment; cities?: Shipment['cities'] };

export function Base() {
  const map = useMap();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return (
    <>
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        eventHandlers={{
          tileerror: () => setOffline(true),
          tileload: () => setOffline(false),
        }}
      />
      {offline && <span className="tile-error">Map tiles unavailable</span>}
    </>
  );
}

function Pin({ center, point, select }: Picker) {
  useMapEvents({ click: ({ latlng }) => select([latlng.lat, latlng.lng]) });
  return (
    <Marker
      position={point ?? center}
      icon={destination}
      title="Delivery point"
    />
  );
}

function RouteView({ id, shipment, cities }: Route) {
  const route = useRoad(
    id,
    !!shipment && !shipment.cod?.routeState,
    shipment?.routeVersion,
  );

  if (!route.data) {
    return route.error ? (
      <Button size="sm" variant="outline" onClick={() => route.refetch()}>
        Retry map
      </Button>
    ) : (
      <div className="space-y-2 py-2">
        <Skeleton className="h-60 w-full rounded-xl" />
        <p className="text-xs text-muted-foreground">Loading route…</p>
      </div>
    );
  }

  const { points, metres, checkpoints } = route.data;
  const stops = checkpoints ?? points;
  const intermediate = (shipment?.cities ?? cities)?.slice(1, -1);
  const checkpoint =
    checkpoints && shipment ? shipment.stops[shipment.position] : undefined;
  const gps = shipment?.gps;
  const current: Point = gps
    ? [gps.lat, gps.lng]
    : (stops[shipment?.position ?? 0] ?? stops[0]);

  return (
    <div className="space-y-2">
      <MapContainer
        key={shipment?.routeVersion}
        className="road-map"
        scrollWheelZoom={false}
        bounds={latLngBounds(points.length ? points : stops)}
        boundsOptions={{ padding: [45, 50], maxZoom: 16 }}
      >
        <Base />
        {points.length > 0 && (
          <>
            <Polyline
              positions={points}
              pathOptions={{ color: '#0B1F3A', weight: 7, opacity: 0.25 }}
            />
            <Polyline
              positions={points}
              pathOptions={{ color: '#2563EB', weight: 4.5, opacity: 0.9 }}
            />
          </>
        )}
        {intermediate?.map((c, i) => (
          <CircleMarker
            key={i}
            center={c.point}
            radius={6}
            pathOptions={{
              className: 'road-checkpoint',
              color: 'white',
              weight: 2,
              fillColor: c.reachedAt ? '#10B981' : '#1D3E6D',
              fillOpacity: 1,
            }}
          >
            <Tooltip direction="top">
              {c.name} · {c.reachedAt ? 'Reached' : 'Upcoming'}
            </Tooltip>
          </CircleMarker>
        ))}
        <TripStops stops={shipment?.itinerary} />
        <Marker position={stops[0]} icon={source} title="Warehouse">
          <Popup>
            {shipment?.tripId ? 'Shared route start' : 'Dispatch warehouse'}
          </Popup>
        </Marker>
        <Marker
          position={stops[stops.length - 1]}
          icon={destination}
          title="Destination"
        >
          <Popup>Delivery point</Popup>
        </Marker>
        <Marker
          position={current}
          icon={truck}
          title={
            checkpoint ? 'Last checkpoint: ' + checkpoint : 'Simulated truck'
          }
          zIndexOffset={500}
        >
          <Popup>
            {checkpoint ?? 'Simulated GPS · ' + (gps?.progress ?? 0) + '%'}
          </Popup>
        </Marker>
      </MapContainer>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="inline-flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <Warehouse className="h-3.5 w-3.5 text-emerald-600" /> Warehouse
          </span>
          <span className="inline-flex items-center gap-1">
            <Truck className="h-3.5 w-3.5 text-amber-500" /> Truck
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5 text-red-600" /> Destination
          </span>
        </span>
        {metres ? (
          <span className="font-mono">
            OSRM · {(metres / 1000).toFixed(1)} km
          </span>
        ) : (
          <Button size="sm" variant="outline" onClick={() => route.refetch()}>
            Retry road route
          </Button>
        )}
        <span>
          {checkpoint
            ? 'Last checkpoint · ' + checkpoint
            : gps
              ? gps.progress +
                '% · ' +
                new Date(gps.at).toLocaleTimeString('en-IN')
              : shipment?.status === 'Dispatched'
                ? 'Leaving warehouse'
                : 'At warehouse'}
        </span>
      </div>
    </div>
  );
}

export default function MapView(props: Picker | Route) {
  if ('id' in props) return <RouteView key={props.id} {...props} />;
  return (
    <MapContainer
      className="road-map picker"
      center={props.center}
      zoom={13}
      scrollWheelZoom={false}
    >
      <Base />
      <Pin {...props} />
    </MapContainer>
  );
}
