import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ToastViewport, type ToastItem } from '@/components/ui/toast';

export type NotificationEvent = ToastItem & {
  read: boolean;
  entityId?: string;
};

type NotificationContextValue = {
  events: NotificationEvent[];
  unreadCount: number;
  flashedIds: Set<string>;
  pushEvent: (event: Omit<NotificationEvent, 'id' | 'read' | 'at'>, showToast?: boolean) => void;
  flashEntity: (id: string) => void;
  markAllRead: () => void;
  clearEvents: () => void;
};

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<NotificationEvent[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [flashedIds, setFlashedIds] = useState<Set<string>>(() => new Set());
  const timers = useRef(new Map<string, number>());

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const flashEntity = useCallback((id: string) => {
    if (!id) return;
    setFlashedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    window.setTimeout(() => {
      setFlashedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 1700);
  }, []);

  const pushEvent = useCallback(
    (
      event: Omit<NotificationEvent, 'id' | 'read' | 'at'>,
      showToast = true,
    ) => {
      const id = crypto.randomUUID();
      const at = new Date().toISOString();
      const entry: NotificationEvent = { ...event, id, read: false, at };

      setEvents((prev) => [entry, ...prev].slice(0, 25));
      if (event.entityId) flashEntity(event.entityId);

      if (showToast) {
        setToasts((prev) => [entry, ...prev].slice(0, 4));
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, 4200);
        timers.current.set(id, timer);
      }
    },
    [dismissToast, flashEntity],
  );

  const markAllRead = useCallback(() => {
    setEvents((prev) => prev.map((e) => ({ ...e, read: true })));
  }, []);

  const clearEvents = useCallback(() => {
    setEvents([]);
  }, []);

  const unreadCount = events.filter((e) => !e.read).length;

  return (
    <NotificationContext.Provider
      value={{
        events,
        unreadCount,
        flashedIds,
        pushEvent,
        flashEntity,
        markAllRead,
        clearEvents,
      }}
    >
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx)
    throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}
