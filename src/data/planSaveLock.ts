export const PLAN_ALREADY_SAVED = 'This plan was already saved.';

export async function withPlanSaveLock<T>(key: string, save: () => T | Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  // The repository still checks for an existing order when the browser cannot coordinate tabs.
  return locks ? locks.request(`bbc-log:plan-save:${key}`, save) : save();
}
