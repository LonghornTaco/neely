import type { SessionInfo, Status } from '@shared/types'

export const STATUS: Record<Status, { label: string; color: string }> = {
  waiting: { label: 'Needs input', color: '#F5A524' },
  working: { label: 'Working', color: '#5B9DFF' },
  finished: { label: 'Finished', color: '#34C98A' },
  idle: { label: 'Idle', color: '#8A93A3' }
}

/** Display order of the status count chips. */
export const STATUS_ORDER: Status[] = ['waiting', 'working', 'finished', 'idle']

export interface StatusLook {
  label: string
  color: string
  /** false = idle ring, no glow */
  glow: boolean
  pulse: boolean
}

/** The status a session is drawn and counted as: an ended session is idle. */
export function displayStatus(s: Pick<SessionInfo, 'status' | 'ended'>): Status {
  return s.ended ? 'idle' : s.status
}

/** How a session's status is drawn. An ended session reads "Ended" and looks idle. */
export function statusLook(s: Pick<SessionInfo, 'status' | 'ended'>): StatusLook {
  const st = displayStatus(s)
  return {
    label: s.ended ? 'Ended' : STATUS[st].label,
    color: STATUS[st].color,
    glow: st !== 'idle',
    pulse: st === 'working'
  }
}

const IDLE_RING = '0 0 0 1px #2E3440'
const APP_BG = '#0D0F13'
const ACTIVE_OUTLINE = '#E8EBF0'

/** box-shadow for a tile, strip tile or pane, exactly as the mockup's `ring` values. */
export function ringFor(
  look: StatusLook,
  role: 'tile' | 'strip' | 'pane',
  active: boolean
): string {
  const c = look.color
  const base = !look.glow
    ? IDLE_RING
    : role === 'pane'
      ? `0 0 0 2px ${c}, 0 0 56px -6px ${c}AA`
      : role === 'strip'
        ? `0 0 0 2px ${c}, 0 12px 22px -8px ${c}`
        : `0 0 0 2px ${c}, 0 16px 44px -4px ${c}88`
  if (!active) return base
  return `0 0 0 2px ${c}, 0 0 0 5px ${APP_BG}, 0 0 0 6px ${ACTIVE_OUTLINE}, ${base}`
}

export const MORPH_MS = 500
export const MORPH_EASE = 'cubic-bezier(.2,.8,.2,1)'

export const TERMINAL_FONT = 'Cascadia Mono, Consolas, monospace'
export const TERMINAL_FONT_SIZE = 13
export const TERMINAL_THEME = { background: '#08090B', foreground: '#D6DAE1' }
