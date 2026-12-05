import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, LargeTitle, ListGroup, ListRow, Sheet } from '../components/index.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import { useUid } from '../hooks/useBags.ts';
import { useOrders } from '../hooks/useOrders.ts';
import { usePeopleSetup } from '../hooks/usePeople.ts';
import { makeUsageCtx } from '../hooks/useUsage.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Person } from '../types.ts';
import { ErrorText, Field } from './sheets/fields.tsx';
import './views.css';

interface PersonSheetProps {
  person: Person | null;
  isSelf: boolean;
  removalBlocked: string | null;
  onSave: (fields: Omit<Person, 'id'>) => Promise<void>;
  onRemove: () => Promise<void>;
  onClose: () => void;
}

function PersonSheet({
  person,
  isSelf,
  removalBlocked,
  onSave,
  onRemove,
  onClose,
}: PersonSheetProps) {
  const [name, setName] = useState(person?.name ?? '');
  const [initials, setInitials] = useState(person?.initials ?? '');
  const [email, setEmail] = useState(person?.email ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function perform(write: () => Promise<void>) {
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await write();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save People');
      setPending(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    void perform(() =>
      onSave({
        name: cleanName,
        initials:
          initials.trim().toUpperCase() ||
          cleanName
            .split(/\s+/)
            .map((word) => word[0])
            .join('')
            .slice(0, 2)
            .toUpperCase(),
        ...(cleanEmail ? { email: cleanEmail } : {}),
      }),
    );
  }

  return (
    <Sheet
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      title={person ? 'Edit person' : 'Add person'}
    >
      <form className="sheet-form" onSubmit={save} noValidate>
        <Field label="Name">
          {(id) => (
            <input
              id={id}
              className="field__input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          )}
        </Field>
        <Field label="Initials">
          {(id) => (
            <input
              id={id}
              className="field__input"
              value={initials}
              onChange={(event) => setInitials(event.target.value)}
            />
          )}
        </Field>
        <Field label="Email">
          {(id) => (
            <input
              id={id}
              className="field__input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          )}
        </Field>
        <ErrorText message={error} />
        {person && !isSelf && removalBlocked && <p className="hint">{removalBlocked}</p>}
        <div className="actions">
          <Button type="submit" disabled={pending}>
            Save person
          </Button>
          {person && !isSelf && (
            <Button
              variant="secondary"
              className="btn--danger"
              disabled={pending || !!removalBlocked}
              onClick={() => void perform(onRemove)}
            >
              Remove person
            </Button>
          )}
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

export default function PeopleView() {
  const uid = useUid();
  const repo = useRepo();
  const { settings, loading, error } = usePeopleSetup();
  const { orders, loading: ordersLoading, error: ordersError } = useOrders();
  const [edit, setEdit] = useState<Person | 'new' | null>(null);
  const { selfId } = settings;
  const person = edit && edit !== 'new' ? edit : null;
  const isSelf = person !== null && person.id === selfId;
  const removalBlocked =
    person && orders.some((order) => order.participants.includes(person.id))
      ? person.name + ' appears in an order and cannot be removed.'
      : ordersLoading || ordersError
        ? 'Order history must load before a person can be removed.'
        : null;

  return (
    <>
      <Link to="/settings" className="back-link">
        ‹ Settings
      </Link>
      <LargeTitle title="People">
        <Button disabled={!selfId} onClick={() => setEdit('new')}>
          Add person
        </Button>
      </LargeTitle>
      <ErrorText message={error} />
      {loading && <p className="empty">Loading…</p>}
      {settings.people.length > 0 && (
        <Card>
          <ListGroup aria-label="People">
            {settings.people.map((entry) => (
              <ListRow
                key={entry.id}
                title={entry.name}
                detail={entry.email}
                trailing={entry.initials}
                onClick={() => setEdit(entry)}
              />
            ))}
          </ListGroup>
        </Card>
      )}
      {edit && selfId && (
        <PersonSheet
          person={person}
          isSelf={isSelf}
          removalBlocked={removalBlocked}
          onClose={() => setEdit(null)}
          onSave={async (fields) => {
            const id = person?.id ?? makeUsageCtx(uid).newId();
            const next = { id, ...fields };
            const people = person
              ? settings.people.map((entry) => (entry.id === id ? next : entry))
              : [...settings.people, next];
            await repo.commit(savePeopleOps(uid, people, selfId));
          }}
          onRemove={async () => {
            if (!person || isSelf || removalBlocked) return;
            const people = settings.people.filter((entry) => entry.id !== person.id);
            await repo.commit(savePeopleOps(uid, people, selfId));
          }}
        />
      )}
    </>
  );
}
