import { useState } from 'react';
import { Card, LargeTitle, ListGroup, ListRow, SegmentedControl } from '../components/index.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import { useUid } from '../hooks/useBags.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { saveThemeOps } from '../lib/writes/settings.ts';
import type { ThemePref } from '../types.ts';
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
  const { settings, loading, error } = usePeople();
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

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
          <ListRow title="Import inventory" detail="From Google Sheets or CSV" to="/import" />
        </ListGroup>
      </Card>
      <ErrorText message={error?.message ?? saveError} />
    </>
  );
}
