import { type ReactNode } from 'react';
import { Package, ShoppingBag, Truck } from 'lucide-react';
import { AppHeader } from './AppHeader';
import type { Actor, Shipment } from '@/services';
import { cn } from '@/lib/utils';

export type CustomerPage = 'shop' | 'orders' | 'shipments';

const CUSTOMER_NAV: {
  id: CustomerPage;
  label: string;
  icon: typeof ShoppingBag;
}[] = [
  { id: 'shop', label: 'Shop', icon: ShoppingBag },
  { id: 'orders', label: 'Orders', icon: Package },
  { id: 'shipments', label: 'Shipments', icon: Truck },
];

export function CustomerLayout({
  actor,
  live,
  page,
  onSelectPage,
  pendingOrders = 0,
  shipments,
  onTrackShipment,
  children,
}: {
  actor: Actor;
  live: boolean;
  page: CustomerPage;
  onSelectPage: (next: CustomerPage) => void;
  pendingOrders?: number;
  shipments: Shipment[];
  onTrackShipment: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <AppHeader
        actor={actor}
        live={live}
        shipments={shipments}
        onTrackShipment={onTrackShipment}
      />

      {/* Top Navigation Bar */}
      <div className="border-b border-border/80 bg-card/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <nav
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Customer navigation"
          >
            {CUSTOMER_NAV.map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              const label =
                item.id === 'orders' && pendingOrders > 0
                  ? `${item.label} (${pendingOrders})`
                  : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectPage(item.id)}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-navy-800 text-white shadow-sm dark:bg-signal dark:text-navy-900'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </nav>
          <small className="hidden text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground sm:block">
            customer portal
          </small>
        </div>
      </div>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
