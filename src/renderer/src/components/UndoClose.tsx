import { useEffect } from 'react'
import { useStore } from '../store'
import { XIcon } from './XIcon'

/** How long a close can be undone from the notice. */
const UNDO_MS = 10_000

/**
 * Shown for a while after a session is closed: "Closed mcc", with a button that opens it again
 * in the same folder, conversation and place. Closing another session replaces it.
 */
export function UndoClose(): React.JSX.Element | null {
  const closed = useStore((s) => s.closed)
  const focus = useStore((s) => s.layout.mode !== 'grid')
  const reopenClosed = useStore((s) => s.reopenClosed)
  const dismissClosed = useStore((s) => s.dismissClosed)
  const id = closed?.id
  const reopening = closed?.reopening

  // the offer runs out, but not while the session is on its way back
  useEffect(() => {
    if (!id || reopening) return
    const timer = setTimeout(() => {
      if (useStore.getState().closed?.id === id) dismissClosed()
    }, UNDO_MS)
    return () => clearTimeout(timer)
  }, [id, reopening, dismissClosed])

  if (!closed) return null
  return (
    <div className={focus ? 'undo-close in-focus' : 'undo-close'} role="status">
      <span className="undo-text">
        {closed.reopening ? 'Reopening' : 'Closed'} <strong>{closed.dirName}</strong>
      </span>
      <button
        type="button"
        className="undo-action"
        disabled={closed.reopening}
        onClick={() => void reopenClosed()}
      >
        Reopen
      </button>
      <button
        type="button"
        className="undo-dismiss"
        aria-label="Dismiss"
        disabled={closed.reopening}
        onClick={dismissClosed}
      >
        <XIcon />
      </button>
    </div>
  )
}
