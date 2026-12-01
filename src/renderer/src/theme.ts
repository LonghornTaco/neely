import type { Status } from '@shared/types'

export const STATUS: Record<Status, { label: string; color: string }> = {
  waiting: { label: 'Needs input', color: '#F5A524' },
  working: { label: 'Working', color: '#5B9DFF' },
  finished: { label: 'Finished', color: '#34C98A' },
  idle: { label: 'Idle', color: '#8A93A3' }
}

export const MORPH_MS = 500
export const MORPH_EASE = 'cubic-bezier(.2,.8,.2,1)'

export const TERMINAL_FONT = 'Cascadia Mono, Consolas, monospace'
export const TERMINAL_FONT_SIZE = 13
export const TERMINAL_THEME = { background: '#08090B', foreground: '#D6DAE1' }
