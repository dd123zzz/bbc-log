import { Link, useLocation } from 'react-router-dom';
import { FreezerIcon, OrdersIcon, SettingsIcon, ShelfIcon, StatsIcon } from './icons.tsx';
import { activeTabPath } from './navOrigin.ts';
import './TabBar.css';

const TABS = [
  { to: '/shelf', label: 'Shelf', Icon: ShelfIcon },
  { to: '/freezer', label: 'Freezer', Icon: FreezerIcon },
  { to: '/orders', label: 'Orders', Icon: OrdersIcon },
  { to: '/stats', label: 'Stats', Icon: StatsIcon },
  { to: '/settings', label: 'Settings', Icon: SettingsIcon },
];

export function TabBar() {
  const { pathname, state } = useLocation();
  // Some pages belong to a tab without living under its path (a bag, balances, import), so the
  // highlight is mapped rather than taken from NavLink's own URL match.
  const activePath = activeTabPath(
    pathname,
    state,
    TABS.map((t) => t.to),
  );
  const index = TABS.findIndex((t) => t.to === activePath);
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
          <Link
            key={to}
            to={to}
            className={`tabbar__tab${to === activePath ? ' active' : ''}`}
            aria-current={to === activePath ? 'page' : undefined}
          >
            <Icon />
            <span className="tabbar__label">{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
