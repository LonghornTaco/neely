import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

/** Compares a secret in constant time; a missing one never matches. */
export function secretMatches(expected: string, given: string | undefined): boolean {
  if (given === undefined) return false
  const a = createHash('sha256').update(expected).digest()
  const b = createHash('sha256').update(given).digest()
  return timingSafeEqual(a, b)
}

/**
 * The secret one session's hooks send to the hook server: derived from the run's secret and the
 * session's id, so it is good for that session only. Every program an agent starts can read it
 * from the environment; with it, such a program can speak for its own session, not for others.
 */
export function sessionSecret(runSecret: string, sessionId: string): string {
  return createHmac('sha256', runSecret).update(sessionId).digest('hex')
}
