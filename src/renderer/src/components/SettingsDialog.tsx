import { useEffect, useRef } from 'react'
import { APP_NAME } from '@shared/appName'
import {
  MAX_TERMINAL_FONT_SIZE,
  MIN_TERMINAL_FONT_SIZE,
  clampTerminalFontSize,
  type SwitchSetting
} from '@shared/settings'
import { useStore, type SettingsTab } from '../store'
import { TERMINAL_FONT, TERMINAL_THEME } from '../theme'
import { updateStatus } from '../updateStatus'

type SwitchRow = { key: SwitchSetting; name: string; help: string }

const GENERAL: SwitchRow[] = [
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
  }
]

const NOTIFICATIONS: SwitchRow[] = [
  {
    key: 'notifyNeedsInput',
    name: 'Notify when a session needs input',
    help: 'Shows a notification when a session starts waiting for you and this window is not in front. Clicking it opens that session.'
  },
  {
    key: 'notifyFinished',
    name: 'Notify when a session finishes',
    help: 'The same, when a session finishes its turn.'
  },
  {
    key: 'notifySound',
    name: 'Notification sound',
    help: 'Notifications play the system notification sound.'
  }
]

const AUTO_UPDATE: SwitchRow = {
  key: 'autoUpdate',
  name: 'Install updates automatically',
  help: 'Downloads new versions in the background and installs them the next time you quit, or when you choose "Restart to Update". Nothing restarts by itself, so open sessions are never interrupted.'
}

/** Icons in the line style of the toolbar's gear (24 px grid, 1.8 stroke). */
const ICONS: Record<SettingsTab, React.JSX.Element> = {
  general: (
    <>
      <path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3" />
      <path d="M14 2v4M8 10v4M16 18v4" />
    </>
  ),
  notifications: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  updates: (
    <>
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
    </>
  )
}

const TABS: { id: SettingsTab; name: string }[] = [
  { id: 'general', name: 'General' },
  { id: 'notifications', name: 'Notifications' },
  { id: 'updates', name: 'Updates' }
]

function Switches({ rows }: { rows: SwitchRow[] }): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const update = useStore((s) => s.updateSettings)
  return (
    <>
      {rows.map((row) => (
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
    </>
  )
}

/**
 * The terminals' font size: one step per click, so every open terminal is resized once per change
 * (a slider would resize them all the way along a drag). The sample shows the size, as the
 * dialog covers much of the terminals behind it.
 */
function FontSizeRow(): React.JSX.Element {
  const size = useStore((s) => s.settings.terminalFontSize)
  const update = useStore((s) => s.updateSettings)
  // At either end the button stays focusable (aria-disabled, not disabled): a disabled button
  // would drop the focus out of the dialog, and its keys with it.
  const step = (by: number): void => {
    const next = clampTerminalFontSize(size + by)
    if (next !== size) update({ terminalFontSize: next })
  }
  const atMin = size <= MIN_TERMINAL_FONT_SIZE
  const atMax = size >= MAX_TERMINAL_FONT_SIZE
  return (
    <div className="settings-row settings-row-stacked">
      <div className="settings-row-line">
        <div className="settings-row-text">
          <span id="setting-terminalFontSize" className="settings-row-name">
            Terminal font size
          </span>
          <span className="settings-row-help">
            The size of the text in every session, open ones included. Their panes stay as they are,
            so a larger size shows fewer columns and rows.
          </span>
        </div>
        <div className="stepper" role="group" aria-labelledby="setting-terminalFontSize">
          <button
            type="button"
            className="stepper-button"
            aria-label="Smaller"
            aria-disabled={atMin}
            onClick={() => step(-1)}
          >
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
              <path d="M2 6h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <output className="stepper-value" aria-live="polite">
            {size} px
          </output>
          <button
            type="button"
            className="stepper-button"
            aria-label="Larger"
            aria-disabled={atMax}
            onClick={() => step(1)}
          >
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
              <path
                d="M2 6h8M6 2v8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>
      <div
        className="font-sample"
        aria-hidden="true"
        style={{
          fontFamily: TERMINAL_FONT,
          fontSize: size,
          background: TERMINAL_THEME.background,
          color: TERMINAL_THEME.foreground
        }}
      >
        ~/projects $ git status 0123456789
      </div>
    </div>
  )
}

/** The Updates tab: the installed version, the setting, and the updater's progress live. */
function UpdatesPane(): React.JSX.Element {
  const view = useStore((s) => s.update)
  const openSessions = useStore((s) => Object.keys(s.sessions).length)
  const reopened = useStore((s) => s.settings.restoreSessions)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const status = updateStatus(
    view,
    { name: APP_NAME, version: __APP_VERSION__ },
    { open: openSessions, reopened }
  )
  const act = (): void => {
    if (status.action?.kind === 'restart') {
      setOpen(false)
      window.am.restartToUpdate()
    } else window.am.checkUpdate()
  }
  return (
    <>
      <div className="settings-row">
        <span className="settings-row-name">Installed version</span>
        <span className="settings-version">{__APP_VERSION__}</span>
      </div>
      {view.supported && <Switches rows={[AUTO_UPDATE]} />}
      <div className="settings-update" aria-live="polite">
        <div className="confirm-body">
          {status.busy && <span className="shutdown-spinner" aria-hidden="true" />}
          <div className="confirm-text">
            <div className="settings-row-name">{status.title}</div>
            <div className={`settings-row-help${status.error ? ' update-error' : ''}`}>
              {status.message}
            </div>
          </div>
        </div>
        {status.percent !== undefined && (
          <div
            className="shutdown-bar"
            role="progressbar"
            aria-label="Downloaded"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={status.percent}
          >
            <div className="shutdown-bar-fill" style={{ width: `${status.percent}%` }} />
          </div>
        )}
        {status.action && (
          <div className="confirm-actions">
            <button
              type="button"
              className={`confirm-button${status.action.kind === 'restart' ? ' confirm-button-primary' : ''}`}
              onClick={act}
            >
              {status.action.label}
            </button>
          </div>
        )}
      </div>
    </>
  )
}

/**
 * The settings: a tab list on the left (General, Notifications, Updates) and the tab's options on
 * the right. Changes are saved as they are made, so there is nothing to apply.
 */
export function SettingsDialog(): React.JSX.Element | null {
  const open = useStore((s) => s.settingsOpen)
  const tab = useStore((s) => s.settingsTab)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const setTab = useStore((s) => s.setSettingsTab)
  const updateReady = useStore((s) => s.update.state.kind === 'ready')
  const dialogRef = useRef<HTMLDivElement>(null)

  // Take focus from whatever had it (usually a terminal) and give it back afterwards.
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
    return () => previous?.focus()
  }, [open])

  if (!open) return null

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'Tab') {
      // Keep focus inside the dialog. Of the tabs only the selected one takes part.
      const items = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>('button') ?? []
      ).filter((el) => el.tabIndex >= 0)
      if (items.length > 0) {
        e.preventDefault()
        const at = items.indexOf(document.activeElement as HTMLElement)
        items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus()
      }
    }
    e.stopPropagation()
  }

  // Up and down move between the tabs, as in a vertical tab list.
  const onTabKey = (e: React.KeyboardEvent): void => {
    const at = TABS.findIndex((t) => t.id === tab)
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'Home' ? -at : 0
    const next = e.key === 'End' ? TABS.length - 1 : (at + step + TABS.length) % TABS.length
    if (next === at) return
    e.preventDefault()
    setTab(TABS[next].id)
    dialogRef.current?.querySelector<HTMLElement>(`#settings-tab-${TABS[next].id}`)?.focus()
  }

  const current = TABS.find((t) => t.id === tab) ?? TABS[0]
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
        <div className="settings-header">
          <div id="settings-title" className="settings-title">
            Settings
          </div>
          <button
            type="button"
            className="settings-close"
            aria-label="Close settings"
            onClick={() => setOpen(false)}
          >
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <path d="M3 3l10 10M13 3 3 13" />
            </svg>
          </button>
        </div>
        <div className="settings-main">
          <div
            className="settings-nav"
            role="tablist"
            aria-orientation="vertical"
            aria-label="Settings sections"
            onKeyDown={onTabKey}
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                id={`settings-tab-${t.id}`}
                type="button"
                role="tab"
                className="settings-tab"
                aria-selected={t.id === tab}
                aria-controls="settings-pane"
                tabIndex={t.id === tab ? 0 : -1}
                onClick={() => setTab(t.id)}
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
                  {ICONS[t.id]}
                </svg>
                {t.name}
                {t.id === 'updates' && updateReady && (
                  <span className="settings-tab-badge" aria-label="(an update is ready)" />
                )}
              </button>
            ))}
          </div>
          <div
            id="settings-pane"
            className="settings-pane"
            role="tabpanel"
            aria-labelledby={`settings-tab-${current.id}`}
          >
            <h2 className="settings-pane-title">{current.name}</h2>
            {tab === 'general' && (
              <>
                <Switches rows={GENERAL} />
                <FontSizeRow />
              </>
            )}
            {tab === 'notifications' && <Switches rows={NOTIFICATIONS} />}
            {tab === 'updates' && <UpdatesPane />}
          </div>
        </div>
      </div>
    </div>
  )
}
