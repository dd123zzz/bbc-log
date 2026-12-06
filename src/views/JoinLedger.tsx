import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/index.ts';
import { useDoc, useRepo } from '../data/RepoProvider.tsx';
import { useClaimedInvites } from '../hooks/useInvites.ts';
import { canClaim, claimInviteOps, isInviteCode, normalizeCode } from '../lib/access/index.ts';
import { hasApprovedGrant, hasBoundClaim } from '../lib/access/grants.ts';
import type { Invite } from '../types.ts';
import { ErrorText, Field } from './sheets/fields.tsx';

export default function JoinLedger() {
  const { user } = useAuth();
  const repo = useRepo();
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = normalizeCode(input);
  const preview = useDoc<Invite>(isInviteCode(code) ? 'invites/' + code : null);
  const claimed = useClaimedInvites();
  const invite = preview.data;

  async function join(me: NonNullable<typeof user>, openInvite: Invite) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await repo.commit(claimInviteOps(openInvite, me));
      setInput('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not join this ledger.');
    } finally {
      setPending(false);
    }
  }

  const ready = user && invite && canClaim(invite, user.uid);
  return (
    <li className="list-row join-ledger">
      <div className="list-row__main">
        <span className="list-row__title">Join a shared ledger</span>
        <div className="join-ledger__form">
          <Field label="Invite code">
            {(id) => (
              <input
                id={id}
                className="field__input"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                value={input}
                disabled={pending}
                onChange={(event) => {
                  setInput(event.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
          {preview.loading && <p role="status">Checking invite…</p>}
          {ready && (
            <>
              <p>
                From {invite.ownerName}, as {invite.personName}
              </p>
              <Button disabled={pending} onClick={() => void join(user, invite)}>
                Join
              </Button>
            </>
          )}
          {code && !preview.loading && !preview.error && !ready && (
            <p className="hint">
              {isInviteCode(code)
                ? 'This invite is unavailable.'
                : 'Enter the 12-character invite code.'}
            </p>
          )}
          <ErrorText message={error ?? preview.error?.message ?? claimed.error?.message ?? null} />
        </div>
        {Object.values(claimed.data).map((entry) => (
          <div className="join-ledger__status" key={entry.code} role="status">
            <p>
              From {entry.ownerName}, as {entry.personName}
            </p>
            <p>
              {hasApprovedGrant(entry)
                ? 'Approved'
                : entry.status === 'claimed' && hasBoundClaim(entry)
                  ? `Waiting for ${entry.ownerName} to approve`
                  : entry.status === 'claimed' || entry.status === 'approved'
                    ? 'Ask the owner to reopen the invite, then enter the code again.'
                    : 'Not approved'}
            </p>
          </div>
        ))}
      </div>
    </li>
  );
}
