import { paneIds, type Layout } from '@shared/layout'
import { PANE_LAYOUTS, type PaneLayout } from '@shared/dock'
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
  /** Split pane with subagents: height kept free between terminal and footer for their row. */
  reserved?: number
  /** A strip tile that does not fit across the window: not drawn, not focusable. */
  hidden?: boolean
}
export interface Area {
  w: number
  h: number
}
/** Which sessions have subagents, and which family (if any) the user has opened. */
export interface KidsView {
  withKids: ReadonlySet<SessionId>
  /** The session whose subagents are shown: the grid panel, or the reader in focus. */
  open: SessionId | null
  /** A subagent of `open` is selected, so its transcript is shown. */
  reading: boolean
  /** The dock layout of the focused session's subagent panes, or null when it has none. */
  docked?: PaneLayout | null
}
export interface Placements {
  byId: Record<SessionId, Placement>
  /**
   * Focus: the strip slot of each session shown as a pane. Every session keeps a slot, so the
   * strip does not rearrange when another session is picked; the slot holds a marker meanwhile.
   */
  viewing: Record<SessionId, Placement>
  emptySlot: { side: Side; rect: Rect } | null
  contentHeight: number
  /** Grid: the panel under the opened family's row. */
  familyPanel: Rect | null
  /** Full focus: the column of child tiles right of the pane. */
  childColumn: Rect | null
  /** Full focus: the read-only transcript docked beside the pane. */
  reader: Rect | null
  /** Full focus: the docked subagent panes between the parent pane and the child column. */
  dock: { bar: Rect; panes: Rect[]; note: Rect } | null
  /**
   * Split: for each pane whose session has subagents, the row of child tiles above its footer,
   * and (while one of them is being read) the transcript, which covers that pane's terminal.
   */
  childRows: { id: SessionId; row: Rect; reader: Rect | null }[]
}

// All values from the mockup (GridFocus). `area` is the region below the title bar and toolbar.
export const TITLE_BAR_H = 44
export const TOOLBAR_H = 68
/** Right part of the title bar where Electron draws the window buttons (Windows, Linux). */
export const WINDOW_BUTTONS_W = 140
/** Left part of the title bar where macOS draws its close, minimize and zoom buttons. */
export const MAC_BUTTONS_W = 84

/** The part of the title bar to keep clear of the window buttons, which macOS has on the left. */
export function titleBarInsets(userAgent: string): { paddingLeft?: number; paddingRight?: number } {
  return /Macintosh|Mac OS X/.test(userAgent)
    ? { paddingLeft: MAC_BUTTONS_W }
    : { paddingRight: WINDOW_BUTTONS_W }
}
const SIDE = 24
const GRID_COLS = 4
const GRID_GAP = 24
const GRID_TOP = 8
const GRID_BOTTOM = 24
const TILE_ASPECT = 272 / 270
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

// Subagents (mockups SubFamily and SubFocus).
const PANEL_GAP = 22
const PANEL_H = 176
const PANEL_READING_H = 316
/** A child tile is 132 wide with a 2 px margin for its ring. */
export const CHILD_TILE_W = 132
const CHILD_COL_W = CHILD_TILE_W + 4
const CHILD_COL_GAP = 10
const READER_GAP = 16
const DOCK_BAR_H = 32
const DOCK_NOTE_H = 24
const DOCK_GAP = 8
/** Split: a row of compact child tiles (48 high with a 2 px margin for the ring) and 6 around. */
const CHILD_ROW_H = 64

const FOOTER = { tile: 88, strip: 46, split: 48, full: 0 } as const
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
    height: Math.max(1, p.rect.h - p.footer - (p.reserved ?? 0) - 2 * pad)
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

/** Splits `size` into two parts around the dock gap; the second gets the odd pixel. */
function halves(size: number): [number, number] {
  const first = Math.max(1, Math.floor((size - DOCK_GAP) / 2))
  return [first, Math.max(1, size - DOCK_GAP - first)]
}

/** The rect of each slot (a, b, c, d in order) of a dock layout inside `box`. */
export function slotRects(layout: PaneLayout, box: Rect): Rect[] {
  const areas = PANE_LAYOUTS[layout].areas.map((row) => row.split(' '))
  const [w0, w1] = halves(box.w)
  const [h0, h1] = halves(box.h)
  const xs =
    areas[0].length === 1
      ? [{ x: box.x, w: box.w }]
      : [
          { x: box.x, w: w0 },
          { x: box.x + w0 + DOCK_GAP, w: w1 }
        ]
  const ys =
    areas.length === 1
      ? [{ y: box.y, h: box.h }]
      : [
          { y: box.y, h: h0 },
          { y: box.y + h0 + DOCK_GAP, h: h1 }
        ]
  const rects: Rect[] = []
  for (let slot = 0; slot < PANE_LAYOUTS[layout].slots; slot++) {
    const letter = String.fromCharCode(97 + slot)
    const rows: number[] = []
    const cols: number[] = []
    areas.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (cell !== letter) return
        rows.push(r)
        cols.push(c)
      })
    )
    const [r0, r1] = [Math.min(...rows), Math.max(...rows)]
    const [c0, c1] = [Math.min(...cols), Math.max(...cols)]
    rects.push({
      x: xs[c0].x,
      y: ys[r0].y,
      w: xs[c1].x + xs[c1].w - xs[c0].x,
      h: ys[r1].y + ys[r1].h - ys[r0].y
    })
  }
  return rects
}

function gridPlacements(
  order: SessionId[],
  area: Area,
  kids?: KidsView
): {
  byId: Record<SessionId, Placement>
  contentHeight: number
  familyPanel: Rect | null
} {
  const w = Math.max(1, Math.floor((area.w - 2 * SIDE - (GRID_COLS - 1) * GRID_GAP) / GRID_COLS))
  const h = Math.round(w * TILE_ASPECT)
  const byId: Record<SessionId, Placement> = {}
  // An opened family puts a panel under its row; the rows below move down by its height.
  const openAt = kids?.open && kids.withKids.has(kids.open) ? order.indexOf(kids.open) : -1
  const openRow = openAt < 0 ? -1 : Math.floor(openAt / GRID_COLS)
  const panelH = openRow < 0 ? 0 : kids?.reading ? PANEL_READING_H : PANEL_H
  const shift = openRow < 0 ? 0 : PANEL_GAP + panelH
  order.forEach((id, i) => {
    const col = i % GRID_COLS
    const row = Math.floor(i / GRID_COLS)
    const y = GRID_TOP + row * (h + GRID_GAP) + (openRow >= 0 && row > openRow ? shift : 0)
    byId[id] = {
      rect: { x: SIDE + col * (w + GRID_GAP), y, w, h },
      role: 'tile',
      footer: FOOTER.tile
    }
  })
  const rows = Math.ceil(order.length / GRID_COLS)
  const contentHeight =
    rows === 0 ? 0 : GRID_TOP + rows * h + (rows - 1) * GRID_GAP + shift + GRID_BOTTOM
  const familyPanel =
    openRow < 0
      ? null
      : {
          x: SIDE,
          y: GRID_TOP + openRow * (h + GRID_GAP) + h + PANEL_GAP,
          w: area.w - 2 * SIDE,
          h: panelH
        }
  return { byId, contentHeight, familyPanel }
}

export function computePlacements(
  layout: Layout,
  order: SessionId[],
  area: Area,
  kids?: KidsView
): Placements {
  if (layout.mode === 'grid')
    return {
      ...gridPlacements(order, area, kids),
      viewing: {},
      emptySlot: null,
      childColumn: null,
      reader: null,
      dock: null,
      childRows: []
    }

  const byId: Record<SessionId, Placement> = {}
  const known = new Set(order)
  let emptySlot: { side: Side; rect: Rect } | null = null
  let childColumn: Rect | null = null
  let reader: Rect | null = null
  let dock: Placements['dock'] = null
  const childRows: Placements['childRows'] = []

  if (layout.mode === 'full') {
    if (known.has(layout.id)) {
      const rect = paneRect('full', 'left', area)
      const docked = kids?.docked ?? null
      if (kids && (kids.withKids.has(layout.id) || docked)) {
        // The pane gives up a column for the child tiles, and half of the rest to the reader.
        childColumn = { ...rect, x: rect.x + rect.w - CHILD_COL_W, w: CHILD_COL_W }
        rect.w = Math.max(1, rect.w - CHILD_COL_W - CHILD_COL_GAP)
        if (docked) {
          // The pane and the dock share what the column leaves, side by side.
          const w = Math.max(1, Math.floor((rect.w - READER_GAP) / 2))
          const x = rect.x + w + READER_GAP
          const noteY = rect.y + rect.h - DOCK_NOTE_H
          const top = rect.y + DOCK_BAR_H + DOCK_GAP
          dock = {
            bar: { x, y: rect.y, w, h: DOCK_BAR_H },
            panes: slotRects(docked, { x, y: top, w, h: Math.max(1, noteY - DOCK_GAP - top) }),
            note: { x, y: noteY, w, h: DOCK_NOTE_H }
          }
          rect.w = w
        } else if (kids.open === layout.id && kids.reading) {
          const w = Math.max(1, Math.floor((rect.w - READER_GAP) / 2))
          reader = { ...rect, x: rect.x + w + READER_GAP, w }
          rect.w = w
        }
      }
      byId[layout.id] = { rect, role: 'pane', footer: FOOTER.full }
    }
  } else {
    for (const side of ['left', 'right'] as const) {
      const id = layout[side]
      const rect = paneRect('split', side, area)
      if (id === null) emptySlot = { side, rect }
      else if (known.has(id)) {
        byId[id] = { rect, role: 'pane', footer: FOOTER.split }
        if (!kids?.withKids.has(id)) continue
        // The pane keeps its place; its terminal gives up the height of the row.
        byId[id].reserved = CHILD_ROW_H
        const y = rect.y + rect.h - FOOTER.split - CHILD_ROW_H
        childRows.push({
          id,
          row: { x: rect.x, y, w: rect.w, h: CHILD_ROW_H },
          reader:
            kids.open === id && kids.reading
              ? { x: rect.x, y: rect.y, w: rect.w, h: y - rect.y }
              : null
        })
      }
    }
  }

  const shown = new Set(paneIds(layout))
  const viewing: Record<SessionId, Placement> = {}
  const n = order.length
  const room = area.w - 2 * SIDE
  const w = Math.min(
    STRIP_W,
    Math.max(STRIP_MIN_W, Math.floor((room - (n - 1) * STRIP_GAP) / Math.max(1, n)))
  )
  // how many tiles of width w fit across: k * w + (k - 1) * gap <= room
  const fits = Math.max(1, Math.floor((room + STRIP_GAP) / (w + STRIP_GAP)))
  const y = stripTop(area)
  order.forEach((id, i) => {
    const hidden = i >= fits
    // hidden tiles sit on the last visible slot so nothing extends past the stage edge
    const slot = hidden ? fits - 1 : i
    const placement: Placement = {
      rect: { x: SIDE + slot * (w + STRIP_GAP), y, w, h: STRIP_H },
      role: 'strip',
      footer: FOOTER.strip,
      ...(hidden ? { hidden: true } : {})
    }
    if (shown.has(id)) viewing[id] = placement
    else byId[id] = placement
  })

  return {
    byId,
    viewing,
    emptySlot,
    contentHeight: area.h,
    familyPanel: null,
    childColumn,
    reader,
    dock,
    childRows
  }
}

/**
 * The slot a dragged tile belongs in: the one whose center is nearest to the tile's center.
 * The tile's own slot is among them, so it only moves once it is closer to another.
 */
export function nearestSlot(
  center: { x: number; y: number },
  slots: { id: SessionId; rect: Rect }[]
): SessionId | null {
  let best: SessionId | null = null
  let bestDist = Infinity
  for (const { id, rect } of slots) {
    const d = (rect.x + rect.w / 2 - center.x) ** 2 + (rect.y + rect.h / 2 - center.y) ** 2
    if (d < bestDist) {
      best = id
      bestDist = d
    }
  }
  return best
}
