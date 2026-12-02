import { useEffect, useRef, useState } from 'react'
import { AGENTS, agentDef, isAgentKind, pickAgent } from '@shared/agents'
import type { DirEntry, LaunchMode } from '@shared/types'
import { addDir, removeDir, renameDir } from '@shared/dirs'
import { NO_AGENT, useStore } from '../store'
import { XIcon } from './XIcon'

const FOLDER_ICON = (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="#A9B1BF"
    strokeWidth="1.4"
    className="launch-icon"
  >
    <path d="M1.5 4.5v8h13v-6.5h-6l-1.5-1.5z" />
  </svg>
)

/** Pick a folder and add it to the saved list; a path already listed does nothing. */
async function pickAndAdd(): Promise<void> {
  const path = await window.am.pickFolder()
  if (!path) return
  const { dirs, saveDirs } = useStore.getState()
  const next = addDir(dirs, path, crypto.randomUUID())
  if (next !== dirs) saveDirs(next)
}

function NoDirs(): React.JSX.Element {
  return (
    <div className="launch-empty">
      <span>No directories yet</span>
      <button type="button" className="launch-pill" onClick={() => void pickAndAdd()}>
        Add directory
      </button>
    </div>
  )
}

/** The other ways to start a session; an agent only gets the ones it has. */
const SECONDARY: { mode: LaunchMode; label: string }[] = [
  { mode: 'continue', label: 'Continue last' },
  { mode: 'resume', label: 'Resume...' }
]

function LaunchRow({ dir }: { dir: DirEntry }): React.JSX.Element | null {
  const launch = useStore((s) => s.launch)
  const kind = useStore((s) => pickAgent(s.launchAgent, s.installedAgents))
  if (!kind) return null
  const { label: agent, modes } = agentDef(kind)
  const secondary = SECONDARY.filter((b) => modes.includes(b.mode))
  return (
    <div className="launch-row">
      <button
        type="button"
        className="launch-main"
        aria-label={`Launch ${agent} in ${dir.name}`}
        onClick={() => void launch(dir.id, 'new')}
      >
        {FOLDER_ICON}
        <span className="launch-text">
          <span className="launch-name">{dir.name}</span>
          <span className="launch-path">{dir.path}</span>
        </span>
      </button>
      <div className="launch-actions">
        {secondary.map((b) => (
          <button
            key={b.mode}
            type="button"
            className="launch-pill"
            aria-label={`${b.label} ${agent} session in ${dir.name}`}
            onClick={() => void launch(dir.id, b.mode)}
          >
            {b.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function EditRow({ dir }: { dir: DirEntry }): React.JSX.Element {
  const saveDirs = useStore((s) => s.saveDirs)
  const commit = (input: HTMLInputElement): void => {
    const { dirs } = useStore.getState()
    const next = renameDir(dirs, dir.id, input.value)
    if (next !== dirs) saveDirs(next)
    else input.value = dir.name // blank or unchanged: show the stored name
  }
  return (
    <div className="launch-row edit">
      {FOLDER_ICON}
      <span className="launch-text">
        <input
          key={dir.name}
          className="launch-input"
          defaultValue={dir.name}
          aria-label={`Name for ${dir.path}`}
          onBlur={(e) => commit(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <span className="launch-path">{dir.path}</span>
      </span>
      <button
        type="button"
        className="launch-remove"
        aria-label={`Remove ${dir.name}`}
        title={`Remove ${dir.name}`}
        onClick={() => saveDirs(removeDir(useStore.getState().dirs, dir.id))}
      >
        <XIcon size={12} />
      </button>
    </div>
  )
}

/** The popover under the toolbar's plus button. `anchor` is the button (clicks on it toggle). */
export function Launcher({
  anchor
}: {
  anchor: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element | null {
  const open = useStore((s) => s.launcherOpen)
  // mounted only while open, so edit mode resets each time it opens
  return open ? <LauncherPopover anchor={anchor} /> : null
}

function LauncherPopover({
  anchor
}: {
  anchor: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  const dirs = useStore((s) => s.dirs)
  const setOpen = useStore((s) => s.setLauncherOpen)
  const installed = useStore((s) => s.installedAgents)
  const launchAgent = useStore((s) => pickAgent(s.launchAgent, s.installedAgents))
  // Only installed agents are offered; until main has answered, all of them.
  const offered = AGENTS.filter((a) => !installed || installed.includes(a.id))
  const setLaunchAgent = useStore((s) => s.setLaunchAgent)
  const [editing, setEditing] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const t = e.target
      if (!(t instanceof Node)) return
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    ref.current?.querySelector<HTMLElement>('button')?.focus()
    return () => document.removeEventListener('mousedown', onDown)
  }, [anchor, setOpen])

  return (
    <div
      ref={ref}
      className="launcher"
      role="dialog"
      aria-label="Launch a session"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        setOpen(false)
        anchor.current?.focus()
      }}
    >
      <div className="launch-heading">
        {editing ? (
          'Edit directory list'
        ) : !launchAgent ? (
          'Launch a session'
        ) : (
          <>
            <span>Launch</span>
            <select
              className="agent-select"
              aria-label="Agent to launch"
              value={launchAgent}
              onChange={(e) => {
                if (isAgentKind(e.target.value)) setLaunchAgent(e.target.value)
              }}
            >
              {offered.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
            <span>in...</span>
          </>
        )}
      </div>
      {!launchAgent && !editing ? (
        <div className="launch-empty">{NO_AGENT}</div>
      ) : dirs.length === 0 ? (
        <NoDirs />
      ) : (
        dirs.map((d) =>
          editing ? <EditRow key={d.id} dir={d} /> : <LaunchRow key={d.id} dir={d} />
        )
      )}
      {(dirs.length > 0 || editing) && (
        <div className="launch-footer">
          {editing && dirs.length > 0 && (
            <button type="button" className="launch-link" onClick={() => void pickAndAdd()}>
              Add directory...
            </button>
          )}
          <button type="button" className="launch-link" onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : 'Edit directory list...'}
          </button>
        </div>
      )}
    </div>
  )
}
