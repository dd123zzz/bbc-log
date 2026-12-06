import type { WriteOp } from '../../data/repo.ts';
import type { Person, Settings, ThemePref } from '../../types.ts';

export function savePeopleOps(
  uid: string,
  people: Person[],
  selfId: string,
  accessRevision = 0,
): WriteOp[] {
  const ids = new Set<string>();
  const normalizedPeople = people.map(({ id, name, initials, email }) => {
    const person = { id, name, initials };
    if (!person.name.trim()) throw new Error('Enter a name');
    if (ids.has(person.id)) throw new Error('Duplicate person ID');
    ids.add(person.id);
    if (email === undefined) return person;
    const normalized = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(normalized)) {
      throw new Error('Enter a valid email address');
    }
    return { ...person, email: normalized };
  });
  if (!ids.has(selfId)) throw new Error('Self must be one of the people');

  return [
    {
      kind: 'set',
      path: 'users/' + uid,
      merge: true,
      data: { directory: { people: normalizedPeople, selfId, accessRevision }, v: 1 },
    },
  ];
}

export function saveThemeOps(uid: string, theme: ThemePref): WriteOp[] {
  if (theme !== 'system' && theme !== 'light' && theme !== 'dark') {
    throw new RangeError('Choose System, Light, or Dark');
  }
  return [{ kind: 'set', path: 'users/' + uid, merge: true, data: { theme, v: 1 } }];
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
