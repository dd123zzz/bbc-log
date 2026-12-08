import { useId, useState } from 'react';
import { Button, ListRow } from '../components/index.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import {
  approveInviteOps,
  cancelInviteOps,
  createInviteOps,
  formatInviteCode,
  newInviteCode,
  rejectInviteOps,
  reopenInviteOps,
  revokeAccessOps,
} from '../lib/access/index.ts';
import { hasApprovedGrant, hasBoundClaim } from '../lib/access/grants.ts';
import type { Invite, Order, Person, Settings } from '../types.ts';
import { ErrorText } from './sheets/fields.tsx';

interface PeopleAccessProps {
  person: Person;
  settings: Settings;
  invite?: Invite;
  ownerUid: string;
  ownerName: string;
  disabled: boolean;
  onEdit: () => void;
  perform: (write: () => Promise<void>) => Promise<void>;
}

type Outcome = { kind: 'pending' | 'done' | 'error'; text: string } | null;

function makeInviteCode() {
  const randomBytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  let index = 0;
  return newInviteCode(() => randomBytes[index++] / 256);
}

function InviteCode({
  invite,
  disabled,
  cancel,
}: {
  invite: Invite;
  disabled: boolean;
  cancel: () => void;
}) {
  const [feedback, setFeedback] = useState('');
  const code = formatInviteCode(invite.code);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback('Code copied.');
    } catch {
      setFeedback('Select the code to copy it.');
    }
  }

  async function share() {
    const { origin, pathname } = window.location;
    try {
      await navigator.share({
        text: `Join my BBC Log: sign up at ${origin + pathname}, then enter code ${code}`,
      });
      setFeedback('');
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        setFeedback('Could not share. Copy the code to send it.');
      }
    }
  }

  return (
    <div className="person-access">
      <p>Invited</p>
      <code className="invite-code">{code}</code>
      <div className="actions person-access__actions">
        <Button variant="secondary" onClick={() => void copy()}>
          Copy
        </Button>
        {typeof navigator.share === 'function' && (
          <Button variant="secondary" onClick={() => void share()}>
            Share
          </Button>
        )}
        <Button variant="secondary" disabled={disabled} onClick={cancel}>
          Cancel
        </Button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </div>
  );
}

export default function PeopleAccess({
  person,
  settings,
  invite,
  ownerUid,
  ownerName,
  disabled,
  onEdit,
  perform,
}: PeopleAccessProps) {
  const repo = useRepo();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const claimNoteId = useId();

  // Access decisions wait for the server, so the owner sees whether they really took effect.
  function decide(
    steps: { pending: string; done: string; failed: string },
    write: () => Promise<boolean>,
  ) {
    if (outcome?.kind === 'pending') return;
    void perform(async () => {
      setOutcome({ kind: 'pending', text: steps.pending });
      try {
        setOutcome((await write()) ? { kind: 'done', text: steps.done } : null);
      } catch (cause) {
        const reason = cause instanceof Error && cause.message ? ' ' + cause.message : '';
        setOutcome({ kind: 'error', text: steps.failed + reason });
      }
    });
  }

  async function ownerOrders() {
    return Object.values(
      await repo.getCollection<Order>('orders', { where: [['ownerUid', '==', ownerUid]] }),
    );
  }

  function add() {
    void perform(() =>
      repo.commit(
        createInviteOps(ownerUid, ownerName, person, makeInviteCode(), new Date().toISOString()),
      ),
    );
  }

  function approve(claimed: Invite) {
    decide(
      {
        pending: `Approving ${person.name}. Waiting for the server to confirm…`,
        done: `Access approved for ${person.name}. The server confirmed it.`,
        failed: `Access was not approved for ${person.name}.`,
      },
      async () => {
        const orders = await ownerOrders();
        const ops = approveInviteOps(ownerUid, claimed, settings, orders);
        const count = orders.filter((order) => order.participants.includes(person.id)).length;
        if (
          window.confirm(
            `Approve unverified account email ${claimed.claimedEmail ?? 'unknown'}? BBC Log does not check that this email belongs to ${person.name}. Only continue if you have confirmed with ${person.name} directly. It will give this account read access to ${count} orders for ${person.name}.`,
          )
        ) {
          await repo.commit(ops, { awaitServer: true });
          return true;
        }
        return false;
      },
    );
  }

  function revoke() {
    if (!invite) return;
    decide(
      {
        pending: `Revoking access for ${person.name}. Waiting for the server to confirm…`,
        done: `Access revoked for ${person.name}. The server confirmed it.`,
        failed: `Access was not revoked for ${person.name}.`,
      },
      async () => {
        const orders = await ownerOrders();
        if (!window.confirm(`Revoke read access for ${person.name}?`)) return false;
        await repo.commit(revokeAccessOps(ownerUid, person, settings, orders, invite), {
          awaitServer: true,
        });
        return true;
      },
    );
  }

  function reject(claimed: Invite) {
    decide(
      {
        pending: `Rejecting ${person.name}'s claim. Waiting for the server to confirm…`,
        done: `Claim rejected for ${person.name}. The server confirmed it.`,
        failed: `The claim was not rejected for ${person.name}.`,
      },
      async () => {
        await repo.commit(rejectInviteOps(claimed), { awaitServer: true });
        return true;
      },
    );
  }

  let access;
  if (person.uid) {
    const email = invite && hasApprovedGrant(invite) ? invite.claimedEmail : undefined;
    access = (
      <div className="person-access">
        <p>Approved{email && <> · {email}</>}</p>
        <Button variant="secondary" disabled={disabled || !invite} onClick={revoke}>
          Revoke access
        </Button>
      </div>
    );
  } else if (invite?.status === 'claimed' && hasBoundClaim(invite)) {
    access = (
      <div className="person-access">
        <p>{`Unverified account email: ${invite.claimedEmail}`}</p>
        <p id={claimNoteId}>
          {`BBC Log doesn't check this email. Before approving, confirm with ${person.name} directly (in person or by message) that it is their account.`}
        </p>
        <div className="actions person-access__actions">
          <Button
            disabled={disabled}
            aria-describedby={claimNoteId}
            onClick={() => approve(invite)}
          >
            Approve
          </Button>
          <Button variant="secondary" disabled={disabled} onClick={() => reject(invite)}>
            Reject
          </Button>
        </div>
      </div>
    );
  } else if (
    invite &&
    (invite.status === 'claimed' || (invite.status === 'approved' && !hasApprovedGrant(invite)))
  ) {
    access = (
      <div className="person-access">
        <p>Ask {person.name} to claim the invite again before approving access.</p>
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() => void perform(() => repo.commit(reopenInviteOps(invite)))}
        >
          Reopen invite
        </Button>
        {invite.status === 'claimed' && (
          <Button variant="secondary" disabled={disabled} onClick={() => reject(invite)}>
            Reject
          </Button>
        )}
      </div>
    );
  } else if (invite?.status === 'open') {
    access = (
      <InviteCode
        key={invite.code}
        invite={invite}
        disabled={disabled}
        cancel={() => void perform(() => repo.commit(cancelInviteOps(invite)))}
      />
    );
  } else {
    access = (
      <div className="person-access">
        <p>No access</p>
        <div className="actions person-access__actions">
          <Button variant="secondary" disabled={disabled} onClick={add}>
            Invite
          </Button>
          {(invite?.status === 'rejected' || invite?.status === 'revoked') && (
            <Button
              variant="secondary"
              disabled={disabled}
              onClick={() => void perform(() => repo.commit(reopenInviteOps(invite)))}
            >
              Reopen invite
            </Button>
          )}
        </div>
      </div>
    );
  }

  const status = outcome && (
    <div className="person-access person-access--status">
      {outcome.kind === 'error' ? (
        <ErrorText message={outcome.text} />
      ) : (
        <p role="status">{outcome.text}</p>
      )}
    </div>
  );

  return (
    <ListRow
      title={person.name}
      detail={person.email}
      trailing={person.initials}
      onClick={onEdit}
      actions={
        <>
          {access}
          {status}
        </>
      }
    />
  );
}
