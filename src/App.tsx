import { HashRouter, Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom';
import ShelfView from './views/ShelfView.tsx';
import FreezerView from './views/FreezerView.tsx';
import OrdersView from './views/OrdersView.tsx';
import StatsView from './views/StatsView.tsx';
import SettingsView from './views/SettingsView.tsx';

const TABS = [
  { to: '/shelf', label: 'Shelf' },
  { to: '/freezer', label: 'Freezer' },
  { to: '/orders', label: 'Orders' },
  { to: '/stats', label: 'Stats' },
  { to: '/settings', label: 'Settings' },
];

export function AppLayout() {
  return (
    <>
      <Outlet />
      <nav aria-label="Main">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to}>
            {t.label}
          </NavLink>
        ))}
      </nav>
    </>
  );
}

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<Navigate to="/shelf" replace />} />
          <Route path="/shelf" element={<ShelfView />} />
          <Route path="/freezer" element={<FreezerView />} />
          <Route path="/orders" element={<OrdersView />} />
          <Route path="/stats" element={<StatsView />} />
          <Route path="/settings" element={<SettingsView />} />
          <Route path="*" element={<Navigate to="/shelf" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
