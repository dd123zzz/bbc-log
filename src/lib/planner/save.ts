import type { WriteOp } from '../../data/repo.ts';
import type { Order, Person } from '../../types.ts';
import { saveOrderOps } from '../splits/index.ts';
import { savePeopleOps } from '../writes/settings.ts';

export function saveFirstPlannedOrderOps(
  uid: string,
  order: Order,
  selfId: string,
  people: Person[],
  options: Parameters<typeof saveOrderOps>[3],
): WriteOp[] {
  return [
    ...savePeopleOps(uid, people, selfId, options.access?.accessRevision),
    ...saveOrderOps(uid, order, selfId, { ...options, people }),
  ];
}
