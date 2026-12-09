import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { emptyDock, shownKids } from '@shared/dock'
import { activeId, paneIds, type Layout } from '@shared/layout'
import type { SessionId, Side } from '@shared/types'
import { computePlacements, type KidsView } from '../geometry'
import { terminals } from '../terminal/registry'
import { useStore } from '../store'
import { Tile } from './Tile'
import { FocusHeader } from './FocusHeader'
import { EmptySlot } from './EmptySlot'
import { ChildColumn, FamilyPanel } from './Subagents'
import { DockedPanes } from './DockedPanes'
import { useTileDrag } from './useTileDrag'
import { ViewingTile } from './ViewingTile'
import { UndoClose } from './UndoClose'

const RESIZE_SETTLE_MS = 100

function sideOf(layout: Layout, id: SessionId): Side | null {
  if (layout.mode !== 'split') return null
  if (layout.left === id) return 'left'
  if (layout.right === id) return 'right'
  return null
}

/** Measures the stage into the store; `resizing` is true until it has been still for 100 ms. */
function useStageSize(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const setArea = useStore((s) => s.setArea)
  const [resizing, setResizing] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let first = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const ro = new ResizeObserver(() => {
      setArea({ w: el.clientWidth, h: el.clientHeight })
      if (first) {
        first = false
        return
      }
      setResizing(true)
      clearTimeout(timer)
      timer = setTimeout(() => setResizing(false), RESIZE_SETTLE_MS)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      clearTimeout(timer)
    }
  }, [ref, setArea])
  return resizing
}

/** Panes are interactive and notify main when entered; only the active pane keeps focus. */
function usePaneFocus(layout: Layout): void {
  const prev = useRef<SessionId[]>([])
  useEffect(() => {
    const now = paneIds(layout)
    for (const id of prev.current) if (!now.includes(id)) terminals.setInteractive(id, false)
    for (const id of now) {
      if (prev.current.includes(id)) continue
      terminals.setInteractive(id, true)
      window.am.notifyFocused(id)
    }
    prev.current = now

    const focusId = activeId(layout)
    if (focusId) {
      terminals.setInteractive(focusId, true) // already interactive; this moves keyboard focus to it
    } else if (layout.mode === 'split') {
      // the active slot is empty: no pane may keep the keyboard
      const el = document.activeElement
      if (el instanceof HTMLElement && el.closest('.tile')) el.blur()
    }
  }, [layout])
}

export function TileLayer(): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const sessions = useStore((s) => s.sessions)
  const order = useStore((s) => s.order)
  const layout = useStore((s) => s.layout)
  const area = useStore((s) => s.area)
  const family = useStore((s) => s.family)
  const docks = useStore((s) => s.docks)
  const resizing = useStageSize(stageRef)
  usePaneFocus(layout)

  // The grid's scroll position is kept while in focus: tiles are offset by it so they morph
  // from where they were on screen and land back there on "All agents".
  const [gridScroll, setGridScroll] = useState(0)
  const isGrid = layout.mode === 'grid'
  const offsetY = isGrid ? 0 : gridScroll

  // Sessions with subagents get a stack and a count; one family at a time can be opened.
  const familyParent = family ? sessions[family.parent] : undefined
  const selectedKid = familyParent?.subagents?.some((k) => k.id === family?.child)
    ? (family?.child ?? null)
    : null
  // Full focus shows the focused session's children as docked panes instead of one transcript.
  const fullId = layout.mode === 'full' ? layout.id : null
  const dock = fullId ? (docks[fullId] ?? emptyDock) : null
  const kidsView: KidsView = {
    withKids: new Set(
      order.filter(
        // the focused session's column follows its dock: finished children in no pane are gone
        (id) =>
          id === fullId && dock
            ? shownKids(dock).length > 0 || dock.layout !== null
            : (sessions[id]?.subagents?.length ?? 0) > 0
      )
    ),
    open: familyParent?.id ?? null,
    reading: selectedKid !== null && fullId === null,
    docked: dock?.layout ?? null
  }
  const {
    byId,
    viewing,
    emptySlot,
    contentHeight,
    familyPanel,
    childColumn,
    reader,
    dock: dockRects,
    childRows
  } = computePlacements(layout, order, area, kidsView)
  const { drag, onGrab, onNudge } = useTileDrag(contentRef, { order, byId, viewing, offsetY })
  const focused = layout.mode === 'full' ? sessions[layout.id] : undefined
  const innerHeight = isGrid ? contentHeight : Math.max(contentHeight, offsetY + area.h)

  return (
    <div ref={stageRef} className={resizing ? 'stage instant' : 'stage'}>
      <div
        className="stage-scroll"
        style={{ overflowY: isGrid ? 'auto' : 'hidden' }}
        onScroll={(e) => {
          if (isGrid) setGridScroll(e.currentTarget.scrollTop)
        }}
      >
        <div ref={contentRef} className="stage-content" style={{ height: innerHeight }}>
          {order.map((id) => {
            const info = sessions[id]
            const placement = viewing[id]
            if (!info || !placement || placement.hidden) return null
            const side = sideOf(layout, id)
            return (
              <ViewingTile
                key={id}
                info={info}
                placement={placement}
                side={side}
                active={side === null || (layout.mode === 'split' && side === layout.active)}
                offsetY={offsetY}
              />
            )
          })}
          {order.map((id) => {
            const info = sessions[id]
            const placement = byId[id]
            if (!info || !placement) return null
            const side = placement.role === 'pane' ? sideOf(layout, id) : null
            return (
              <Tile
                key={id}
                info={info}
                placement={placement}
                splitSide={side}
                active={layout.mode === 'split' && side === layout.active}
                offsetY={offsetY}
                resizing={resizing}
                dragAt={drag?.id === id ? drag : null}
                onGrab={onGrab}
                onNudge={onNudge}
              />
            )
          })}
          {familyPanel && familyParent && (
            <FamilyPanel parent={familyParent} rect={familyPanel} selectedId={selectedKid} />
          )}
          {childRows.map(({ id, row, reader: over }) => {
            const parent = sessions[id]
            return parent ? (
              <ChildColumn
                key={id}
                parent={parent}
                column={row}
                reader={over}
                selectedId={id === familyParent?.id ? selectedKid : null}
                offsetY={offsetY}
                row
              />
            ) : null
          })}
          {childColumn && focused && (
            <ChildColumn
              parent={focused}
              column={childColumn}
              reader={reader}
              selectedId={focused.id === familyParent?.id ? selectedKid : null}
              offsetY={offsetY}
              dock={dock ?? undefined}
            />
          )}
          {dockRects && focused && dock && (
            <DockedPanes parent={focused} dock={dock} rects={dockRects} offsetY={offsetY} />
          )}
        </div>
      </div>
      {emptySlot && layout.mode === 'split' && (
        <EmptySlot
          side={emptySlot.side}
          rect={emptySlot.rect}
          active={layout.active === emptySlot.side}
        />
      )}
      <FocusHeader />
      <UndoClose />
    </div>
  )
}
