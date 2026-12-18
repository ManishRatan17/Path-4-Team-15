import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  Truck,
} from 'lucide-react';
import { Brand } from '@/components/Brand';
import { Avatar, Button, StatusPill } from '@/components';
import { useTheme } from '@/contexts/ThemeContext';
import { useNotifications } from '@/contexts/NotificationContext';
import { logout, type Actor, type Shipment } from '@/services';
import { cn } from '@/lib/utils';

export function AppHeader({
  actor,
  live,
  shipments = [],
  onTrackShipment,
  onOpenMobileMenu,
  compact = false,
  leftSlot,
}: {
  actor: Actor;
  live: boolean;
  shipments?: Shipment[];
  onTrackShipment?: (id: string) => void;
  onOpenMobileMenu?: () => void;
  compact?: boolean;
  leftSlot?: ReactNode;
}) {
  const { resolved, toggle } = useTheme();
  const { events, unreadCount, markAllRead, clearEvents } = useNotifications();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const matches = query.trim()
    ? shipments
        .filter((s) =>
          (s._id + ' ' + s.stops.join(' ') + ' ' + (s.cod?.company ?? ''))
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
        .slice(0, 6)
    : [];

  return (
    <header className="sticky top-0 z-30 border-b border-navy-700/60 bg-navy-800 text-white shadow-sm backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-navy-100 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}
          {leftSlot}
          <Brand inverted compact={compact} />
        </div>

        {/* Global Shipment Search */}
        {onTrackShipment && !compact && (
          <div className="relative hidden max-w-sm flex-1 md:block">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-200"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches[0]) {
                  onTrackShipment(matches[0]._id);
                  setQuery('');
                }
              }}
              placeholder="Jump to shipment ID or route…"
              aria-label="Global shipment search"
              className="h-9 w-full rounded-lg border border-white/15 bg-white/10 pl-9 pr-3 text-xs text-white placeholder:text-navy-200 focus:border-signal focus:bg-navy-900 focus:outline-none focus:ring-2 focus:ring-signal/50"
            />
            {searchFocused && query.trim() && (
              <div className="absolute left-0 right-0 top-11 z-40 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-elevated">
                {matches.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">
                    No matching shipments found.
                  </p>
                ) : (
                  matches.map((s) => (
                    <button
                      key={s._id}
                      type="button"
                      onMouseDown={() => {
                        onTrackShipment(s._id);
                        setQuery('');
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-muted"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Truck className="h-3.5 w-3.5 text-signal" />
                          <span className="truncate">
                            {s.stops[0]} → {s.stops.at(-1)}
                          </span>
                        </div>
                        <code className="block truncate font-mono text-[11px] text-muted-foreground">
                          {s._id}
                        </code>
                      </div>
                      <StatusPill status={s.receivedAt ? 'Received' : s.status} />
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Socket.IO Live Status Badge - preserves exact text for tests */}
          <span
            className={cn(
              'inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
              live
                ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-400/30 bg-amber-500/15 text-amber-200',
            )}
          >
            {live ? '● Live' : '○ Reconnecting'}
          </span>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggle}
            aria-label={
              resolved === 'dark'
                ? 'Switch to light theme'
                : 'Switch to dark theme'
            }
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-navy-100 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
          >
            {resolved === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>

          {/* Notifications Bell */}
          <div className="relative" ref={bellRef}>
            <button
              type="button"
              onClick={() => {
                setBellOpen((o) => !o);
                if (!bellOpen && unreadCount > 0) markAllRead();
              }}
              aria-label={`Notifications (${unreadCount} unread)`}
              aria-expanded={bellOpen}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-navy-100 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-signal px-1 text-[10px] font-bold text-navy-900">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 top-11 z-40 w-80 max-w-[90vw] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-elevated">
                <div className="flex items-center justify-between border-b border-border/70 pb-2">
                  <span className="font-display text-sm font-bold">
                    Live event feed
                  </span>
                  {events.length > 0 && (
                    <button
                      type="button"
                      onClick={clearEvents}
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>
                <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">
                  {events.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      Socket.IO connected. Real-time dispatches, GPS milestones,
                      and orders will appear here.
                    </p>
                  ) : (
                    events.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-border/60 bg-muted/40 p-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {ev.title}
                          </span>
                          {ev.at && (
                            <span className="shrink-0 text-[10px] text-muted-foreground">
                              {new Date(ev.at).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                        {ev.description && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {ev.description}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Avatar Menu + Direct Sign Out */}
          <div className="relative flex items-center gap-1.5" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 py-1 pl-1 pr-2.5 text-left hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
            >
              <Avatar name={actor.name} role={actor.role} className="h-7 w-7 text-[11px]" />
              <span className="hidden text-xs font-semibold text-white sm:inline">
                {actor.name}
              </span>
              <ChevronDown className="hidden h-3.5 w-3.5 text-navy-200 sm:inline" />
            </button>

            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={logout}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/10 text-white hover:bg-red-500/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
            >
              <LogOut className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-11 z-40 w-56 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-elevated">
                <div className="border-b border-border/70 px-3 py-2">
                  <p className="text-sm font-bold text-foreground">
                    {actor.name}
                  </p>
                  <p className="text-xs capitalize text-muted-foreground">
                    {actor.role === 'delivery' ? 'Delivery person' : actor.role}{' '}
                    portal
                  </p>
                </div>
                <div className="pt-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={logout}
                    className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
