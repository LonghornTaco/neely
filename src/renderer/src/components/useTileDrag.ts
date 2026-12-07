import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { SessionId } from '@shared/types'
import { nearestSlot, type Placement, type Role } from '../geometry'
import { useStore } from '../store'

/** A press becomes a drag once the pointer has moved this far; less is a click. */
const DRAG_START_PX = 5

export interface TileDrag {
  id: SessionId
  /** Top-left of the dragged tile, in the coordinates the tiles are placed in. */
  x: number
  y: number
}

interface View {
  order: SessionId[]
  byId: Record<SessionId, Placement>
  /** The strip slots of the sessions shown as panes. */
  viewing: Record<SessionId, Placement>
  offsetY: number
}

/**
 * The slot `id` has among tiles of `role`. In the strip a session shown as a pane has a slot
 * too, so a strip tile can be moved to either side of it.
 */
function slotOf(view: View, id: SessionId, role: Role | undefined): Placement | undefined {
  const own = view.byId[id]
  if (own?.role === role) return own
  return role === 'strip' ? view.viewing[id] : undefined
}

/** The tiles `id` can trade places with: the visible ones drawn the same way (grid or strip). */
function peers(view: View, id: SessionId): { id: SessionId; slot: Placement }[] {
  const role = view.byId[id]?.role
  return view.order.flatMap((x) => {
    const slot = slotOf(view, x, role)
    return slot && !slot.hidden ? [{ id: x, slot }] : []
  })
}

/**
 * Reordering tiles: drag one (grid tile or strip tile) and the others make room where it is
 * held; Alt+Left/Right moves the focused one by a place. The new order is sent to main when the
 * tile is let go.
 */
export function useTileDrag(
  contentRef: React.RefObject<HTMLDivElement | null>,
  view: View
): {
  drag: TileDrag | null
  onGrab(id: SessionId, e: React.PointerEvent): void
  onNudge(id: SessionId, by: -1 | 1): void
} {
  const [drag, setDrag] = useState<TileDrag | null>(null)
  const moveSession = useStore((s) => s.moveSession)
  const commitOrder = useStore((s) => s.commitOrder)
  const latest = useRef(view)
  useLayoutEffect(() => {
    latest.current = view
  })

  const onGrab = useCallback(
    (id: SessionId, e: React.PointerEvent): void => {
      const content = contentRef.current
      const held = latest.current.byId[id]
      if (e.button !== 0 || !content || !held) return
      const start = { x: e.clientX, y: e.clientY }
      const box = content.getBoundingClientRect()
      const grab = {
        x: start.x - box.left - held.rect.x,
        y: start.y - box.top - held.rect.y - latest.current.offsetY
      }
      let dragging = false

      const move = (ev: PointerEvent): void => {
        if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_START_PX)
          return
        dragging = true
        const at = content.getBoundingClientRect()
        const x = ev.clientX - at.left - grab.x
        const y = ev.clientY - at.top - grab.y
        setDrag({ id, x, y })

        const now = latest.current
        const me = now.byId[id]
        // After a move the placements are a render behind the order; wait for them to catch up,
        // or the tile would be sent straight back.
        if (!me || now.order !== useStore.getState().order) return
        const slots = peers(now, id).map(({ id: sid, slot }) => ({
          id: sid,
          rect: { ...slot.rect, y: slot.rect.y + now.offsetY }
        }))
        const over = nearestSlot({ x: x + me.rect.w / 2, y: y + me.rect.h / 2 }, slots)
        if (over && over !== id) moveSession(id, over)
      }

      const end = (): void => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        if (!dragging) return
        setDrag(null)
        commitOrder()
        // Letting go is not a click on the tile: swallow the click the browser sends next.
        const swallow = (c: MouseEvent): void => {
          c.stopPropagation()
          c.preventDefault()
        }
        window.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
      }

      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    },
    [contentRef, moveSession, commitOrder]
  )

  const onNudge = useCallback(
    (id: SessionId, by: -1 | 1): void => {
      const list = peers(latest.current, id).map((p) => p.id)
      const over = list[list.indexOf(id) + by]
      if (!over) return
      moveSession(id, over)
      commitOrder()
    },
    [moveSession, commitOrder]
  )

  return { drag, onGrab, onNudge }
}
