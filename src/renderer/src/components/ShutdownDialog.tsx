import { useEffect, useRef } from 'react'
import { APP_NAME } from '@shared/appName'
import { useStore } from '../store'

/**
 * Shown while the app quits: each session is asked to exit and then ended, one after the other,
 * which takes a moment per session. Says how many are done so far. Nothing in it can be clicked:
 * the quit cannot be called off once it has started.
 */
export function ShutdownDialog(): React.JSX.Element | null {
  const shutdown = useStore((s) => s.shutdown)
  const ref = useRef<HTMLDivElement>(null)
  const open = shutdown !== null

  // keep keys away from whatever had focus
  useEffect(() => {
    if (open) ref.current?.focus()
  }, [open])

  if (!shutdown) return null
  const { closed, total } = shutdown
  const done = closed >= total
  return (
    <div className="confirm-backdrop shutdown-backdrop">
      <div
        ref={ref}
        className="confirm-dialog shutdown-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shutdown-title"
        aria-describedby="shutdown-message"
        tabIndex={-1}
      >
        <div className="confirm-body">
          <span className="shutdown-spinner" aria-hidden="true" />
          <div className="confirm-text">
            <div id="shutdown-title" className="confirm-title">
              Quitting {APP_NAME}
            </div>
            <div id="shutdown-message" className="confirm-message" aria-live="polite">
              {done
                ? `${total === 1 ? 'The session is' : `All ${total} sessions are`} closed.`
                : `Closing sessions: ${closed} of ${total} closed.`}
            </div>
          </div>
        </div>
        <div
          className="shutdown-bar"
          role="progressbar"
          aria-label="Sessions closed"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={closed}
        >
          <div className="shutdown-bar-fill" style={{ width: `${(closed / total) * 100}%` }} />
        </div>
      </div>
    </div>
  )
}
