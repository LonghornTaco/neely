/** The fields of Electron's before-input-event `Input` this module reads. */
export interface KeyInput {
  type: string
  key: string
  control: boolean
  shift: boolean
  alt: boolean
  meta: boolean
}

/**
 * The only key the app itself handles: a plain F12 toggles devtools (development builds only).
 * Everything else, including Ctrl+R, Ctrl+W and the zoom keys, goes to the terminal.
 */
export function isDevToolsToggle(input: KeyInput): boolean {
  return (
    input.type === 'keyDown' &&
    input.key === 'F12' &&
    !input.control &&
    !input.shift &&
    !input.alt &&
    !input.meta
  )
}
