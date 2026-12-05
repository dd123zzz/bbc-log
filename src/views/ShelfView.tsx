import { useState } from 'react';
import {
  Button,
  Card,
  Fab,
  LargeTitle,
  ListGroup,
  ListRow,
  SegmentedControl,
  Sheet,
} from '../components/index.ts';

export default function ShelfView() {
  const [open, setOpen] = useState(false);
  const [where, setWhere] = useState<'shelf' | 'frozen'>('shelf');
  return (
    <>
      <LargeTitle title="Shelf" />
      <Card>
        <ListGroup>
          <ListRow title="Sample row one" detail="Placeholder detail" trailing="12.0 g" />
          <ListRow title="Sample row two" detail="Placeholder detail" trailing="18.5 g" />
          <ListRow title="Sample row three" detail="Placeholder detail" trailing="20.0 g" />
        </ListGroup>
      </Card>
      <Fab aria-label="Log brew" onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Log brew">
        <SegmentedControl
          label="Source"
          value={where}
          onChange={setWhere}
          options={[
            { value: 'shelf', label: 'Shelf' },
            { value: 'frozen', label: 'Frozen' },
          ]}
        />
        <Button onClick={() => setOpen(false)}>Save</Button>
      </Sheet>
    </>
  );
}
