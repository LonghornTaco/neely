import { createHmac } from 'node:crypto'

/**
 * The secret one session's hooks send to the hook server: derived from the run's secret and the
 * session's id, so it is good for that session only. Every program an agent starts can read it
 * from the environment; with it, such a program can speak for its own session, not for others.
 */
export function sessionSecret(runSecret: string, sessionId: string): string {
  return createHmac('sha256', runSecret).update(sessionId).digest('hex')
}
