import type { SessionInfo, Status } from './types'

export const STATUS_COLOR: Record<Status, string> = {
  waiting: '#F5A524',
  working: '#5B9DFF',
  finished: '#34C98A',
  idle: '#8A93A3'
}

type Counted = Pick<SessionInfo, 'status' | 'ended'>

/** The status a session is drawn and counted as: an ended session is idle. */
export function displayStatus(s: Counted): Status {
  return s.ended ? 'idle' : s.status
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
