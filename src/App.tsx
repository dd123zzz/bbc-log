import { startTransition, useEffect, useState } from 'react';
import {
  createHashRouter,
  createRoutesFromElements,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
} from 'react-router-dom';
import { TabBar } from './components/index.ts';
import ShelfView from './views/ShelfView.tsx';
import FreezerView from './views/FreezerView.tsx';
import OrderEditorView from './views/OrderEditorView.tsx';
import OrderView from './views/OrderView.tsx';
import OrderPlanView from './views/OrderPlanView.tsx';
import OrdersView from './views/OrdersView.tsx';
import StatsView from './views/StatsView.tsx';
import BagView from './views/BagView.tsx';
import ImportView from './views/ImportView.tsx';
import BalancesView from './views/BalancesView.tsx';
import PeopleView from './views/PeopleView.tsx';
import SettingsView from './views/SettingsView.tsx';

export function AppLayout() {
  return (
    <>
      <main className="page">
        <Outlet />
      </main>
      <TabBar />
    </>
  );
}

const routes = createRoutesFromElements(
  <Route element={<AppLayout />}>
    <Route index element={<Navigate to="/shelf" replace />} />
    <Route path="/shelf" element={<ShelfView />} />
    <Route path="/freezer" element={<FreezerView />} />
    <Route path="/orders" element={<OrdersView />} />
    <Route path="/balances" element={<BalancesView />} />
    <Route path="/orders/plan" element={<OrderPlanView />} />
    <Route path="/orders/new" element={<OrderEditorView />} />
    <Route path="/orders/:id" element={<OrderView />} />
    <Route path="/orders/:id/edit" element={<OrderEditorView />} />
    <Route path="/stats" element={<StatsView />} />
    <Route path="/bag/:id" element={<BagView />} />
    <Route path="/import" element={<ImportView />} />
    <Route path="/settings" element={<SettingsView />} />
    <Route path="/settings/people" element={<PeopleView />} />
    <Route path="*" element={<Navigate to="/shelf" replace />} />
  </Route>,
);

export default function App() {
  const [router, setRouter] = useState<ReturnType<typeof createHashRouter> | null>(null);

  useEffect(() => {
    const next = createHashRouter(routes);
    startTransition(() => setRouter(next));
    return () => next.dispose();
  }, []);

  return router && <RouterProvider router={router} />;
}
