import { Outlet } from 'react-router-dom';

export function DeliveryLayout() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <span className="font-semibold">Dunder Mifflin — Delivery Portal</span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-4">
        <Outlet />
      </main>
    </div>
  );
}
