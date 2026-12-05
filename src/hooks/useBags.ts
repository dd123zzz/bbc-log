import { useMemo } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useCollection } from '../data/RepoProvider.tsx';
import { bagsPath, logsPath } from '../lib/writes/paths.ts';
import type { Bag, MonthLog } from '../types.ts';

export function useUid(): string {
  return useAuth().user?.uid ?? 'demo';
}

export function useBags(): { bags: Bag[]; loading: boolean; error: Error | null } {
  const uid = useUid();
  const { data, loading, error } = useCollection<Bag>(bagsPath(uid));
  const bags = useMemo(() => Object.values(data), [data]);
  return { bags, loading, error };
}

export function useLogs(): { months: Record<string, MonthLog>; loading: boolean } {
  const uid = useUid();
  const { data, loading } = useCollection<MonthLog>(logsPath(uid));
  return { months: data, loading };
}
