import { NavLink, useLocation } from 'react-router-dom';
import { FreezerIcon, OrdersIcon, SettingsIcon, ShelfIcon, StatsIcon } from './icons.tsx';
import './TabBar.css';

const TABS = [
  { to: '/shelf', label: 'Shelf', Icon: ShelfIcon },
  { to: '/freezer', label: 'Freezer', Icon: FreezerIcon },
  { to: '/orders', label: 'Orders', Icon: OrdersIcon },
  { to: '/stats', label: 'Stats', Icon: StatsIcon },
  { to: '/settings', label: 'Settings', Icon: SettingsIcon },
];

export function TabBar() {
  const { pathname } = useLocation();
  const index = TABS.findIndex((t) => pathname === t.to || pathname.startsWith(`${t.to}/`));
  return (
    <nav className="tabbar" aria-label="Main">
      <div className="tabbar__inner">
        {index >= 0 && (
          <span
            className="tabbar__pill"
            aria-hidden="true"
            style={{ transform: `translateX(${index * 100}%)` }}
          />
        )}
        {TABS.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} className="tabbar__tab">
            <Icon />
            <span className="tabbar__label">{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
