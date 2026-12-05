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
