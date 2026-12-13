/**
 * Demo mode identity: which fictional demo user this tab is acting as.
 * Only an ID is kept (in sessionStorage, per tab); there are no credentials.
 */
const KEY = "codeconquest.demoUser";
let current: string | null = read();

function read(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const demoIdentity = {
  get: (): string | null => current,
  set(id: string | null) {
    current = id;
    try {
      if (id) window.sessionStorage.setItem(KEY, id);
      else window.sessionStorage.removeItem(KEY);
    } catch {
      /* storage unavailable: keep it in memory */
    }
  },
};
