import { decideKey } from './keys'
import { isTerminalReply } from './replies'

export interface InputDeps {
  isInteractive: () => boolean
  hasSelection: () => boolean
  write: (data: string) => void
  paste: () => void
  copy: () => void
}

type KeyEventLike = Parameters<typeof decideKey>[0] & { preventDefault: () => void }

/**
 * Pty input from xterm. Only interactive panes may send typing and pasted text. The terminal's
 * own answers to the program's questions go through from any pane: an agent in a grid tile that
 * asks where the cursor is would otherwise wait for an answer that never comes.
 */
export function handleTermData(
  deps: Pick<InputDeps, 'isInteractive' | 'write'>,
  data: string
): void {
  if (!deps.isInteractive() && !isTerminalReply(data)) return
  deps.write(data)
}

/**
 * xterm custom key handler body. Returns true when xterm should process the key itself.
 * Non-interactive panes swallow every key so nothing reaches the pty.
 */
export function handleTermKey(deps: InputDeps, e: KeyEventLike): boolean {
  if (!deps.isInteractive()) return false
  const action = decideKey(e, deps.hasSelection())
  switch (action.kind) {
    case 'default':
      return true
    case 'send':
      e.preventDefault()
      deps.write(action.data)
      return false
    case 'paste':
      e.preventDefault() // stop the browser paste event from pasting a second time
      deps.paste()
      return false
    case 'copy':
      e.preventDefault()
      deps.copy()
      return false
    case 'swallow':
      e.preventDefault()
      return false
  }
}
