// Local storage can be missing (server-side rendering in tests) or throw on every access, already when the
// page reads `localStorage` (site data blocked by privacy settings in some browsers and IDE webviews).
// JavaWiz must still start then, with its defaults, so these functions never throw.

/**
 * The text saved under `key`, or `null` when nothing is saved or local storage cannot be read.
 *
 *   readLocalStorage('layout')   // '1', or null
 */
export function readLocalStorage (key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

/** Saves `value` under `key`; does nothing when local storage is missing or refuses the write. */
export function writeLocalStorage (key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch {
    // Not saving only means the value is not restored after the next start.
  }
}
