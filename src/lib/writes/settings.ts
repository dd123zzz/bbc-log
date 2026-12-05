import type { WriteOp } from '../../data/repo.ts';
import type { Person, Settings } from '../../types.ts';

export function savePeopleOps(uid: string, people: Person[], selfId: string): WriteOp[] {
  const ids = new Set<string>();
  for (const person of people) {
    if (!person.name.trim()) throw new Error('Enter a name');
    if (ids.has(person.id)) throw new Error('Duplicate person ID');
    ids.add(person.id);
    if (person.email !== undefined && !/^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(person.email)) {
      throw new Error('Enter a valid email address');
    }
  }

  return [
    {
      kind: 'set',
      path: 'users/' + uid,
      merge: true,
      data: { people, selfId, v: 1 },
    },
  ];
}

export function ensureSelf(settings: Settings, newId: () => string): Settings & { selfId: string } {
  if (settings.selfId) return { ...settings, selfId: settings.selfId };
  const selfId = newId();
  return {
    ...settings,
    selfId,
    people: [...settings.people, { id: selfId, name: 'Me', initials: 'ME' }],
  };
}
