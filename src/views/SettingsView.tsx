import { useEffect, useState } from 'react';
import { PASSWORD_RESET_MESSAGE, useAuth } from '../auth/AuthProvider.tsx';
import { takeSignOutNotice } from '../auth/signOutNotice.ts';
import {
  Button,
  Card,
  LargeTitle,
  ListGroup,
  ListRow,
  SegmentedControl,
} from '../components/index.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import { useUid } from '../hooks/useBags.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { saveThemeOps } from '../lib/writes/settings.ts';
import type { ThemePref } from '../types.ts';
import JoinLedger from './JoinLedger.tsx';
import { ErrorText } from './sheets/fields.tsx';
import './views.css';

const appearanceOptions: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function SettingsView() {
  const repo = useRepo();
  const uid = useUid();
  const { demo, user, resetPassword, signOut } = useAuth();
  const { settings, loading, error } = usePeople();
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [accountAction, setAccountAction] = useState<'reset' | 'sign-out' | null>(null);
  const [accountStatus, setAccountStatus] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  // A sign-out that could not finish reloads the page, so its reason arrives after boot.
  const [signOutNotice, setSignOutNotice] = useState<string | null>(null);
  useEffect(() => {
    const notice = takeSignOutNotice();
    if (notice) setSignOutNotice(notice);
  }, []);

  async function updateAccount(action: 'reset' | 'sign-out') {
    if (accountAction || !user) return;
    setAccountAction(action);
    setAccountError(null);
    setAccountStatus(null);
    setSignOutNotice(null);
    try {
      if (action === 'reset') {
        await resetPassword(user.email);
        setAccountStatus(PASSWORD_RESET_MESSAGE);
      } else {
        await signOut();
      }
    } catch (cause) {
      setAccountError(cause instanceof Error ? cause.message : 'Could not update your account');
    } finally {
      setAccountAction(null);
    }
  }

  async function changeTheme(theme: ThemePref) {
    if (pending || theme === settings.theme) return;
    setPending(true);
    setSaveError(null);
    try {
      await repo.commit(saveThemeOps(uid, theme));
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Could not save appearance');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <LargeTitle title="Settings" />
      <Card className="settings-card">
        <ListGroup>
          <ListRow
            title="Appearance"
            actions={
              <SegmentedControl
                options={appearanceOptions}
                value={settings.theme}
                onChange={(theme) => void changeTheme(theme)}
                label="Appearance"
                disabled={loading || !!error}
              />
            }
          />
          <ListRow title="People" to="/settings/people" />
          <JoinLedger />
          <ListRow title="Import inventory" detail="From Google Sheets or CSV" to="/import" />
          {!demo && user && (
            <ListRow
              title="Account"
              detail={<span className="settings-email">{user.email}</span>}
              actions={
                <div className="actions settings-account-actions">
                  <Button
                    variant="secondary"
                    disabled={!!accountAction}
                    onClick={() => void updateAccount('reset')}
                  >
                    Change password
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!!accountAction}
                    onClick={() => void updateAccount('sign-out')}
                  >
                    Sign out
                  </Button>
                </div>
              }
            />
          )}
        </ListGroup>
      </Card>
      <ErrorText message={error?.message ?? saveError} />
      {accountStatus && (
        <p className="hint" role="status">
          {accountStatus}
        </p>
      )}
      <ErrorText message={accountError ?? signOutNotice} />
    </>
  );
}
