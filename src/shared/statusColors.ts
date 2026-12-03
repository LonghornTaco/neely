import type { SessionInfo, Status } from './types'

export const STATUS_COLOR: Record<Status, string> = {
  waiting: '#F5A524',
  working: '#5B9DFF',
  finished: '#34C98A',
  idle: '#8A93A3'
}

export type Counted = Pick<SessionInfo, 'status' | 'ended' | 'subagents'>

/**
 * The status a session is drawn and counted as. An ended session is idle. A session with a
 * subagent or background shell still running is working, even between its own turns, unless it
 * needs input: that comes first.
 */
export function displayStatus(s: Counted): Status {
  if (s.ended) return 'idle'
  if (s.status === 'waiting') return 'waiting'
  return s.subagents?.some((k) => k.status === 'working') ? 'working' : s.status
}

/** Something would be cut short if the session ended now: it is working or needs input. */
export function isBusyStatus(s: Counted): boolean {
  const status = displayStatus(s)
  return status === 'working' || status === 'waiting'
}

/** Most urgent first: the order of the status chips, and what the app icon shows. */
export const STATUS_ORDER: Status[] = ['waiting', 'working', 'finished', 'idle']

/**
 * One status for all sessions, shown by the app icon: Needs input if any session needs input,
 * else Working if any is working, else Finished if any has finished, else Idle (also with no
 * session open).
 */
export function overallStatus(sessions: Counted[]): Status {
  const present = new Set(sessions.map(displayStatus))
  return STATUS_ORDER.find((st) => present.has(st)) ?? 'idle'
}
