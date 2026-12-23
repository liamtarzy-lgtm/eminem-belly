// This tab can be suspended or reloaded while Apple has focus. Remember
// only who initiated the handoff, never an Apple credential or URL fragment.
const key = "songranker.appleMusic.pending";
const lifetime = 10 * 60_000;

export function beginHandoff(accountId: string) {
  window.sessionStorage.setItem(key, JSON.stringify({
    accountId, expires: Date.now() + lifetime, page: window.location.pathname,
  }));
}

export function endHandoff() {
  try { window.sessionStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
}

// A dismissed dialog should stay closed. A late approval is still valid
// if the same person opens either music action within the return window.
export function dismissHandoff(accountId: string) {
  if (!pendingHandoff(accountId)) return;
  try {
    const pending = JSON.parse(window.sessionStorage.getItem(key)!);
    window.sessionStorage.setItem(key, JSON.stringify({ ...pending, page: null }));
  } catch { endHandoff(); }
}

export function pendingHandoff(accountId: string, samePage = false) {
  try {
    const item = window.sessionStorage.getItem(key);
    if (!item) return false;
    const pending = JSON.parse(item);
    const remaining = pending?.expires - Date.now();
    return pending?.accountId === accountId && remaining > 0 && remaining <= lifetime &&
      (!samePage || pending.page === window.location.pathname);
  } catch {
    return false;
  }
}
