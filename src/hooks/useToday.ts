import { useEffect, useState } from 'react';
import type { DateKey } from '../types.ts';
import { dateKeyInZone } from '../lib/shelf/index.ts';

export const APP_TIME_ZONE = 'America/Los_Angeles';

export function useToday(): DateKey {
  const [today, setToday] = useState(() => dateKeyInZone(new Date(), APP_TIME_ZONE));
  useEffect(() => {
    const tick = () => setToday(dateKeyInZone(new Date(), APP_TIME_ZONE));
    const id = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return today;
}
