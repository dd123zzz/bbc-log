import { useAuth } from '../auth/AuthProvider.tsx';
import { useCollection } from '../data/RepoProvider.tsx';
import type { Invite } from '../types.ts';

export function useOwnerInvites() {
  const uid = useAuth().user?.uid;
  return useCollection<Invite>(uid ? 'invites' : null, uid ? [['ownerUid', '==', uid]] : undefined);
}

export function useClaimedInvites() {
  const uid = useAuth().user?.uid;
  return useCollection<Invite>(
    uid ? 'invites' : null,
    uid ? [['claimedUid', '==', uid]] : undefined,
  );
}
