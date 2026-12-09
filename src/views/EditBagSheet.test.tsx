// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { bagPath } from '../lib/writes/paths.ts';
import type { Bag } from '../types.ts';
import { EditBagSheet } from './sheets/EditBagSheet.tsx';

afterEach(cleanup);

const bag = (fields: Partial<Bag> = {}): Bag => ({
  id: 'Alpha',
  roaster: 'Datura',
  name: 'Alpha',
  distributor: 'Datura',
  roastDate: '2026-11-20',
  purchased: '2026-11',
  grams: 200,
  costCents: 2000,
  consumedG: 0,
  portions: {},
  note: '',
  archived: false,
  ...fields,
});

async function open(initial: Bag) {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([{ kind: 'set', path: bagPath('demo', initial.id), data: { ...initial } }]);
  const onClose = vi.fn();
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <EditBagSheet bag={initial} onClose={onClose} />
      </RepoProvider>
    </AuthProvider>,
  );
  return { repo, onClose };
}

const stored = async (repo: Awaited<ReturnType<typeof open>>['repo']) =>
  (await repo.getCollection<Bag>('users/demo/bags')).Alpha;

it('saves both peak fields', async () => {
  const { repo, onClose } = await open(bag());
  fireEvent.change(screen.getByLabelText('Peak starts on day'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Past peak starts on day'), { target: { value: '20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save bag' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(await stored(repo)).toMatchObject({ peakFromDays: 5, pastPeakFromDays: 20 });
});

it('prefills the fields and clearing one removes it', async () => {
  const { repo, onClose } = await open(bag({ peakFromDays: 5, pastPeakFromDays: 20 }));
  expect(screen.getByLabelText<HTMLInputElement>('Peak starts on day').value).toBe('5');
  fireEvent.change(screen.getByLabelText('Past peak starts on day'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save bag' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const saved = await stored(repo);
  expect(saved.peakFromDays).toBe(5);
  expect(saved.pastPeakFromDays).toBeUndefined();
});

it('leaves untouched blank peak fields alone', async () => {
  const { repo, onClose } = await open(bag());
  const commit = vi.spyOn(repo, 'commit');
  fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Espresso' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save bag' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(commit.mock.calls[0][0]).toEqual([
    {
      kind: 'update',
      path: 'users/demo/bags/Alpha',
      fields: { roastDate: '2026-11-20', note: 'Espresso' },
    },
  ]);
});

it('shows an error when peak is not before past peak', async () => {
  const { repo, onClose } = await open(bag());
  fireEvent.change(screen.getByLabelText('Peak starts on day'), { target: { value: '20' } });
  fireEvent.change(screen.getByLabelText('Past peak starts on day'), { target: { value: '20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save bag' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Peak must start before past peak');
  expect(onClose).not.toHaveBeenCalled();
  expect((await stored(repo)).peakFromDays).toBeUndefined();
});

it.each(['Peak starts on day', 'Past peak starts on day'])(
  'does not delete the saved value when %s holds a malformed number',
  async (label) => {
    const { repo, onClose } = await open(bag({ peakFromDays: 5, pastPeakFromDays: 20 }));
    const commit = vi.spyOn(repo, 'commit');
    const input = screen.getByLabelText<HTMLInputElement>(label);
    // A browser reports "5e" as an empty value with `validity.badInput` set.
    Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
    fireEvent.change(input, { target: { value: '' } });
    expect((await screen.findByRole('alert')).textContent).toBe('Enter a whole number of days');
    fireEvent.click(screen.getByRole('button', { name: 'Save bag' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Enter a whole number of days');
    expect(commit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(await stored(repo)).toMatchObject({ peakFromDays: 5, pastPeakFromDays: 20 });

    // Typing a valid number again clears the error and saves.
    Object.defineProperty(input, 'validity', { value: { badInput: false }, configurable: true });
    fireEvent.change(input, { target: { value: label.startsWith('Past') ? '30' : '6' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save bag' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  },
);
