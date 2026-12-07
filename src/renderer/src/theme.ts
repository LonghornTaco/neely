import { displayStatus, STATUS_COLOR, STATUS_ORDER, type Counted } from '@shared/statusColors'
import type { Status } from '@shared/types'

export { displayStatus, STATUS_ORDER }

export const STATUS: Record<Status, { label: string; color: string }> = {
  waiting: { label: 'Needs input', color: STATUS_COLOR.waiting },
  working: { label: 'Working', color: STATUS_COLOR.working },
  finished: { label: 'Finished', color: STATUS_COLOR.finished },
  idle: { label: 'Idle', color: STATUS_COLOR.idle }
}

export interface StatusLook {
  label: string
  color: string
  /** false = idle ring, no glow */
  glow: boolean
  pulse: boolean
}

/** How a session's status is drawn. An ended session reads "Ended" and looks idle. */
export function statusLook(s: Counted): StatusLook {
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

/**
 * box-shadow for the strip slot of a session shown as a pane: its status ring without the glow.
 * The glow belongs to the pane, and without it the slot does not read as one more waiting tile.
 */
export function flatRing(look: StatusLook): string {
  return look.glow ? `0 0 0 2px ${look.color}` : IDLE_RING
}

export const MORPH_MS = 500
export const MORPH_EASE = 'cubic-bezier(.2,.8,.2,1)'

export const TERMINAL_FONT = 'Cascadia Mono, Consolas, monospace'
export const TERMINAL_FONT_SIZE = 13
export const TERMINAL_THEME = { background: '#08090B', foreground: '#D6DAE1' }
