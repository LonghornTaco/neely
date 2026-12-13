import { useEffect, useRef, useState } from 'react'
import {
  filledSlots,
  fitsLayout,
  MAX_SLOTS,
  offerChoices,
  PANE_LAYOUTS,
  shownKids,
  waitingIds,
  type Dock,
  type PaneLayout
} from '@shared/dock'
import { kidsLabel } from '@shared/subagents'
import type { SessionInfo } from '@shared/types'
import type { Rect } from '../geometry'
import { useStore } from '../store'
import { boxStyle, keepFocus, KID_DRAG_TYPE } from './stageBox'
import { SubagentReader } from './Subagents'

const LAYOUT_ORDER: PaneLayout[] = ['single', 'stack', 'wideTop', 'quad']

/**
 * A small picture of a layout: the parent on the left, then the panes. Slots that the choice
 * would fill with a child already in a pane are plain, with a waiting child highlighted, and
 * slots left over are outlined.
 */
function LayoutThumb({
  layout,
  shown,
  total
}: {
  layout: PaneLayout
  /** Children already in a pane. */
  shown: number
  /** Children in all, in a pane or waiting. */
  total: number
}): React.JSX.Element {
  const { areas, slots } = PANE_LAYOUTS[layout]
  const cols = areas[0].split(' ').length
  return (
    <span
      className="dock-thumb"
      aria-hidden="true"
      style={{
        gridTemplateAreas: areas.map((row) => `'p ${row}'`).join(' '),
        gridTemplateColumns: `${cols}fr${' 1fr'.repeat(cols)}`,
        gridTemplateRows: `repeat(${areas.length}, 1fr)`
      }}
    >
      <i className="parent" style={{ gridArea: 'p' }} />
      {Array.from({ length: slots }, (_, i) => (
        <i
          key={i}
          className={i >= total ? 'empty' : i >= shown ? 'new' : undefined}
          style={{ gridArea: String.fromCharCode(97 + i) }}
        />
      ))}
    </span>
  )
}

/** The four arrangements, each with a picture and one note; the one that fits is outlined. */
function LayoutMenu({
  dock,
  three,
  onChoose
}: {
  dock: Dock
  three: PaneLayout
  onChoose(l: PaneLayout): void
}): React.JSX.Element {
  const kids = shownKids(dock)
  const total = kids.length
  const count = Math.min(MAX_SLOTS, total)
  const waiting = waitingIds(dock).length
  const shown = filledSlots(dock)
  const fits = fitsLayout(count, three)
  return (
    <div className="dock-menu" role="group" aria-label="Layout">
      <span className="dock-menu-title">Panes for {kidsLabel(kids)}</span>
      <div className="dock-menu-options">
        {LAYOUT_ORDER.map((l) => {
          const n = PANE_LAYOUTS[l].slots
          const note =
            l === dock.layout && waiting === 0
              ? 'current'
              : l === fits
                ? `fits ${count}`
                : n < total
                  ? `${total - n} to column`
                  : n > total
                    ? `${n - total} empty`
                    : `fits ${total}`
          return (
            <button
              key={l}
              type="button"
              className={l === fits ? 'dock-option fits' : 'dock-option'}
              onMouseDown={keepFocus}
              onClick={() => onChoose(l)}
            >
              <LayoutThumb layout={l} shown={Math.min(shown, n)} total={Math.min(total, n)} />
              <span>{PANE_LAYOUTS[l].label}</span>
              <small>{note}</small>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** The bar over the panes: what is shown, the chip while children wait, and the Layout menu. */
function DockBar({
  parent,
  dock,
  rect,
  offsetY
}: {
  parent: SessionInfo
  dock: Dock
  rect: Rect
  offsetY: number
}): React.JSX.Element {
  const dockAct = useStore((s) => s.dockAct)
  const three = useStore((s) => s.dockThree)
  const [open, setOpen] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)

  // A press anywhere outside the bar (which holds the buttons and the menu) closes the menu. The
  // check runs on the press itself, before any re-render, so the press that opens the menu never
  // closes it. Escape closes it too, wherever the keyboard is: after a click it is still in the
  // parent's terminal, which must not get that Escape (it would interrupt the agent).
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent): void => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const choose = (l: PaneLayout): void => {
    setOpen(false)
    dockAct(parent.id, { type: 'choose', layout: l })
  }

  const waiting = waitingIds(dock).length
  const shown = filledSlots(dock)
  const choices = dock.offer ? offerChoices(dock, three) : []
  const layout = dock.layout ?? 'single'

  return (
    <div ref={barRef} className="dock-bar" style={boxStyle(rect, offsetY)}>
      <span className="dock-title">Subagents</span>
      <span className="dock-count">
        {shown} shown{waiting > 0 ? ` · ${waiting} waiting` : ''} · {PANE_LAYOUTS[layout].label}
      </span>
      <span className="dock-spacer" />
      {choices.length === 1 && (
        <button
          key="chip"
          type="button"
          className="dock-chip"
          onMouseDown={keepFocus}
          onClick={() => choose(choices[0])}
        >
          +{waiting} waiting · Make room
        </button>
      )}
      {choices.length > 1 && (
        <button
          key="chip"
          type="button"
          className="dock-chip"
          aria-expanded={open}
          onMouseDown={keepFocus}
          onClick={() => setOpen((o) => !o)}
        >
          +{waiting} waiting · Choose layout ▾
        </button>
      )}
      <button
        key="layout"
        type="button"
        className="dock-layout-button"
        aria-expanded={open}
        onMouseDown={keepFocus}
        onClick={() => setOpen((o) => !o)}
      >
        Layout ▾
      </button>
      {open && <LayoutMenu dock={dock} three={three} onChoose={choose} />}
    </div>
  )
}

/** One slot of the dock: a child's read-only reader, or an empty box. Takes drops of waiting tiles. */
function DockSlot({
  parent,
  dock,
  slot,
  rect,
  offsetY
}: {
  parent: SessionInfo
  dock: Dock
  slot: number
  rect: Rect
  offsetY: number
}): React.JSX.Element {
  const dockAct = useStore((s) => s.dockAct)
  const [over, setOver] = useState(false)
  const id = dock.slots[slot] ?? null
  const kid = id ? (dock.kids.find((k) => k.id === id) ?? dock.held[id]) : undefined
  const finished = kid?.status === 'finished'
  const accepts = (e: React.DragEvent): boolean => e.dataTransfer.types.includes(KID_DRAG_TYPE)

  return (
    <div
      className={`dock-pane${finished ? ' finished' : ''}${over ? ' drop' : ''}`}
      style={boxStyle(rect, offsetY)}
      onPointerDownCapture={() => dockAct(parent.id, { type: 'touch', slot })}
      onDragOver={(e) => {
        if (!accepts(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        setOver(false)
        if (!accepts(e)) return
        e.preventDefault()
        const kidId = e.dataTransfer.getData(KID_DRAG_TYPE)
        if (kidId) dockAct(parent.id, { type: 'place', id: kidId, slot })
      }}
    >
      {kid ? (
        <SubagentReader
          key={kid.id}
          parent={parent}
          kid={kid}
          bare
          compactLock
          onClose={finished ? () => dockAct(parent.id, { type: 'close', id: kid.id }) : undefined}
        />
      ) : (
        <div className="dock-empty">Empty slot. The next subagent lands here.</div>
      )}
    </div>
  )
}

/**
 * Full focus: up to four read-only panes of a session's children beside it, with a bar over them
 * and a note under them. Nothing here takes the keyboard from the parent's terminal.
 */
export function DockedPanes({
  parent,
  dock,
  rects,
  offsetY
}: {
  parent: SessionInfo
  dock: Dock
  rects: { bar: Rect; panes: Rect[]; note: Rect }
  offsetY: number
}): React.JSX.Element {
  return (
    <>
      {/* keyed by the session, so a layout menu left open does not carry over to the next one */}
      <DockBar key={parent.id} parent={parent} dock={dock} rect={rects.bar} offsetY={offsetY} />
      {rects.panes.map((rect, slot) => (
        <DockSlot
          key={slot}
          parent={parent}
          dock={dock}
          slot={slot}
          rect={rect}
          offsetY={offsetY}
        />
      ))}
      <div className="dock-note" style={boxStyle(rects.note, offsetY)}>
        No input here. To steer a subagent, reply in {parent.dirName}.
      </div>
    </>
  )
}
