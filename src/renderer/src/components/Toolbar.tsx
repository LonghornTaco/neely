import { useRef } from 'react'
import type { Status } from '@shared/types'
import { TOOLBAR_H } from '../geometry'
import { displayStatus, STATUS, STATUS_ORDER } from '../theme'
import { useStore } from '../store'
import { StatusDot } from './Tile'
import { Launcher } from './Launcher'
import { UsageMeter } from './UsageMeter'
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
  const settingsOpen = useStore((s) => s.settingsOpen)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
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
      <div className="toolbar-right">
        <UsageMeter />
        <button
          type="button"
          className="gear-button"
          aria-label="Settings"
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(true)}
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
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
      </div>
      <Launcher anchor={plusRef} />
      <ErrorBanner />
    </div>
  )
}
