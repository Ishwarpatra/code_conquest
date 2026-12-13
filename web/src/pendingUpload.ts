const prefix = "codeconquest:pending-upload:";
const graceMs = 2 * 60 * 1000;

export function markUploadPending(projectId: string, now = Date.now()): void {
  try {
    sessionStorage.setItem(`${prefix}${projectId}`, String(now));
  } catch {
    // Storage can be disabled; the project page still offers a manual reload.
  }
}

export function isUploadPending(projectId: string, now = Date.now()): boolean {
  try {
    const key = `${prefix}${projectId}`;
    const started = Number(sessionStorage.getItem(key));
    if (!Number.isFinite(started) || started <= 0) return false;
    if (now - started >= graceMs || now < started) {
      sessionStorage.removeItem(key);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function clearUploadPending(projectId: string): void {
  try {
    sessionStorage.removeItem(`${prefix}${projectId}`);
  } catch {
    // Storage can be disabled.
  }
}
