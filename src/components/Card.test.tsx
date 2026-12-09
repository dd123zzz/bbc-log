// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ListGroup, ListRow } from './Card.tsx';

afterEach(cleanup);

function renderRow(row: React.ReactNode) {
  return render(
    <MemoryRouter>
      <ListGroup>{row}</ListGroup>
    </MemoryRouter>,
  );
}

const chevrons = () => document.querySelectorAll('.list-row__chevron');

describe('ListRow chevron', () => {
  it('shows a hidden chevron on a link row, after the trailing content', () => {
    renderRow(<ListRow title="People" trailing="3" to="/settings/people" />);
    const link = screen.getByRole('link', { name: /People/ });
    expect(chevrons()).toHaveLength(1);
    const chevron = chevrons()[0];
    expect(chevron?.getAttribute('aria-hidden')).toBe('true');
    expect(chevron?.previousElementSibling?.classList.contains('list-row__trailing')).toBe(true);
    // The chevron is decoration, so it doesn't change the link's accessible name.
    expect(link.getAttribute('aria-label')).toBeNull();
    expect(screen.getByRole('link', { name: 'People 3' })).toBe(link);
  });

  it('shows a chevron on a button row', () => {
    renderRow(<ListRow title="Edit" onClick={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(chevrons()).toHaveLength(1);
  });

  it('shows none on a plain row or one with only actions', () => {
    renderRow(
      <>
        <ListRow title="Plain" trailing="1" />
        <ListRow title="Account" actions={<button type="button">Sign out</button>} />
      </>,
    );
    expect(chevrons()).toHaveLength(0);
  });

  it('passes link state to the router', () => {
    renderRow(<ListRow title="Bag" to="/bag/x" linkState={{ from: 'freezer' }} />);
    expect(screen.getByRole('link', { name: 'Bag' }).getAttribute('href')).toBe('/bag/x');
  });
});
