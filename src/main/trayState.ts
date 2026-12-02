import type { SessionInfo } from '@shared/types'

type Counted = Pick<SessionInfo, 'status' | 'ended'>

function live(sessions: Counted[]): Counted[] {
  return sessions.filter((s) => !s.ended)
}

/**
 * Closing the window hides it (the app stays in the tray) when the setting is on and there is a
 * session to keep running. With nothing running, closing the window quits as usual.
 */
export function hidesOnClose(closeToTray: boolean, sessions: Counted[]): boolean {
  return closeToTray && live(sessions).length > 0
}

/** Tray tooltip: "neely", or "neely - 3 sessions, 1 needs input". */
export function trayTooltip(appName: string, sessions: Counted[]): string {
  const open = live(sessions)
  if (open.length === 0) return appName
  const waiting = open.filter((s) => s.status === 'waiting').length
  const count = `${open.length} ${open.length === 1 ? 'session' : 'sessions'}`
  if (waiting === 0) return `${appName} - ${count}`
  return `${appName} - ${count}, ${waiting} ${waiting === 1 ? 'needs' : 'need'} input`
}
