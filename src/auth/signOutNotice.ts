const KEY = 'bbc-log-sign-out-notice';
/** A notice left by a sign-out that reloaded the page. Older ones are stale and ignored. */
const MAX_AGE_MS = 5 * 60 * 1000;

export const BLOCKED_SIGN_OUT_MESSAGE =
  'Close other BBC Log tabs or the installed app, then sign out again.';
export const FAILED_SIGN_OUT_MESSAGE = 'Could not sign out. Please try again.';

/** Remembers a message across the reload that follows a sign-out attempt. Never throws. */
export function saveSignOutNotice(message: string, now = Date.now()) {
  try {
    globalThis.sessionStorage?.setItem(KEY, JSON.stringify({ message, at: now }));
  } catch {
    // Storage can be unavailable. The reload still restores a working client.
  }
}

/** Reads the saved message without forgetting it, so it is safe to call while rendering. */
export function peekSignOutNotice(now = Date.now()): string | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(KEY);
    if (!raw) return null;
    const saved: unknown = JSON.parse(raw);
    if (
      typeof saved === 'object' &&
      saved &&
      'message' in saved &&
      typeof saved.message === 'string' &&
      'at' in saved &&
      typeof saved.at === 'number' &&
      now - saved.at >= 0 &&
      now - saved.at <= MAX_AGE_MS
    ) {
      return saved.message;
    }
  } catch {
    // Treat unreadable storage as no notice.
  }
  return null;
}

export function clearSignOutNotice() {
  try {
    globalThis.sessionStorage?.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Returns the saved message once, then forgets it. */
export function takeSignOutNotice(now = Date.now()): string | null {
  const notice = peekSignOutNotice(now);
  clearSignOutNotice();
  return notice;
}
