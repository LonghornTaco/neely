import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { modelLabel } from '@shared/context'
import { formatAge } from '@shared/status'
import {
  kidNoun,
  kidsLabel,
  type EntryKind,
  type SubagentInfo,
  type SubagentView
} from '@shared/subagents'
import { shownKids, type Dock } from '@shared/dock'
import type { SessionInfo } from '@shared/types'
import type { Rect } from '../geometry'
import { STATUS } from '../theme'
import { useStore } from '../store'
import { Age } from './Tile'
import { boxStyle, keepFocus, KID_DRAG_TYPE } from './stageBox'
import { XIcon } from './XIcon'

/** While a subagent runs, its open transcript is read again this often. */
const READER_POLL_MS = 1500

const KIND_LABEL: Record<EntryKind, string> = {
  task: 'task',
  note: 'note',
  read: 'read',
  search: 'search',
  bash: 'bash',
  edit: 'edit',
  tool: 'tool',
  out: 'out'
}

function lookOf(kid: SubagentInfo): { label: string; color: string } {
  return STATUS[kid.status]
}

/** What the read-only view of a child holds: a subagent's transcript, a shell's output. */
function viewNoun(kid: SubagentInfo): string {
  return kid.kind === 'shell' ? 'output' : 'transcript'
}

/** Where a child stands in its parent's docked panes (full focus view). */
export type DockState = 'starting' | 'waiting' | 'inPane'

const DOCK_LABEL: Record<DockState, string> = {
  starting: 'Starting...',
  waiting: 'Waiting',
  inPane: 'In a pane'
}

/**
 * A small tile for one child. Clicking it shows (or hides) its read-only view; with `dock`, it
 * shows where the child stands in the docked panes instead, and only a waiting one does anything.
 */
function SubagentTile({
  kid,
  selected,
  compact,
  dock,
  onPick
}: {
  kid: SubagentInfo
  selected: boolean
  /** No preview area: used in the grid panel's list while a transcript is open. */
  compact?: boolean
  dock?: DockState
  onPick(): void
}): React.JSX.Element {
  const look = lookOf(kid)
  const working = kid.status === 'working'
  const waiting = dock === 'waiting'
  const label = dock ? DOCK_LABEL[dock] : look.label
  const ariaLabel = dock
    ? `${kid.type}, ${look.label}, ${label}${waiting ? ', put in a pane' : ''}: ${kid.description}`
    : `${selected ? 'Hide' : 'Show'} ${viewNoun(kid)} of ${kid.type}, ${look.label}: ${kid.description}`
  return (
    <button
      type="button"
      className={`kid-tile${compact ? ' compact' : ''}${selected ? ' selected' : ''}${dock ? ` dock-${dock}` : ''}`}
      style={{ '--kid': look.color } as React.CSSProperties}
      aria-pressed={dock ? undefined : selected}
      aria-disabled={dock && !waiting ? true : undefined}
      aria-label={ariaLabel}
      title={kid.description}
      draggable={waiting || undefined}
      onMouseDown={dock ? keepFocus : undefined}
      onDragStart={
        waiting
          ? (e) => {
              e.dataTransfer.setData(KID_DRAG_TYPE, kid.id)
              e.dataTransfer.effectAllowed = 'move'
            }
          : undefined
      }
      onClick={dock && !waiting ? undefined : onPick}
    >
      {!compact && <span className="kid-preview">{kid.description}</span>}
      <span className="kid-footer">
        <span className="kid-name">{kid.type}</span>
        <span className="kid-status">
          <span className={working ? 'kid-dot pulse' : 'kid-dot'} />
          <span className="kid-label">{label}</span>
          {working ? (
            <Age since={kid.startedAt} />
          ) : (
            <span className="tile-age">
              {formatAge((kid.endedAt ?? kid.startedAt) - kid.startedAt)}
            </span>
          )}
        </span>
      </span>
    </button>
  )
}

function KidList({
  parent,
  selectedId,
  compact
}: {
  parent: SessionInfo
  selectedId: string | null
  compact?: boolean
}): React.JSX.Element {
  const pickChild = useStore((s) => s.pickChild)
  return (
    <>
      {(parent.subagents ?? []).map((kid) => (
        <SubagentTile
          key={kid.id}
          kid={kid}
          compact={compact}
          selected={kid.id === selectedId}
          onPick={() => pickChild(parent.id, kid.id)}
        />
      ))}
    </>
  )
}

/** Full focus: every child of a docked parent, including finished ones still in a pane. */
function DockKidList({ parent, dock }: { parent: SessionInfo; dock: Dock }): React.JSX.Element {
  const dockAct = useStore((s) => s.dockAct)
  return (
    <>
      {shownKids(dock).map((kid) => {
        const state: DockState = dock.slots.includes(kid.id)
          ? 'inPane'
          : dock.arrivals.includes(kid.id)
            ? 'starting'
            : 'waiting'
        return (
          <SubagentTile
            key={kid.id}
            kid={kid}
            selected={false}
            dock={state}
            onPick={() => dockAct(parent.id, { type: 'place', id: kid.id })}
          />
        )
      })}
    </>
  )
}

const NO_VIEW: SubagentView = { entries: [], context: null }

/** Loads a subagent's transcript, and keeps reading it while the subagent is running. */
function useTranscript(sessionId: string, kid: SubagentInfo): SubagentView | null {
  const [state, setState] = useState<{ key: string; view: SubagentView } | null>(null)
  const key = `${sessionId}/${kid.id}`
  const working = kid.status === 'working'
  useEffect(() => {
    let live = true
    const load = (): void => {
      window.am.subagentTranscript(sessionId, kid.id).then(
        (view) => {
          if (live) setState({ key, view })
        },
        () => {
          if (live) setState((s) => (s?.key === key ? s : { key, view: NO_VIEW }))
        }
      )
    }
    load()
    const timer = working ? setInterval(load, READER_POLL_MS) : undefined
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [sessionId, kid.id, key, working])
  return state?.key === key ? state.view : null
}

/** The read-only transcript of one subagent. There is no input: only its parent can steer it. */
export function SubagentReader({
  parent,
  kid,
  hint,
  bare,
  compactLock,
  onClose
}: {
  parent: SessionInfo
  kid: SubagentInfo
  /** Focus view: a line under the transcript saying where to type instead. */
  hint?: boolean
  /**
   * A docked pane: no footer, the status in the header, and a close button only when `onClose`
   * is given.
   */
  bare?: boolean
  /** Show the lock icon alone (title "Read-only"), for a header with little room. */
  compactLock?: boolean
  /** What the close button does; by default it closes the opened family's transcript. */
  onClose?: () => void
}): React.JSX.Element {
  const pickChild = useStore((s) => s.pickChild)
  const view = useTranscript(parent.id, kid)
  const entries = view?.entries ?? null
  const context = view?.context ?? undefined
  const model = modelLabel(context?.model || kid.model || '')
  const look = lookOf(kid)
  const bodyRef = useRef<HTMLDivElement>(null)
  /** Follow new entries unless the user has scrolled up to read. */
  const follow = useRef(true)

  useLayoutEffect(() => {
    const el = bodyRef.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [entries])
  useEffect(() => {
    follow.current = true
  }, [kid.id])

  return (
    <section
      className="kid-reader"
      style={{ '--kid': look.color } as React.CSSProperties}
      aria-label={`Read-only ${viewNoun(kid)} of ${kid.type}`}
    >
      <header className="kid-reader-head">
        <span className="kid-reader-title">
          <span className={kid.status === 'working' ? 'kid-dot pulse' : 'kid-dot'} />
          <span className="kid-reader-name">{kid.type}</span>
          <span
            className="kid-reader-lock"
            title={compactLock ? 'Read-only' : undefined}
            role={compactLock ? 'img' : undefined}
            aria-label={compactLock ? 'Read-only' : undefined}
          >
            <svg
              aria-hidden="true"
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
            >
              <rect x="2" y="5.5" width="8" height="5" rx="1" />
              <path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" />
            </svg>
            {!compactLock && 'Read-only'}
          </span>
          {model && <span className="kid-reader-model">{model}</span>}
          {bare && <span className="kid-reader-state">{look.label}</span>}
        </span>
        {(!bare || onClose) && (
          <button
            type="button"
            className="kid-reader-close"
            aria-label={`Close ${viewNoun(kid)}`}
            onMouseDown={bare ? keepFocus : undefined}
            onClick={onClose ?? (() => pickChild(parent.id, null))}
          >
            <XIcon />
          </button>
        )}
      </header>
      <div
        ref={bodyRef}
        className="kid-reader-body"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
      >
        {entries === null ? (
          <div className="kid-entry kind-out">
            <span className="kid-kind" />
            <span className="kid-text">Reading ...</span>
          </div>
        ) : (
          <>
            {entries.length === 0 && (
              <div className="kid-entry kind-task">
                <span className="kid-kind">task</span>
                <span className="kid-text">{kid.description || 'No transcript yet.'}</span>
              </div>
            )}
            {entries.map((e, i) => (
              <div key={i} className={`kid-entry kind-${e.kind}`}>
                <span className="kid-kind">{KIND_LABEL[e.kind]}</span>
                <span className="kid-text">{e.text}</span>
              </div>
            ))}
            <div className="kid-entry kind-state">
              <span className="kid-kind">{kid.status === 'working' ? 'now' : 'result'}</span>
              <span className="kid-text">
                {kid.status === 'working'
                  ? 'Running ...'
                  : `Returned its findings to ${parent.dirName}`}
              </span>
            </div>
          </>
        )}
      </div>
      {hint && !bare && (
        <footer className="kid-reader-hint">
          No input here. To {kid.kind === 'shell' ? 'stop' : 'steer'} this {kidNoun(kid)}, reply in{' '}
          {parent.dirName}.
        </footer>
      )}
    </section>
  )
}

/** Grid: the panel under a row, listing the subagents of the opened session. */
export function FamilyPanel({
  parent,
  rect,
  selectedId
}: {
  parent: SessionInfo
  rect: Rect
  selectedId: string | null
}): React.JSX.Element {
  const kid = parent.subagents?.find((k) => k.id === selectedId)
  return (
    <div className={kid ? 'family-panel reading' : 'family-panel'} style={boxStyle(rect, 0)}>
      <div className="family-list">
        <div className="family-title">
          {kidsLabel(parent.subagents ?? [])} of <strong>{parent.dirName}</strong>
        </div>
        <div className="family-kids">
          <KidList parent={parent} selectedId={kid?.id ?? null} compact={!!kid} />
        </div>
      </div>
      {kid && <SubagentReader parent={parent} kid={kid} />}
    </div>
  )
}

/**
 * Focus: the child tiles of a pane's session, and the docked transcript if one is open. In full
 * view they are a column beside the pane; in split view (`row`) a row of compact tiles inside
 * the pane, above its footer, and the transcript covers the pane's terminal.
 */
export function ChildColumn({
  parent,
  column,
  reader,
  selectedId,
  offsetY,
  row,
  dock
}: {
  parent: SessionInfo
  column: Rect
  reader: Rect | null
  selectedId: string | null
  offsetY: number
  row?: boolean
  /** Full focus: list the parent's docked children, with where each one stands. */
  dock?: Dock
}): React.JSX.Element {
  const kid = reader ? parent.subagents?.find((k) => k.id === selectedId) : undefined
  return (
    <>
      {reader && kid && (
        <div className="kid-reader-dock" style={boxStyle(reader, offsetY)}>
          <SubagentReader parent={parent} kid={kid} hint />
        </div>
      )}
      <div
        className={row ? 'child-column row' : 'child-column'}
        style={boxStyle(column, offsetY)}
        role="group"
        aria-label={`${kidsLabel(dock ? shownKids(dock) : (parent.subagents ?? []))} of ${parent.dirName}`}
      >
        {dock ? (
          <DockKidList parent={parent} dock={dock} />
        ) : (
          <KidList parent={parent} selectedId={kid?.id ?? null} compact={row} />
        )}
      </div>
    </>
  )
}
