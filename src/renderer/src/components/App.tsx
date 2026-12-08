import { useEffect } from 'react'
import { APP_NAME } from '@shared/appName'
import { TITLE_BAR_H, titleBarInsets } from '../geometry'
import { MORPH_EASE, MORPH_MS } from '../theme'
import { initStore } from '../store'
import { AppIcon } from './AppIcon'
import { Toolbar } from './Toolbar'
import { TileLayer } from './TileLayer'
import { ConfirmDialog } from './ConfirmDialog'
import { SettingsDialog } from './SettingsDialog'
import { ShutdownDialog } from './ShutdownDialog'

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
    <div
      className="titlebar"
      style={{ height: TITLE_BAR_H, ...titleBarInsets(navigator.userAgent) }}
    >
      <div className="app-name">
        <AppIcon size={20} />
        {APP_NAME}
        <span
          className="app-build"
          title={
            __APP_BUILD__
              ? `Build ${__APP_BUILD__}, commit ${__APP_COMMIT__}`
              : `Version ${__APP_VERSION__}`
          }
        >
          {__APP_VERSION__}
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
      <ShutdownDialog />
    </div>
  )
}
