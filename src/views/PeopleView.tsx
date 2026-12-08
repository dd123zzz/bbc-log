import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button, Card, LargeTitle, ListGroup, ListRow, Sheet } from '../components/index.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import { useUid } from '../hooks/useBags.ts';
import { useOwnerInvites } from '../hooks/useInvites.ts';
import { useOrders } from '../hooks/useOrders.ts';
import { usePeopleSetup } from '../hooks/usePeople.ts';
import { makeUsageCtx } from '../hooks/useUsage.ts';
import { hasApprovedGrant } from '../lib/access/grants.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Invite, Person } from '../types.ts';
import PeopleAccess from './PeopleAccess.tsx';
import { ErrorText, Field } from './sheets/fields.tsx';
import './views.css';

interface PersonSheetProps {
  person: Person | null;
  isSelf: boolean;
  removalBlocked: string | null;
  onSave: (fields: Omit<Person, 'id' | 'uid'>) => Promise<void>;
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

function inviteForPerson(invites: Invite[], person: Person) {
  const matching = invites
    .filter((invite) => invite.personId === person.id)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (person.uid) {
    return matching.find((invite) => hasApprovedGrant(invite) && invite.claimedUid === person.uid);
  }
  return (
    matching.find((invite) => invite.status === 'claimed') ??
    matching.find((invite) => invite.status === 'open') ??
    matching.find((invite) => invite.status === 'approved' && !hasApprovedGrant(invite)) ??
    matching.find((invite) => invite.status === 'rejected' || invite.status === 'revoked')
  );
}

export default function PeopleView() {
  const uid = useUid();
  const repo = useRepo();
  const { settings, loading, error } = usePeopleSetup();
  const { orders, loading: ordersLoading, error: ordersError } = useOrders();
  const { user } = useAuth();
  const invitation = useOwnerInvites();
  const invites = Object.values(invitation.data);
  const [edit, setEdit] = useState<string | null>(null);
  const [accessPending, setAccessPending] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const { selfId } = settings;
  const self = settings.people.find((entry) => entry.id === selfId);
  const ownerName =
    self && self.name !== 'Me' ? self.name : user?.displayName || user?.email || 'Me';
  const person = settings.people.find((entry) => entry.id === edit) ?? null;
  const isSelf = person !== null && person.id === selfId;
  const personHasAccess =
    person &&
    (person.uid ||
      invites.some(
        (invite) =>
          invite.personId === person.id &&
          (invite.status === 'open' || invite.status === 'claimed'),
      ));
  const removalBlocked =
    person && orders.some((order) => order.participants.includes(person.id))
      ? person.name + ' appears in an order and cannot be removed.'
      : ordersLoading || ordersError || invitation.loading || invitation.error
        ? 'Order and invite history must load before a person can be removed.'
        : personHasAccess
          ? 'Cancel the invitation or revoke access before removing this person.'
          : null;

  // `release` frees the page while a write is still queued, so one offline action cannot lock it.
  const accessRun = useRef(0);
  async function performAccess(write: (release: () => void) => Promise<void>) {
    if (accessPending || edit) return;
    const run = ++accessRun.current;
    const release = () => {
      if (accessRun.current === run) setAccessPending(false);
    };
    setAccessPending(true);
    setAccessError(null);
    try {
      await write(release);
    } catch (cause) {
      setAccessError(cause instanceof Error ? cause.message : 'Could not change ledger access.');
    } finally {
      release();
    }
  }

  return (
    <>
      <Link to="/settings" className="back-link">
        ‹ Settings
      </Link>
      <LargeTitle title="People">
        <Button disabled={!selfId || accessPending} onClick={() => setEdit('new')}>
          Add person
        </Button>
      </LargeTitle>
      <ErrorText message={error} />
      <ErrorText message={invitation.error?.message ?? accessError} />
      {loading && <p className="empty">Loading…</p>}
      {settings.people.length > 0 && (
        <Card>
          <ListGroup aria-label="People">
            {settings.people.map((entry) => {
              const onEdit = () => {
                if (!accessPending) setEdit(entry.id);
              };
              return entry.id === selfId ? (
                <ListRow
                  key={entry.id}
                  title={entry.name}
                  detail={entry.email}
                  trailing={entry.initials}
                  onClick={onEdit}
                />
              ) : (
                <PeopleAccess
                  key={entry.id}
                  person={entry}
                  settings={settings}
                  invite={inviteForPerson(invites, entry)}
                  ownerUid={uid}
                  ownerName={ownerName}
                  disabled={accessPending || !!edit || invitation.loading || !!invitation.error}
                  onEdit={onEdit}
                  perform={performAccess}
                />
              );
            })}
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
            await repo.commit(savePeopleOps(uid, people, selfId, settings.accessRevision));
          }}
          onRemove={async () => {
            if (!person || isSelf || removalBlocked) return;
            const people = settings.people.filter((entry) => entry.id !== person.id);
            await repo.commit(savePeopleOps(uid, people, selfId, settings.accessRevision));
          }}
        />
      )}
    </>
  );
}
