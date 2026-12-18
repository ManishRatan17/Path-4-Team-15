import { type ReactNode } from 'react';
import { Navigation, Truck } from 'lucide-react';
import { AppHeader } from './AppHeader';
import type { Actor, Shipment } from '@/services';
import { cn } from '@/lib/utils';

export function DeliveryLayout({
  actor,
  live,
  shipments,
  onTrackShipment,
  activeTab = 'route',
  onSelectTab,
  children,
}: {
  actor: Actor;
  live: boolean;
  shipments: Shipment[];
  onTrackShipment: (id: string) => void;
  activeTab?: 'route' | 'shipments';
  onSelectTab?: (tab: 'route' | 'shipments') => void;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <AppHeader
        actor={actor}
        live={live}
        shipments={shipments}
        onTrackShipment={onTrackShipment}
        compact={false}
      />

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-5 pb-28 sm:px-6">
        <div className="mb-3 flex items-center justify-between">
          <small className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Delivery person portal
          </small>
        </div>
        {children}
      </main>

      {/* Mobile-first Thumb-Friendly Bottom Tab Bar */}
      <nav
        aria-label="Driver navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-card/95 px-4 py-2 backdrop-blur-md shadow-[0_-4px_20px_rgba(11,31,58,0.08)]"
      >
        <div className="mx-auto grid max-w-md grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onSelectTab?.('route');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={cn(
              'flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeTab === 'route'
                ? 'bg-navy-800 text-white dark:bg-signal dark:text-navy-900'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground',
            )}
          >
            <Navigation className="h-4 w-4" />
            Today&apos;s Route
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectTab?.('shipments');
              document
                .getElementById('driver-shipments-section')
                ?.scrollIntoView({ behavior: 'smooth' });
            }}
            className={cn(
              'flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeTab === 'shipments'
                ? 'bg-navy-800 text-white dark:bg-signal dark:text-navy-900'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground',
            )}
          >
            <Truck className="h-4 w-4" />
            All Assigned ({shipments.length})
          </button>
        </div>
      </nav>
    </div>
  );
}
