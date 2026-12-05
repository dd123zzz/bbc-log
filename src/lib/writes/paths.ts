import type { MonthKey } from '../../types.ts';

export const bagPath = (uid: string, bagId: string): string => `users/${uid}/bags/${bagId}`;
export const bagsPath = (uid: string): string => `users/${uid}/bags`;
export const logPath = (uid: string, month: MonthKey): string => `users/${uid}/logs/${month}`;
export const logsPath = (uid: string): string => `users/${uid}/logs`;
