import { useState, type ReactNode } from 'react';
import {
  Activity,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Factory,
  Map as MapIcon,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { AppHeader } from './AppHeader';
import { Sheet } from '@/components';
import type { Actor, Shipment } from '@/services';
import { cn } from '@/lib/utils';

export type AdminPage =
  | 'tower'
  | 'orders'
  | 'shipments'
  | 'fleet'
  | 'inventory'
  | 'procurement';

const ADMIN_NAV: {
  id: AdminPage;
  label: string;
  icon: typeof Activity;
}[] = [
  { id: 'tower', label: 'Control Tower', icon: Activity },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'shipments', label: 'Shipments', icon: Truck },
  { id: 'fleet', label: 'Live Fleet', icon: MapIcon },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'procurement', label: 'Procurement', icon: Factory },
];

export function AdminLayout({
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
  page: AdminPage;
  onSelectPage: (next: AdminPage) => void;
  pendingOrders?: number;
  shipments: Shipment[];
  onTrackShipment: (id: string) => void;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const renderNavItems = (isCollapsed: boolean, closeMobile?: () => void) => (
    <nav className="flex flex-col gap-1 p-3" aria-label="Admin navigation">
      {ADMIN_NAV.map((item) => {
        const Icon = item.icon;
        const active = page === item.id;
        const showPending = item.id === 'orders' && pendingOrders > 0;
        const textLabel = showPending
          ? `${item.label} (${pendingOrders})`
          : item.label;

        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            title={isCollapsed ? textLabel : undefined}
            onClick={() => {
              onSelectPage(item.id);
              closeMobile?.();
            }}
            className={cn(
              'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active
                ? 'bg-navy-800 text-white shadow-sm dark:bg-signal dark:text-navy-900'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              isCollapsed && 'justify-center px-2',
            )}
          >
            <Icon
              className={cn(
                'h-4 w-4 shrink-0',
                active
                  ? 'text-signal dark:text-navy-900'
                  : 'text-muted-foreground group-hover:text-foreground',
              )}
              aria-hidden="true"
            />
            {!isCollapsed && (
              <span className="flex-1 truncate text-left">{textLabel}</span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <AppHeader
        actor={actor}
        live={live}
        shipments={shipments}
        onTrackShipment={onTrackShipment}
        onOpenMobileMenu={() => setMobileNavOpen(true)}
      />

      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={cn(
            'hidden lg:flex flex-col justify-between border-r border-border/80 bg-card/70 transition-all duration-200 shrink-0',
            collapsed ? 'w-[72px]' : 'w-60',
          )}
        >
          <div>
            <div
              className={cn(
                'flex items-center px-4 pt-4 pb-1',
                collapsed ? 'justify-center' : 'justify-between',
              )}
            >
              {!collapsed && (
                <small className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  admin portal
                </small>
              )}
              <button
                type="button"
                onClick={() => setCollapsed((c) => !c)}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {collapsed ? (
                  <ChevronRight className="h-4 w-4" />
                ) : (
                  <ChevronLeft className="h-4 w-4" />
                )}
              </button>
            </div>
            {renderNavItems(collapsed)}
          </div>

          {!collapsed && (
            <div className="m-3 rounded-xl border border-border/80 bg-muted/50 p-3 text-xs text-muted-foreground">
              <div className="font-semibold text-foreground">
                Control Tower Ops
              </div>
              <p className="mt-1 leading-relaxed">
                Real-time route dispatch, predictive stock &amp; mill supply.
              </p>
            </div>
          )}
        </aside>

        {/* Mobile Drawer */}
        <Sheet
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          side="left"
          title="Operations Menu"
          description="Admin portal"
        >
          {renderNavItems(false, () => setMobileNavOpen(false))}
        </Sheet>

        {/* Main Workspace */}
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mb-4 flex items-center gap-2 lg:hidden">
            <small className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              admin portal
            </small>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
