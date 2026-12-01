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
