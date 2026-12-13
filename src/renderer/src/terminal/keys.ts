export type KeyAction =
  | { kind: 'default' }
  | { kind: 'swallow' }
  | { kind: 'paste' }
  | { kind: 'copy' }
  | { kind: 'send'; data: string }

interface KeyLike {
  type: string
  key: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
}

const DEFAULT: KeyAction = { kind: 'default' }
const SWALLOW: KeyAction = { kind: 'swallow' }

/**
 * Ctrl+Tab steps to the next session and Ctrl+Shift+Tab to the previous one, like tabs in a
 * browser (on macOS too, where it is Ctrl as well). 1 or -1 for those, null for any other key.
 */
export function sessionCycleStep(e: KeyLike): 1 | -1 | null {
  if (e.type !== 'keydown' || e.key !== 'Tab' || !e.ctrlKey || e.altKey || e.metaKey) return null
  return e.shiftKey ? -1 : 1
}

/** Decide what the terminal should do with a key event. Pure, so it can be unit tested. */
export function decideKey(e: KeyLike, hasSelection: boolean): KeyAction {
  const isDown = e.type === 'keydown'
  const key = e.key.toLowerCase()

  if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
    return isDown ? { kind: 'send', data: '\n' } : SWALLOW
  }

  // Alt+V (and Ctrl+Alt+V) belong to Claude: xterm must send ESC v.
  if (e.altKey || e.metaKey || !e.ctrlKey) return DEFAULT

  if (key === 'v') return isDown ? { kind: 'paste' } : SWALLOW

  if (key === 'c') {
    if (e.shiftKey) {
      if (!hasSelection) return DEFAULT
      return isDown ? { kind: 'copy' } : SWALLOW
    }
    return isDown && hasSelection ? { kind: 'copy' } : DEFAULT
  }
  return DEFAULT
}
