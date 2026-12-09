// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { equalAlloc, saveOrderOps } from '../lib/splits/index.ts';
import { bagPath } from '../lib/writes/paths.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Bag, Order, OrderItem } from '../types.ts';

afterEach(cleanup);

const item: OrderItem = {
  id: 'X',
  roaster: 'Test Roaster',
  name: 'Coffee X',
  bagGrams: 100,
  qty: 1,
  unitPrice: 40,
};

const order = (fields: Partial<Order> = {}): Order => ({
  id: 'order-1',
  title: 'Coffee order',
  seller: 'Roastful',
  status: 'ordered',
  ownerUid: 'demo',
  viewerUids: [],
  currency: 'USD',
  date: '2026-12-04',
  fxRate: 1,
  tariffPct: 0,
  items: [item],
  extras: [],
  participants: ['A'],
  alloc: { X: equalAlloc(item, ['A']) },
  payments: [],
  v: 1,
  ...fields,
});

/** An order as saved before sellers and statuses existed. */
const legacy = (fields: Partial<Order>): Order => {
  const full = order(fields);
  delete full.seller;
  delete full.status;
  return full;
};

async function seeded(...orders: Order[]): Promise<Repo> {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([
    ...savePeopleOps('demo', [{ id: 'A', name: 'A', initials: 'AA' }], 'A'),
    ...orders.flatMap((entry) =>
      saveOrderOps('demo', entry, 'A', {
        newBagId: () => 'bag-' + entry.id,
        existingBags: [],
      }),
    ),
  ]);
  return repo;
}

function renderAt(repo: Repo, path: string) {
  window.history.replaceState(null, '', '#' + path);
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
}

const bagsOf = async (repo: Repo) => repo.getCollection<Bag>('users/demo/bags');

it('lists Ordered and Received labels with "Seller · date · N items"', async () => {
  const repo = await seeded(
    order(),
    legacy({
      id: 'order-2',
      title: 'Old order',
      date: '2026-11-01',
    }),
  );
  renderAt(repo, '/orders');
  const list = await screen.findByRole('list', { name: 'Orders' });
  const [newer, older] = within(list).getAllByRole('link');
  expect(newer.textContent).toContain('Roastful · 2026-12-04 · 1 item');
  expect(within(newer).getByText('Ordered')).toBeTruthy();
  // Orders saved before sellers fall back to their title, and before status count as received.
  expect(older.textContent).toContain('Old order · 2026-11-01 · 1 item');
  // The date and item count each stay on one line, so "1 item" can't wrap mid-phrase.
  const nowrap = [...newer.querySelectorAll('.nowrap')].map((node) => node.textContent);
  expect(nowrap).toEqual(['2026-12-04', '1 item']);
  expect(within(older).getByText('Received')).toBeTruthy();
});

it('shows Ordered bags as on the way, and no receiving actions on someone else’s view', async () => {
  const repo = await seeded(order());
  renderAt(repo, '/orders/order-1');
  expect(await screen.findByText('Ordered')).toBeTruthy();
  expect(screen.getByText('Seller Roastful')).toBeTruthy();
  const bags = screen.getByRole('list', { name: 'My bags' });
  expect(within(bags).getByText('On the way')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Mark received' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Mark as not received' })).toBeNull();
});

it('moves a bag onto the Shelf before the receive save resolves, in one commit', async () => {
  const repo = await seeded(order());
  const real = repo.commit.bind(repo);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const commit = vi.fn(async (...args: Parameters<Repo['commit']>) => {
    await real(...args);
    await gate;
  });
  repo.commit = commit as Repo['commit'];

  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  const sheet = screen.getByRole('dialog', { name: 'Mark received' });
  fireEvent.change(within(sheet).getByLabelText('Received date'), {
    target: { value: '2027-01-03' },
  });
  const name = 'Test Roaster Coffee X';
  fireEvent.change(within(sheet).getByLabelText('Roast date for ' + name), {
    target: { value: '2026-12-30' },
  });
  fireEvent.change(within(sheet).getByLabelText('Peak starts on day for ' + name), {
    target: { value: '5' },
  });
  fireEvent.change(within(sheet).getByLabelText('Past peak starts on day for ' + name), {
    target: { value: '20' },
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save received' }));

  // The commit has not resolved: the sheet is still open and disabled...
  await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(
      within(sheet).getByRole<HTMLButtonElement>('button', { name: 'Save received' }).disabled,
    ).toBe(true),
  );
  // ...yet the bag is already on the Shelf.
  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  const shelf = await screen.findByRole('list', { name: 'Active bags' });
  expect(within(shelf).getByText('Test Roaster Coffee X')).toBeTruthy();

  await act(async () => release());
  expect(commit).toHaveBeenCalledTimes(1);
  const ops = commit.mock.calls[0][0];
  expect(ops).toHaveLength(2);
  expect(ops[0]).toMatchObject({
    kind: 'update',
    path: 'orders/order-1',
    fields: { status: 'received', receivedOn: '2027-01-03' },
  });
  const [saved] = Object.values(await bagsOf(repo));
  expect(saved).toMatchObject({
    roastDate: '2026-12-30',
    peakFromDays: 5,
    pastPeakFromDays: 20,
    purchased: '2027-01',
  });
  expect(saved.inTransit).toBeUndefined();
});

it('sends only the fields that were filled in, and keeps the sheet open on an invalid window', async () => {
  const repo = await seeded(order());
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  const sheet = screen.getByRole('dialog', { name: 'Mark received' });
  const name = 'Test Roaster Coffee X';
  fireEvent.change(within(sheet).getByLabelText('Peak starts on day for ' + name), {
    target: { value: '20' },
  });
  fireEvent.change(within(sheet).getByLabelText('Past peak starts on day for ' + name), {
    target: { value: '5' },
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save received' }));
  expect((await within(sheet).findByRole('alert')).textContent).toBe(
    'Peak must start before past peak',
  );
  expect(commit).not.toHaveBeenCalled();

  fireEvent.change(within(sheet).getByLabelText('Peak starts on day for ' + name), {
    target: { value: '' },
  });
  fireEvent.change(within(sheet).getByLabelText('Past peak starts on day for ' + name), {
    target: { value: '' },
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save received' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(commit).toHaveBeenCalledTimes(1);
  const [saved] = Object.values(await bagsOf(repo));
  expect(saved.roastDate).toBeNull();
  expect(saved.peakFromDays).toBeUndefined();
  expect(screen.getByRole('button', { name: 'Mark as not received' })).toBeTruthy();
});

it('undoes receiving for an unused order, putting its bags back on the way', async () => {
  const repo = await seeded(order({ status: 'received', receivedOn: '2026-12-08' }));
  renderAt(repo, '/orders/order-1');
  expect(await screen.findByText('Received Dec 8')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Mark as not received' }));
  expect(await screen.findByRole('button', { name: 'Mark received' })).toBeTruthy();
  expect(
    within(screen.getByRole('list', { name: 'My bags' })).getByText('On the way'),
  ).toBeTruthy();
  const [saved] = Object.values(await bagsOf(repo));
  expect(saved.inTransit).toBe(true);
});

it('rejects Mark as not received after a brew with a visible message', async () => {
  const repo = await seeded(order({ status: 'received', receivedOn: '2026-12-08' }));
  await repo.commit([
    { kind: 'update', path: bagPath('demo', 'bag-order-1'), fields: { consumedG: 15 } },
  ]);
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark as not received' }));
  expect((await screen.findByRole('alert')).textContent).toBe(
    'A bag from this order has already been used or frozen',
  );
  expect(commit).not.toHaveBeenCalled();
  expect(screen.getByText('Received Dec 8')).toBeTruthy();
});

/** Holds back the first snapshot of the bags collection until `release` is called. */
function holdBags(repo: Repo) {
  type Snapshot = Parameters<Parameters<Repo['subscribeCollection']>[1]>;
  const real = repo.subscribeCollection.bind(repo) as (
    path: string,
    cb: (...args: Snapshot) => void,
    opts?: { where?: unknown[] },
    onError?: (error: Error) => void,
  ) => () => void;
  const held: (() => void)[] = [];
  repo.subscribeCollection = ((
    path: string,
    cb: (...args: Snapshot) => void,
    opts?: { where?: unknown[] },
    onError?: (error: Error) => void,
  ) => {
    if (!path.endsWith('/bags')) return real(path, cb, opts, onError);
    let open = false;
    let latest: Snapshot | null = null;
    held.push(() => {
      open = true;
      if (latest) cb(...latest);
    });
    return real(
      path,
      (...args) => {
        latest = args;
        if (open) cb(...args);
      },
      opts,
      onError,
    );
  }) as Repo['subscribeCollection'];
  return { release: () => act(async () => held.forEach((release) => release())) };
}

it('disables Mark received until the bags have loaded', async () => {
  const repo = await seeded(order());
  const bags = holdBags(repo);
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders/order-1');
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Mark received' });
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(screen.queryByRole('dialog')).toBeNull();
  await bags.release();
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(commit).not.toHaveBeenCalled();
});

it('disables Mark as not received until the bags have loaded', async () => {
  const repo = await seeded(order({ status: 'received', receivedOn: '2026-12-08' }));
  const bags = holdBags(repo);
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders/order-1');
  const button = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Mark as not received',
  });
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(commit).not.toHaveBeenCalled();
  await bags.release();
  await waitFor(() => expect(button.disabled).toBe(false));
});

it('does not crash when a bag arrives while the receive sheet is open', async () => {
  const repo = await seeded(order());
  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  const sheet = screen.getByRole('dialog', { name: 'Mark received' });
  const extra: Bag = {
    ...(Object.values(await bagsOf(repo))[0] as Bag),
    id: 'bag-late',
    name: 'Late Coffee',
    orderRef: { orderId: 'order-1', itemId: 'late' },
  };
  await act(async () => {
    await repo.commit([
      {
        kind: 'set',
        path: bagPath('demo', 'bag-late'),
        data: extra as unknown as Record<string, unknown>,
      },
    ]);
  });
  const roast = await within(sheet).findByLabelText('Roast date for Test Roaster Late Coffee');
  fireEvent.change(roast, { target: { value: '2026-12-30' } });
  expect((roast as HTMLInputElement).value).toBe('2026-12-30');
});

it('removes a prefilled roast date and peak field that were cleared, and leaves blanks alone', async () => {
  const repo = await seeded(order());
  await repo.commit([
    {
      kind: 'update',
      path: bagPath('demo', 'bag-order-1'),
      fields: { roastDate: '2026-12-01', peakFromDays: 5 },
    },
  ]);
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  const sheet = screen.getByRole('dialog', { name: 'Mark received' });
  const name = 'Test Roaster Coffee X';
  expect(
    (within(sheet).getByLabelText('Peak starts on day for ' + name) as HTMLInputElement).value,
  ).toBe('5');
  fireEvent.change(within(sheet).getByLabelText('Roast date for ' + name), {
    target: { value: '' },
  });
  fireEvent.change(within(sheet).getByLabelText('Peak starts on day for ' + name), {
    target: { value: '' },
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save received' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const bagOp = commit.mock.calls[0][0][1];
  expect(bagOp).toMatchObject({
    kind: 'update',
    fields: { roastDate: null, peakFromDays: { __op: 'deleteField' } },
  });
  // The past-peak field was never set and never touched, so it isn't sent.
  expect(bagOp).not.toHaveProperty('fields.pastPeakFromDays');
  const [saved] = Object.values(await bagsOf(repo));
  expect(saved.roastDate).toBeNull();
  expect(saved.peakFromDays).toBeUndefined();
});

it('offers no way to undo receiving for an order from before receiving existed', async () => {
  const repo = await seeded(legacy({ id: 'order-2', title: 'Old order', date: '2026-11-01' }));
  renderAt(repo, '/orders/order-2');
  expect(await screen.findByText('Received')).toBeTruthy();
  expect(screen.getByRole('list', { name: 'My bags' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Mark as not received' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Mark received' })).toBeNull();
});

it('clears the undo error when navigating straight to another order', async () => {
  const repo = await seeded(
    order({ status: 'received', receivedOn: '2026-12-08' }),
    order({ id: 'order-2', title: 'Other order', status: 'received', receivedOn: '2026-12-08' }),
  );
  await repo.commit([
    { kind: 'update', path: bagPath('demo', 'bag-order-1'), fields: { consumedG: 15 } },
  ]);
  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark as not received' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/already been used/);

  await act(async () => {
    window.location.hash = '#/orders/order-2';
  });
  expect(await screen.findByRole('heading', { name: 'Other order' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Mark as not received' })).toBeTruthy();
});

const currentTab = () =>
  screen.getByRole('navigation', { name: 'Main' }).querySelector('[aria-current="page"]')
    ?.textContent;

it('opens an in-transit bag from its order with an Order back link and the Orders tab', async () => {
  const repo = await seeded(order());
  renderAt(repo, '/orders/order-1');
  const bags = await screen.findByRole('list', { name: 'My bags' });
  fireEvent.click(within(bags).getByRole('link'));
  const back = await screen.findByRole('link', { name: '‹ Order' });
  expect(back.getAttribute('href')).toBe('#/orders/order-1');
  expect(currentTab()).toBe('Orders');
  const stats = screen.getByText('Left').closest('dl') as HTMLElement;
  expect(within(stats).getByText('On the way')).toBeTruthy();
  expect(within(stats).getByText('Cost')).toBeTruthy();
  expect(within(stats).queryByText('Shelf')).toBeNull();
  expect(within(stats).queryByText('Frozen')).toBeNull();
  expect(screen.queryByRole('link', { name: '‹ Shelf' })).toBeNull();
  fireEvent.click(back);
  expect(await screen.findByRole('list', { name: 'My bags' })).toBeTruthy();
});

it('reaches an in-transit bag opened directly with an Order back link', async () => {
  const repo = await seeded(order());
  renderAt(repo, '/bag/bag-order-1');
  const back = await screen.findByRole('link', { name: '‹ Order' });
  expect(back.getAttribute('href')).toBe('#/orders/order-1');
});

it('keeps a received bag opened from its order on the Orders tab with Shelf stats', async () => {
  const repo = await seeded(order({ status: 'received', receivedOn: '2026-12-08' }));
  renderAt(repo, '/orders/order-1');
  fireEvent.click(within(await screen.findByRole('list', { name: 'My bags' })).getByRole('link'));
  expect((await screen.findByRole('link', { name: '‹ Order' })).getAttribute('href')).toBe(
    '#/orders/order-1',
  );
  expect(currentTab()).toBe('Orders');
  const stats = screen.getByText('Left').closest('dl') as HTMLElement;
  expect(within(stats).getByText('Shelf')).toBeTruthy();
  expect(screen.queryByText('On the way')).toBeNull();
});

it('does not clear a prefilled peak field that holds a malformed number', async () => {
  const repo = await seeded(order());
  await repo.commit([
    { kind: 'update', path: bagPath('demo', 'bag-order-1'), fields: { peakFromDays: 5 } },
  ]);
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  const sheet = screen.getByRole('dialog', { name: 'Mark received' });
  const input = within(sheet).getByLabelText('Peak starts on day for Test Roaster Coffee X');
  Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save received' }));
  expect((await within(sheet).findByRole('alert')).textContent).toBe(
    'Enter a whole number of days',
  );
  expect(commit).not.toHaveBeenCalled();
});

it('shows a late-arriving bag’s own roast date and peak days, and saving keeps them', async () => {
  const repo = await seeded(order());
  renderAt(repo, '/orders/order-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  const sheet = screen.getByRole('dialog', { name: 'Mark received' });
  const late: Bag = {
    ...(Object.values(await bagsOf(repo))[0] as Bag),
    id: 'bag-late',
    name: 'Late Coffee',
    orderRef: { orderId: 'order-1', itemId: 'late' },
    roastDate: '2026-12-01',
    peakFromDays: 5,
    pastPeakFromDays: 20,
  };
  await act(async () => {
    await repo.commit([
      {
        kind: 'set',
        path: bagPath('demo', 'bag-late'),
        data: late as unknown as Record<string, unknown>,
      },
    ]);
  });
  const name = 'Test Roaster Late Coffee';
  const value = (label: string) =>
    (within(sheet).getByLabelText(label + ' for ' + name) as HTMLInputElement).value;
  await within(sheet).findByLabelText('Roast date for ' + name);
  expect(value('Roast date')).toBe('2026-12-01');
  expect(value('Peak starts on day')).toBe('5');
  expect(value('Past peak starts on day')).toBe('20');

  fireEvent.click(within(sheet).getByRole('button', { name: 'Save received' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect((await bagsOf(repo))['bag-late']).toMatchObject({
    roastDate: '2026-12-01',
    peakFromDays: 5,
    pastPeakFromDays: 20,
  });
});
