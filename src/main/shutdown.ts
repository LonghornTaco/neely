/** How long quitting waits for sessions and the hook server to close before quitting anyway. */
export const SHUTDOWN_TIMEOUT_MS = 10000
/**
 * Sessions are ended one after the other, so each open one adds this much: the time it takes to
 * kill its processes, plus the moment its terminal gets to report that it has exited.
 */
export const SHUTDOWN_PER_SESSION_MS = 2000

/** How long quitting waits when `sessions` sessions are open. */
export function shutdownTimeoutMs(sessions: number): number {
  return SHUTDOWN_TIMEOUT_MS + Math.max(0, sessions) * SHUTDOWN_PER_SESSION_MS
}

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
