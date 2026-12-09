import type { SubagentInfo } from './subagents'

export type PaneLayout = 'single' | 'stack' | 'wideTop' | 'quad'

export const PANE_LAYOUTS: Record<PaneLayout, { slots: number; label: string; areas: string[] }> = {
  single: { slots: 1, label: 'Single', areas: ['a'] },
  stack: { slots: 2, label: 'Top / bottom', areas: ['a', 'b'] },
  wideTop: { slots: 3, label: 'Wide top', areas: ['a a', 'b c'] },
  quad: { slots: 4, label: 'Quadrants', areas: ['a d', 'b c'] }
}

export interface Dock {
  layout: PaneLayout | null
  /** Child ids by slot a, b, c, d; length = PANE_LAYOUTS[layout].slots. */
  slots: (string | null)[]
  /** As last synced. */
  kids: SubagentInfo[]
  /** Finished children kept because they are in a pane. */
  held: Record<string, SubagentInfo>
  /** New since the last settle. */
  arrivals: string[]
  /** The chip is shown. */
  offer: boolean
  /** The pane last clicked; 0 until then. */
  lastSlot: number
}

export const emptyDock: Dock = {
  layout: null,
  slots: [],
  kids: [],
  held: {},
  arrivals: [],
  offer: false,
  lastSlot: 0
}

export type DockAction =
  | { type: 'sync'; kids: SubagentInfo[]; now: number }
  | { type: 'settle' }
  | { type: 'choose'; layout: PaneLayout }
  | { type: 'place'; id: string; slot?: number }
  | { type: 'close'; id: string }
  | { type: 'touch'; slot: number }

/** The most panes a dock has. */
export const MAX_SLOTS = 4

/** How many of the dock's slots hold a child. */
export function filledSlots(d: Dock): number {
  return d.slots.filter((s) => s !== null).length
}

/** `next` has an arrival `prev` did not: the settle wait starts again. */
export function newArrivals(prev: Dock, next: Dock): boolean {
  const had = new Set(prev.arrivals)
  return next.arrivals.some((id) => !had.has(id))
}

function byAge(a: SubagentInfo, b: SubagentInfo): number {
  return a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/** Kids plus held entries not in kids, oldest first. */
export function shownKids(d: Dock): SubagentInfo[] {
  const live = new Set(d.kids.map((k) => k.id))
  const extra = Object.values(d.held).filter((h) => !live.has(h.id))
  return [...d.kids, ...extra].sort(byAge)
}

/** Shown kids not in a slot, oldest first. */
export function waitingIds(d: Dock): string[] {
  const placed = new Set(d.slots.filter((s): s is string => s !== null))
  return shownKids(d)
    .map((k) => k.id)
    .filter((id) => !placed.has(id))
}

export function fitsLayout(count: number, three: PaneLayout): PaneLayout {
  if (count <= 1) return 'single'
  if (count === 2) return 'stack'
  if (count === 3) return three
  return 'quad'
}

export function offerChoices(d: Dock, three: PaneLayout): PaneLayout[] {
  const count = Math.min(MAX_SLOTS, shownKids(d).length)
  if (count === 3) return [three, three === 'wideTop' ? 'quad' : 'wideTop']
  return [fitsLayout(count, three)]
}

/**
 * A child listed as finished counts the same as one that left the list: `kids` only ever holds
 * working children. A finished child in a slot is held; any other is dropped.
 */
function sync(d: Dock, listed: SubagentInfo[], now: number): Dock {
  const kids = listed.filter((k) => k.status !== 'finished')
  const finished = new Map(listed.filter((k) => k.status === 'finished').map((k) => [k.id, k]))
  const known = new Set([...d.kids.map((k) => k.id), ...Object.keys(d.held)])
  const live = new Set(kids.map((k) => k.id))
  const fresh = kids
    .filter((k) => !known.has(k.id))
    .sort(byAge)
    .map((k) => k.id)
  const arrivals = [...d.arrivals.filter((id) => live.has(id)), ...fresh]

  const held: Record<string, SubagentInfo> = {}
  const slotted = new Set(d.slots.filter((s): s is string => s !== null))
  for (const [id, info] of Object.entries(d.held)) {
    if (!live.has(id)) held[id] = info
  }
  for (const k of d.kids) {
    if (!live.has(k.id) && slotted.has(k.id) && !held[k.id]) {
      const done = finished.get(k.id)
      held[k.id] = { ...(done ?? k), status: 'finished', endedAt: done?.endedAt ?? now }
    }
  }
  return { ...d, kids, held, arrivals }
}

function settle(d: Dock): Dock {
  if (d.arrivals.length === 0) return d
  let layout = d.layout
  let slots = d.slots
  const arrivals = d.arrivals
  if (layout === null && waitingIds(d).length > 0) {
    layout = 'single'
    slots = [null]
  }
  const next: Dock = { ...d, layout, slots: [...slots], arrivals: [] }
  if (layout !== null) {
    const queue = arrivals.filter(
      (id) => !next.slots.includes(id) && d.kids.some((k) => k.id === id)
    )
    if (d.layout === null && queue.length > 0) next.slots[0] = queue.shift()!
    for (let i = 0; i < next.slots.length && queue.length > 0; i++) {
      if (next.slots[i] === null) next.slots[i] = queue.shift()!
    }
  }
  next.offer = waitingIds(next).length > 0 && next.slots.length < MAX_SLOTS
  return next
}

/** A finished child that holds no slot leaves the dock entirely. */
function dropUnslotted(d: Dock): Dock {
  const held: Record<string, SubagentInfo> = {}
  for (const [id, info] of Object.entries(d.held)) {
    if (d.slots.includes(id)) held[id] = info
  }
  return { ...d, held }
}

function choose(d: Dock, layout: PaneLayout): Dock {
  const count = PANE_LAYOUTS[layout].slots
  const ordered = [...d.slots.filter((s): s is string => s !== null), ...waitingIds(d)]
  const slots: (string | null)[] = Array.from({ length: count }, (_, i) => ordered[i] ?? null)
  return dropUnslotted({
    ...d,
    layout,
    slots,
    offer: false,
    lastSlot: d.lastSlot < count ? d.lastSlot : 0
  })
}

function place(d: Dock, id: string, slot?: number): Dock {
  if (d.layout === null) return d
  if (d.slots.includes(id)) return d
  if (!shownKids(d).some((k) => k.id === id)) return d
  let target = slot
  if (target === undefined) {
    const empty = d.slots.indexOf(null)
    target = empty >= 0 ? empty : d.lastSlot
  }
  if (target < 0 || target >= d.slots.length) return d
  const slots = [...d.slots]
  slots[target] = id
  return dropUnslotted({ ...d, slots })
}

function close(d: Dock, id: string): Dock {
  const slots = d.slots.map((s) => (s === id ? null : s))
  const held = { ...d.held }
  delete held[id]
  const next: Dock = { ...d, slots, held }
  if (slots.every((s) => s === null) && shownKids(next).length === 0) {
    return { ...next, layout: null, slots: [], lastSlot: 0 }
  }
  return next
}

function step(d: Dock, a: DockAction): Dock {
  switch (a.type) {
    case 'sync':
      return sync(d, a.kids, a.now)
    case 'settle':
      return settle(d)
    case 'choose':
      return choose(d, a.layout)
    case 'place':
      return place(d, a.id, a.slot)
    case 'close':
      return close(d, a.id)
    case 'touch':
      return a.slot === d.lastSlot ? d : { ...d, lastSlot: a.slot }
  }
}

function same(a: Dock, b: Dock): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function reduceDock(d: Dock, a: DockAction): Dock {
  let next = step(d, a)
  if (next.offer && waitingIds(next).length === 0) next = { ...next, offer: false }
  return next === d || same(next, d) ? d : next
}
