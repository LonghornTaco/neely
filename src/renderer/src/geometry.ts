import { paneIds, type Layout } from '@shared/layout'
import type { SessionId, Side } from '@shared/types'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export type Role = 'tile' | 'strip' | 'pane'
export interface Placement {
  rect: Rect
  role: Role
  /** Height of the info footer under the terminal (0 on a full pane). */
  footer: number
  /** A strip tile that does not fit across the window: not drawn, not focusable. */
  hidden?: boolean
}
export interface Area {
  w: number
  h: number
}

// All values from the mockup (GridFocus). `area` is the region below the title bar and toolbar.
export const TITLE_BAR_H = 44
export const TOOLBAR_H = 68
/** Right part of the title bar where Electron draws the window buttons. */
export const WINDOW_BUTTONS_W = 140
const SIDE = 24
const GRID_COLS = 4
const GRID_GAP = 24
const GRID_TOP = 8
const GRID_BOTTOM = 24
const TILE_ASPECT = 250 / 270
export const HEADER_TOP = 2
export const HEADER_H = 48
const PANE_TOP = 58
const SPLIT_GAP = 16
const STRIP_W = 156
const STRIP_MIN_W = 56
const STRIP_H = 104
const STRIP_GAP = 10
const STRIP_BOTTOM = 12
const STRIP_ABOVE = 24

const FOOTER = { tile: 66, strip: 46, split: 48, full: 0 } as const
/** Inset between a tile's screen edge and the (scaled) terminal inside it. */
const SCREEN_PAD: Record<Role, number> = { tile: 10, strip: 6, pane: 12 }

export function screenPad(role: Role): number {
  return SCREEN_PAD[role]
}

/** Size of the terminal area inside a placement: the rect minus footer and screen padding. */
export function innerSize(p: Placement): { width: number; height: number } {
  const pad = SCREEN_PAD[p.role]
  return {
    width: Math.max(1, p.rect.w - 2 * pad),
    height: Math.max(1, p.rect.h - p.footer - 2 * pad)
  }
}

/**
 * Scale that makes a terminal of `natural` size cover `box` (anchored bottom-left, the
 * overflow is cropped). Used for tiles and strip tiles; panes are drawn at scale 1.
 */
export function coverScale(
  natural: { width: number; height: number },
  box: { width: number; height: number }
): number {
  return Math.max(box.width / natural.width, box.height / natural.height)
}

function stripTop(area: Area): number {
  return area.h - STRIP_BOTTOM - STRIP_H
}

export function paneRect(mode: 'full' | 'split', side: Side, area: Area): Rect {
  const h = Math.max(1, stripTop(area) - STRIP_ABOVE - PANE_TOP)
  const fullW = area.w - 2 * SIDE
  if (mode === 'full') return { x: SIDE, y: PANE_TOP, w: fullW, h }
  const w = Math.floor((fullW - SPLIT_GAP) / 2)
  return { x: side === 'left' ? SIDE : SIDE + w + SPLIT_GAP, y: PANE_TOP, w, h }
}

/** Terminal size of a pane in `mode`; the size a pty is fitted to. */
export function paneInnerSize(
  mode: 'full' | 'split',
  area: Area
): { width: number; height: number } {
  return innerSize({
    rect: paneRect(mode, 'left', area),
    role: 'pane',
    footer: mode === 'full' ? FOOTER.full : FOOTER.split
  })
}

function gridPlacements(
  order: SessionId[],
  area: Area
): {
  byId: Record<SessionId, Placement>
  contentHeight: number
} {
  const w = Math.max(1, Math.floor((area.w - 2 * SIDE - (GRID_COLS - 1) * GRID_GAP) / GRID_COLS))
  const h = Math.round(w * TILE_ASPECT)
  const byId: Record<SessionId, Placement> = {}
  order.forEach((id, i) => {
    const col = i % GRID_COLS
    const row = Math.floor(i / GRID_COLS)
    byId[id] = {
      rect: { x: SIDE + col * (w + GRID_GAP), y: GRID_TOP + row * (h + GRID_GAP), w, h },
      role: 'tile',
      footer: FOOTER.tile
    }
  })
  const rows = Math.ceil(order.length / GRID_COLS)
  const contentHeight = rows === 0 ? 0 : GRID_TOP + rows * h + (rows - 1) * GRID_GAP + GRID_BOTTOM
  return { byId, contentHeight }
}

export function computePlacements(
  layout: Layout,
  order: SessionId[],
  area: Area
): {
  byId: Record<SessionId, Placement>
  emptySlot: { side: Side; rect: Rect } | null
  contentHeight: number
} {
  if (layout.mode === 'grid') return { ...gridPlacements(order, area), emptySlot: null }

  const byId: Record<SessionId, Placement> = {}
  const known = new Set(order)
  let emptySlot: { side: Side; rect: Rect } | null = null

  if (layout.mode === 'full') {
    if (known.has(layout.id))
      byId[layout.id] = { rect: paneRect('full', 'left', area), role: 'pane', footer: FOOTER.full }
  } else {
    for (const side of ['left', 'right'] as const) {
      const id = layout[side]
      const rect = paneRect('split', side, area)
      if (id === null) emptySlot = { side, rect }
      else if (known.has(id)) byId[id] = { rect, role: 'pane', footer: FOOTER.split }
    }
  }

  const shown = new Set(paneIds(layout))
  const strip = order.filter((id) => !shown.has(id))
  const n = strip.length
  const room = area.w - 2 * SIDE
  const w = Math.min(
    STRIP_W,
    Math.max(STRIP_MIN_W, Math.floor((room - (n - 1) * STRIP_GAP) / Math.max(1, n)))
  )
  // how many tiles of width w fit across: k * w + (k - 1) * gap <= room
  const fits = Math.max(1, Math.floor((room + STRIP_GAP) / (w + STRIP_GAP)))
  const y = stripTop(area)
  strip.forEach((id, i) => {
    const hidden = i >= fits
    // hidden tiles sit on the last visible slot so nothing extends past the stage edge
    const slot = hidden ? fits - 1 : i
    byId[id] = {
      rect: { x: SIDE + slot * (w + STRIP_GAP), y, w, h: STRIP_H },
      role: 'strip',
      footer: FOOTER.strip,
      ...(hidden ? { hidden: true } : {})
    }
  })

  return { byId, emptySlot, contentHeight: area.h }
}
