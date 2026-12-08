import { useEffect, useRef } from 'react'
import type { Settings } from '@shared/settings'
import { useStore } from '../store'

/** The on/off options, in the order they are listed. A new option is a new row here. */
const SWITCHES: { key: keyof Settings; name: string; help: string }[] = [
  {
    key: 'restoreSessions',
    name: 'Reopen sessions on start',
    help: 'Reopens the sessions that were open when the app last closed, each resuming its conversation. Sessions you closed yourself are not brought back.'
  },
  {
    key: 'closeToTray',
    name: 'Keep running in the tray',
    help: 'Closing the window hides it while sessions are open: they keep running, and the tray icon brings the window back. Quit from the tray icon ends them.'
  },
  {
    key: 'warnBeforeClose',
    name: 'Warn before quitting',
    help: 'Quitting while sessions are open asks first, because quitting ends them. With this off, the app quits without asking.'
  },
  {
    key: 'notifyNeedsInput',
    name: 'Notify when a session needs input',
    help: 'Shows a Windows notification when a session starts waiting for you and this window is not in front. Clicking it opens that session.'
  },
  {
    key: 'notifyFinished',
    name: 'Notify when a session finishes',
    help: 'The same, when a session finishes its turn.'
  },
  {
    key: 'notifySound',
    name: 'Notification sound',
    help: 'Notifications play the Windows notification sound.'
  },
  {
    key: 'autoUpdate',
    name: 'Install updates automatically',
    help: 'Downloads new versions in the background and installs them the next time you quit. Nothing restarts by itself, so open sessions are never interrupted.'
  }
]

/** The settings editor: a modal list of options. Changes are saved as they are made. */
export function SettingsDialog(): React.JSX.Element | null {
  const open = useStore((s) => s.settingsOpen)
  const settings = useStore((s) => s.settings)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const update = useStore((s) => s.updateSettings)
  const dialogRef = useRef<HTMLDivElement>(null)

  // Take focus from whatever had it (usually a terminal) and give it back afterwards.
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus()
    return () => previous?.focus()
  }, [open])

  if (!open) return null

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button') ?? [])
      if (items.length > 0) {
        e.preventDefault()
        const at = items.indexOf(document.activeElement as HTMLElement)
        items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus()
      }
    }
    e.stopPropagation()
  }

  return (
    <div className="confirm-backdrop" onMouseDown={() => setOpen(false)}>
      <div
        ref={dialogRef}
        className="confirm-dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div id="settings-title" className="settings-title">
          Settings
        </div>
        {SWITCHES.map((row) => (
          <div key={row.key} className="settings-row">
            <div className="settings-row-text">
              <span id={`setting-${row.key}`} className="settings-row-name">
                {row.name}
              </span>
              <span id={`setting-${row.key}-help`} className="settings-row-help">
                {row.help}
              </span>
            </div>
            <button
              type="button"
              className="switch"
              role="switch"
              aria-checked={settings[row.key]}
              aria-labelledby={`setting-${row.key}`}
              aria-describedby={`setting-${row.key}-help`}
              onClick={() => update({ [row.key]: !settings[row.key] })}
            />
          </div>
        ))}
        <div className="confirm-actions">
          <button
            type="button"
            className="confirm-button confirm-button-primary"
            onClick={() => setOpen(false)}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
