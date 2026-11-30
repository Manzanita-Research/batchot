/**
 * Small things remembered in this browser: which labs are off, the best
 * score. Storage can be missing or refuse, and the game is fine without it.
 */
const PREFIX = "batchot."

export const read = <A>(key: string, fallback: A): A => {
  try {
    const raw = globalThis.localStorage?.getItem(PREFIX + key)
    return raw === null || raw === undefined ? fallback : (JSON.parse(raw) as A)
  } catch {
    return fallback
  }
}

export const write = (key: string, value: unknown): void => {
  try {
    globalThis.localStorage?.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Nothing to do. It was a convenience.
  }
}
