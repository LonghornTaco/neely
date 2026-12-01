/** How long quitting waits for sessions and the hook server to close before quitting anyway. */
export const SHUTDOWN_TIMEOUT_MS = 10000

/** Resolves true when `p` settles (resolves or rejects) within `ms`, false on timeout. Never rejects. */
export function settleWithin(p: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms)
    const done = (): void => {
      clearTimeout(timer)
      resolve(true)
    }
    p.then(done, done)
  })
}
