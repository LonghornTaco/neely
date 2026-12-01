import { useRef } from 'react'
import type { Status } from '@shared/types'
import { TOOLBAR_H } from '../geometry'
import { displayStatus, STATUS, STATUS_ORDER } from '../theme'
import { useStore } from '../store'
import { StatusDot } from './Tile'
import { Launcher } from './Launcher'
import { XIcon } from './XIcon'

function ErrorBanner(): React.JSX.Element | null {
  const error = useStore((s) => s.error)
  const setError = useStore((s) => s.setError)
  if (!error) return null
  return (
    <div className="error-banner" role="alert">
      <span className="error-text">{error}</span>
      <button
        type="button"
        className="error-dismiss"
        aria-label="Dismiss error"
        onClick={() => setError(null)}
      >
        <XIcon />
      </button>
    </div>
  )
}

export function Toolbar(): React.JSX.Element {
  const sessions = useStore((s) => s.sessions)
  const launcherOpen = useStore((s) => s.launcherOpen)
  const setLauncherOpen = useStore((s) => s.setLauncherOpen)
  const plusRef = useRef<HTMLButtonElement>(null)
  const list = Object.values(sessions)
  const counts: Record<Status, number> = { waiting: 0, working: 0, finished: 0, idle: 0 }
  for (const s of list) counts[displayStatus(s)]++

  return (
    <div className="toolbar" style={{ height: TOOLBAR_H }}>
      <div className="toolbar-left">
        <div className="agent-count">
          {list.length} {list.length === 1 ? 'agent' : 'agents'}
        </div>
        <div className="chips">
          {STATUS_ORDER.map((k) => (
            <div key={k} className="chip">
              <StatusDot color={STATUS[k].color} />
              <span>
                {counts[k]} {STATUS[k].label.toLowerCase()}
              </span>
            </div>
          ))}
        </div>
      </div>
      <button
        ref={plusRef}
        type="button"
        className="plus-button"
        aria-label="New session"
        aria-haspopup="dialog"
        aria-expanded={launcherOpen}
        onClick={() => setLauncherOpen(!launcherOpen)}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M8 2v12M2 8h12" />
        </svg>
      </button>
      <Launcher anchor={plusRef} />
      <ErrorBanner />
    </div>
  )
}
