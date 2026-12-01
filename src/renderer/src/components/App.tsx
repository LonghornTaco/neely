import { useEffect } from 'react'
import { APP_NAME } from '@shared/appName'
import { TITLE_BAR_H, WINDOW_BUTTONS_W } from '../geometry'
import { MORPH_EASE, MORPH_MS } from '../theme'
import { initStore } from '../store'
import { Toolbar } from './Toolbar'
import { TileLayer } from './TileLayer'
import { ConfirmDialog } from './ConfirmDialog'
import { SettingsDialog } from './SettingsDialog'

/** Files dropped anywhere but a pane must not make the window navigate to them. */
function useBlockStrayDrops(): void {
  useEffect(() => {
    const block = (e: DragEvent): void => e.preventDefault()
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])
}

function TitleBar(): React.JSX.Element {
  return (
    <div className="titlebar" style={{ height: TITLE_BAR_H, paddingRight: WINDOW_BUTTONS_W }}>
      <div className="app-name">
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <rect x="1.5" y="1.5" width="5" height="5" rx="1" />
          <rect x="9.5" y="1.5" width="5" height="5" rx="1" />
          <rect x="1.5" y="9.5" width="5" height="5" rx="1" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
        </svg>
        {APP_NAME}
        <span
          className="app-build"
          title={
            __APP_COMMIT__
              ? `Build ${__APP_BUILD__}, commit ${__APP_COMMIT__}`
              : `Build ${__APP_BUILD__}`
          }
        >
          {__APP_BUILD__}
        </span>
      </div>
    </div>
  )
}

export default function App(): React.JSX.Element {
  useEffect(() => initStore(), [])
  useBlockStrayDrops()
  return (
    <div
      className="app"
      style={{ '--morph': `${MORPH_MS}ms ${MORPH_EASE}` } as React.CSSProperties}
    >
      <TitleBar />
      <Toolbar />
      <TileLayer />
      <SettingsDialog />
      <ConfirmDialog />
    </div>
  )
}
