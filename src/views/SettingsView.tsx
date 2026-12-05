import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';

export default function SettingsView() {
  return (
    <>
      <LargeTitle title="Settings" />
      <Card>
        <ListGroup>
          <ListRow title="People" to="/settings/people" />
          <ListRow title="Import inventory" detail="From Google Sheets or CSV" to="/import" />
        </ListGroup>
      </Card>
    </>
  );
}
