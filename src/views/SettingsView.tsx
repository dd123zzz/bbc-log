import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';

export default function SettingsView() {
  return (
    <>
      <LargeTitle title="Settings" />
      <Card>
        <ListGroup>
          <ListRow title="Import inventory" detail="From Google Sheets or CSV" to="/import" />
        </ListGroup>
      </Card>
      <br />
      <Card>
        <ListGroup>
          <ListRow title="Sample row one" detail="Placeholder detail" trailing="12.0 g" />
          <ListRow title="Sample row two" detail="Placeholder detail" trailing="18.5 g" />
          <ListRow title="Sample row three" detail="Placeholder detail" trailing="20.0 g" />
        </ListGroup>
      </Card>
    </>
  );
}
