import { useEffect, useRef } from 'react'
import { useStore } from '../store'

/**
 * The app's own yes/no dialog, shown when main asks before ending busy sessions.
 * Cancel is the default: it has focus when the dialog opens, and Escape or a click outside picks it.
 */
export function ConfirmDialog(): React.JSX.Element | null {
  const confirm = useStore((s) => s.confirm)
  const answer = useStore((s) => s.answerConfirm)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const id = confirm?.id

  // Take focus from whatever had it (usually a terminal) and give it back afterwards.
  useEffect(() => {
    if (!id) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancelRef.current?.focus()
    return () => previous?.focus()
  }, [id])

  if (!confirm) return null

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      answer(false)
    } else if (e.key === 'Tab') {
      // Two buttons: keep focus inside the dialog.
      e.preventDefault()
      const next = document.activeElement === cancelRef.current ? confirmRef : cancelRef
      next.current?.focus()
    }
    e.stopPropagation()
  }

  return (
    <div className="confirm-backdrop" onMouseDown={() => answer(false)}>
      <div
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="confirm-body">
          <svg
            className="confirm-icon"
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10 2.5 18 16.5H2z" />
            <path d="M10 8v4M10 14.3v.2" />
          </svg>
          <div className="confirm-text">
            <div id="confirm-title" className="confirm-title">
              {confirm.title}
            </div>
            <div id="confirm-message" className="confirm-message">
              {confirm.message}
            </div>
          </div>
        </div>
        <div className="confirm-actions">
          <button
            ref={cancelRef}
            type="button"
            className="confirm-button"
            onClick={() => answer(false)}
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="confirm-button confirm-button-primary"
            onClick={() => answer(true)}
          >
            {confirm.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
