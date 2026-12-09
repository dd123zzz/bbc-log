// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TabBar } from './TabBar.tsx';

afterEach(cleanup);

describe('TabBar', () => {
  it('renders five tabs and marks the current route', () => {
    render(
      <MemoryRouter initialEntries={['/orders']}>
        <TabBar />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'Orders' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Shelf' }).getAttribute('aria-current')).toBeNull();
  });

  it('follows the route', () => {
    render(
      <MemoryRouter initialEntries={['/stats']}>
        <TabBar />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Stats' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('TabBar highlight mapping', () => {
  const current = (initialEntries: Parameters<typeof MemoryRouter>[0]['initialEntries']) => {
    render(
      <MemoryRouter initialEntries={initialEntries}>
        <TabBar />
      </MemoryRouter>,
    );
    const marked = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(marked).toHaveLength(1);
    return marked[0]?.textContent;
  };

  it('highlights Shelf on a bag page opened any other way', () => {
    expect(current(['/bag/x'])).toBe('Shelf');
  });

  it('highlights Freezer on a bag page opened from the Freezer', () => {
    expect(current([{ pathname: '/bag/x', state: { from: 'freezer' } }])).toBe('Freezer');
  });

  it('highlights Orders on a bag page opened from its order', () => {
    expect(current([{ pathname: '/bag/x', state: { from: 'orders' } }])).toBe('Orders');
  });

  it('highlights Orders on /balances and Settings on /import', () => {
    expect(current(['/balances'])).toBe('Orders');
    cleanup();
    expect(current(['/import'])).toBe('Settings');
  });

  it('leaves a tab on its own route alone, and nothing on unknown routes', () => {
    expect(current(['/shelf'])).toBe('Shelf');
    cleanup();
    render(
      <MemoryRouter initialEntries={['/nowhere']}>
        <TabBar />
      </MemoryRouter>,
    );
    expect(document.querySelector('[aria-current]')).toBeNull();
    expect(document.querySelector('.tabbar__pill')).toBeNull();
  });

  it('slides the pill to the mapped tab and marks it active', () => {
    expect(current([{ pathname: '/bag/x', state: { from: 'freezer' } }])).toBe('Freezer');
    const pill = document.querySelector<HTMLElement>('.tabbar__pill');
    expect(pill?.style.transform).toBe('translateX(100%)');
    expect(screen.getByRole('link', { name: 'Freezer' }).classList.contains('active')).toBe(true);
    expect(screen.getByRole('link', { name: 'Shelf' }).classList.contains('active')).toBe(false);
  });

  it('still links each tab to its own list', () => {
    current(['/bag/x']);
    expect(screen.getByRole('link', { name: 'Freezer' }).getAttribute('href')).toBe('/freezer');
    expect(screen.getByRole('link', { name: 'Shelf' }).getAttribute('href')).toBe('/shelf');
  });
});
