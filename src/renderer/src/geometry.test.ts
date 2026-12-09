import { describe, it, expect } from 'vitest'
import type { Layout } from '@shared/layout'
import {
  computePlacements,
  coverScale,
  innerSize,
  nearestSlot,
  paneRect,
  paneInnerSize,
  slotRects,
  titleBarInsets
} from './geometry'

describe('titleBarInsets', () => {
  it('keeps clear of the window buttons: on the left on macOS, on the right elsewhere', () => {
    expect(
      titleBarInsets('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36')
    ).toEqual({ paddingLeft: 84 })
    expect(titleBarInsets('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toEqual({
      paddingRight: 140
    })
  })
})

const area = { w: 1200, h: 648 }
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `s${i}`)
const order8 = ids(8)
const [a, b] = order8

describe('computePlacements', () => {
  it('grid, 8 sessions: 4 columns of 270x272 with 24 gaps', () => {
    const p = computePlacements({ mode: 'grid' }, order8, area)
    expect(p.byId[order8[0]].rect).toEqual({ x: 24, y: 8, w: 270, h: 272 })
    expect(p.byId[order8[5]].rect).toMatchObject({ x: 318, y: 304 })
    for (const id of order8) expect(p.byId[id].role).toBe('tile')
    expect(p.emptySlot).toBeNull()
  })

  it('grid, 9 sessions: content taller than the area so it scrolls', () => {
    const p = computePlacements({ mode: 'grid' }, ids(9), area)
    expect(p.contentHeight).toBeGreaterThan(648)
  })

  it('full(a), 8 sessions: a is the pane, and all 8 have a strip slot in order', () => {
    const p = computePlacements({ mode: 'full', id: a }, order8, area)
    expect(p.byId[a].role).toBe('pane')
    expect(p.byId[a].rect.x).toBe(24)
    expect(p.byId[a].rect.w).toBe(1152)
    // the viewed session keeps its slot, so the others do not move when it changes
    expect(Object.keys(p.viewing)).toEqual([a])
    const slots = order8.map((id) => (id === a ? p.viewing[id] : p.byId[id]))
    slots.forEach((s, i) => {
      expect(s.role).toBe('strip')
      expect(s.rect.w).toBe(135)
      expect(s.rect.h).toBe(104)
      expect(s.rect.x).toBe(24 + i * 145)
    })
    expect(slots[0].rect.y + 104 + 12).toBe(648)
  })

  it('full: viewing another session moves no strip slot', () => {
    const slotX = (viewed: string): number[] => {
      const p = computePlacements({ mode: 'full', id: viewed }, order8, area)
      return order8.map((id) => (p.viewing[id] ?? p.byId[id]).rect.x)
    }
    expect(slotX(order8[3])).toEqual(slotX(a))
  })

  it('split(a, b): both panes keep a strip slot; grid has none', () => {
    const p = computePlacements({ mode: 'split', left: a, right: b, active: 'left' }, order8, area)
    expect(Object.keys(p.viewing).sort()).toEqual([a, b])
    expect(p.viewing[b].rect.x).toBe(24 + 145)
    expect(computePlacements({ mode: 'grid' }, order8, area).viewing).toEqual({})
  })

  it('full: pane starts at y 58 and ends 24 above the strip', () => {
    const p = computePlacements({ mode: 'full', id: a }, order8, area)
    const pane = p.byId[a].rect
    expect(pane.y).toBe(58)
    expect(pane.y + pane.h + 24).toBe(p.byId[b].rect.y)
  })

  it('split(a, b): side by side with a 16 gap and equal widths, no empty slot', () => {
    const p = computePlacements({ mode: 'split', left: a, right: b, active: 'left' }, order8, area)
    expect(p.byId[a].rect.x).toBe(24)
    expect(p.byId[b].rect.x).toBe(24 + p.byId[a].rect.w + 16)
    expect(p.byId[a].rect.w).toBe(p.byId[b].rect.w)
    expect(p.byId[a].rect.w).toBe(568)
    expect(p.emptySlot).toBeNull()
  })

  it('split(a, null, right): the empty slot is the right split pane', () => {
    const p = computePlacements(
      { mode: 'split', left: a, right: null, active: 'right' },
      order8,
      area
    )
    expect(p.emptySlot).toEqual({ side: 'right', rect: paneRect('split', 'right', area) })
    expect(order8.slice(1).every((id) => p.byId[id].role === 'strip')).toBe(true)
  })

  it('strip tiles never overlap panes vertically', () => {
    const layouts: Layout[] = [
      { mode: 'full', id: a },
      { mode: 'split', left: a, right: b, active: 'right' },
      { mode: 'split', left: null, right: b, active: 'left' }
    ]
    for (const small of [area, { w: 900, h: 488 }]) {
      for (const l of layouts) {
        const p = computePlacements(l, order8, small)
        const placed = Object.values(p.byId)
        const panes = placed.filter((x) => x.role === 'pane')
        const strip = placed.filter((x) => x.role === 'strip')
        for (const s of strip)
          for (const q of panes) expect(s.rect.y).toBeGreaterThanOrEqual(q.rect.y + q.rect.h)
      }
    }
  })

  it('an id in the layout that is not in order does not throw', () => {
    expect(() => computePlacements({ mode: 'full', id: 'ghost' }, order8, area)).not.toThrow()
    const p = computePlacements(
      { mode: 'split', left: 'ghost', right: b, active: 'left' },
      order8,
      area
    )
    expect(p.byId['ghost']).toBeUndefined()
    expect(p.byId[b].role).toBe('pane')
  })
})

describe('paneInnerSize', () => {
  it('a full pane has no footer; a split pane loses its 48 px footer', () => {
    const full = paneInnerSize('full', area)
    const split = paneInnerSize('split', area)
    const rect = paneRect('full', 'left', area)
    expect(full.height).toBeGreaterThan(split.height)
    expect(full.width).toBeLessThan(rect.w)
    expect(full.height - split.height).toBe(48)
  })
})

describe('strip fit', () => {
  const strip = (n: number, w: number): ReturnType<typeof computePlacements>['byId'][string][] => {
    const order = ids(n)
    const p = computePlacements({ mode: 'full', id: order[0] }, order, { w, h: 648 })
    return order.map((id) => p.viewing[id] ?? p.byId[id])
  }

  it('7 sessions in full at 1200 wide: 7 slots of 156, none hidden', () => {
    const s = strip(7, 1200)
    expect(s).toHaveLength(7)
    for (const t of s) {
      expect(t.rect.w).toBe(156)
      expect(t.rect.h).toBe(104)
      expect(t.hidden).toBeFalsy()
    }
  })

  it('11 sessions in full at 900 wide: 11 slots of 68, none hidden, none past x 876', () => {
    const s = strip(11, 900)
    expect(s).toHaveLength(11)
    for (const t of s) {
      expect(t.rect.w).toBe(68)
      expect(t.hidden).toBeFalsy()
      expect(t.rect.x + t.rect.w).toBeLessThanOrEqual(876)
    }
  })

  it('20 sessions in full at 900 wide: width 56, the slots that do not fit are hidden', () => {
    const s = strip(20, 900)
    for (const t of s) expect(t.rect.w).toBe(56)
    const shown = s.filter((t) => !t.hidden)
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.length).toBeLessThan(20)
    expect(s.slice(shown.length).every((t) => t.hidden)).toBe(true)
    for (const t of s) expect(t.rect.x + t.rect.w).toBeLessThanOrEqual(876)
  })
})

describe('coverScale', () => {
  it('a wide terminal is scaled to the box height', () => {
    expect(coverScale({ width: 1152, height: 410 }, { width: 270, height: 184 })).toBeCloseTo(
      184 / 410
    )
  })
  it('a narrow terminal is scaled to the box width', () => {
    expect(coverScale({ width: 568, height: 410 }, { width: 270, height: 184 })).toBeCloseTo(
      270 / 568
    )
  })
})

describe('subagents', () => {
  const kids = (open: string | null, reading = false): Parameters<typeof computePlacements>[3] => ({
    withKids: new Set([a]),
    open,
    reading
  })

  it('grid: nothing changes while no family is open', () => {
    const plain = computePlacements({ mode: 'grid' }, order8, area)
    const p = computePlacements({ mode: 'grid' }, order8, area, kids(null))
    expect(p.byId).toEqual(plain.byId)
    expect(p.familyPanel).toBeNull()
  })

  it('grid: an open family puts a 176 panel under its row and moves the rows below down', () => {
    const plain = computePlacements({ mode: 'grid' }, order8, area)
    const p = computePlacements({ mode: 'grid' }, order8, area, kids(a))
    expect(p.familyPanel).toEqual({ x: 24, y: 8 + 272 + 22, w: 1152, h: 176 })
    expect(p.byId[order8[3]].rect).toEqual(plain.byId[order8[3]].rect)
    expect(p.byId[order8[4]].rect.y).toBe(plain.byId[order8[4]].rect.y + 22 + 176)
    expect(p.contentHeight).toBe(plain.contentHeight + 22 + 176)
  })

  it('grid: the panel is 316 tall while a transcript is open', () => {
    expect(computePlacements({ mode: 'grid' }, order8, area, kids(a, true)).familyPanel?.h).toBe(
      316
    )
  })

  it('grid: a family without subagents, or one that is gone, opens nothing', () => {
    expect(computePlacements({ mode: 'grid' }, order8, area, kids(b)).familyPanel).toBeNull()
    expect(computePlacements({ mode: 'grid' }, order8, area, kids('gone')).familyPanel).toBeNull()
  })

  it('full: a session without subagents keeps the full width', () => {
    const p = computePlacements({ mode: 'full', id: b }, order8, area, kids(null))
    expect(p.byId[b].rect).toEqual(paneRect('full', 'left', area))
    expect(p.childColumn).toBeNull()
    expect(p.reader).toBeNull()
  })

  it('full: a session with subagents gives up a column on the right', () => {
    const full = paneRect('full', 'left', area)
    const p = computePlacements({ mode: 'full', id: a }, order8, area, kids(null))
    expect(p.childColumn).toEqual({ x: 1176 - 136, y: full.y, w: 136, h: full.h })
    expect(p.byId[a].rect).toEqual({ ...full, w: 1152 - 136 - 10 })
    expect(p.reader).toBeNull()
  })

  it('full: an open transcript takes half of the pane, between the pane and the column', () => {
    const p = computePlacements({ mode: 'full', id: a }, order8, area, kids(a, true))
    const pane = p.byId[a].rect
    expect(pane.w).toBe(495)
    expect(p.reader).toEqual({ ...pane, x: 24 + 495 + 16 })
    expect(p.reader!.x + p.reader!.w).toBeLessThanOrEqual(p.childColumn!.x - 10)
  })

  it('full: a transcript chosen for another session does not dock here', () => {
    const p = computePlacements({ mode: 'full', id: a }, order8, area, {
      withKids: new Set([a, b]),
      open: b,
      reading: true
    })
    expect(p.reader).toBeNull()
    expect(p.childColumn).not.toBeNull()
  })

  describe('split', () => {
    const layout = { mode: 'split', left: a, right: b, active: 'left' } as const
    const plain = computePlacements(layout, order8, area)

    it('a pane with subagents keeps its place and gives 64 px above its footer to a row', () => {
      const p = computePlacements(layout, order8, area, kids(null))
      const pane = p.byId[a]
      expect(pane.rect).toEqual(plain.byId[a].rect)
      expect(innerSize(pane).height).toBe(innerSize(plain.byId[a]).height - 64)
      expect(p.childRows).toEqual([
        {
          id: a,
          row: { x: pane.rect.x, y: pane.rect.y + pane.rect.h - 48 - 64, w: pane.rect.w, h: 64 },
          reader: null
        }
      ])
      expect(p.childColumn).toBeNull()
    })

    it('the pane without subagents is unchanged, and so is everything without any', () => {
      const p = computePlacements(layout, order8, area, kids(null))
      expect(p.byId[b]).toEqual(plain.byId[b])
      expect(plain.childRows).toEqual([])
      expect(
        computePlacements({ mode: 'full', id: a }, order8, area, kids(null)).childRows
      ).toEqual([])
    })

    it('an open transcript covers the terminal of its own pane, down to the row', () => {
      const p = computePlacements(layout, order8, area, kids(a, true))
      const { rect } = p.byId[a]
      const [row] = p.childRows
      expect(row.reader).toEqual({ x: rect.x, y: rect.y, w: rect.w, h: row.row.y - rect.y })
    })

    it('each pane has its own row; a transcript opens only in the pane of its session', () => {
      const p = computePlacements(layout, order8, area, {
        withKids: new Set([a, b]),
        open: b,
        reading: true
      })
      expect(p.childRows.map((r) => [r.id, r.reader !== null])).toEqual([
        [a, false],
        [b, true]
      ])
    })
  })
})

describe('nearestSlot', () => {
  const slots = ['a', 'b', 'c'].map((id, i) => ({ id, rect: { x: i * 110, y: 0, w: 100, h: 80 } }))
  it('is the slot whose center is closest', () => {
    expect(nearestSlot({ x: 50, y: 40 }, slots)).toBe('a')
    expect(nearestSlot({ x: 104, y: 40 }, slots)).toBe('a')
    expect(nearestSlot({ x: 106, y: 40 }, slots)).toBe('b')
    expect(nearestSlot({ x: 900, y: -300 }, slots)).toBe('c')
  })
  it('is null without slots', () => {
    expect(nearestSlot({ x: 0, y: 0 }, [])).toBeNull()
  })
})

describe('dock', () => {
  const big = { w: 1600, h: 1000 }
  const withDock = (
    docked: 'quad' | null
  ): NonNullable<Parameters<typeof computePlacements>[3]> => ({
    withKids: new Set([a]),
    open: null,
    reading: false,
    docked
  })

  it('full: a quad dock sits between the parent pane and the child column', () => {
    const p = computePlacements({ mode: 'full', id: a }, order8, big, withDock('quad'))
    expect(p.byId[a].rect).toEqual({ x: 24, y: 58, w: 695, h: 802 })
    expect(p.childColumn).toEqual({ x: 1440, y: 58, w: 136, h: 802 })
    expect(p.reader).toBeNull()
    expect(p.dock!.bar).toEqual({ x: 735, y: 58, w: 695, h: 32 })
    expect(p.dock!.note).toEqual({ x: 735, y: 836, w: 695, h: 24 })
    expect(p.dock!.panes).toEqual([
      { x: 735, y: 98, w: 343, h: 361 },
      { x: 735, y: 467, w: 343, h: 361 },
      { x: 1086, y: 467, w: 344, h: 361 },
      { x: 1086, y: 98, w: 344, h: 361 }
    ])
  })

  it('full: a dock replaces the reader even while a transcript is open', () => {
    const k = { ...withDock('quad'), open: a, reading: true }
    expect(computePlacements({ mode: 'full', id: a }, order8, big, k).reader).toBeNull()
  })

  it('docked null keeps today placements; grid and split have no dock', () => {
    const plain = computePlacements({ mode: 'full', id: a }, order8, big, withDock(null))
    expect(plain.dock).toBeNull()
    expect(plain.byId[a].rect.w).toBe(1552 - 136 - 10)
    const split = { mode: 'split', left: a, right: b, active: 'left' } as const
    expect(computePlacements(split, order8, big, withDock('quad')).dock).toBeNull()
    expect(computePlacements({ mode: 'grid' }, order8, big, withDock('quad')).dock).toBeNull()
  })

  it('slotRects: wideTop spans the top row, stack and single fill the box', () => {
    const box = { x: 0, y: 0, w: 100, h: 100 }
    expect(slotRects('wideTop', box)).toEqual([
      { x: 0, y: 0, w: 100, h: 46 },
      { x: 0, y: 54, w: 46, h: 46 },
      { x: 54, y: 54, w: 46, h: 46 }
    ])
    expect(slotRects('stack', box)).toEqual([
      { x: 0, y: 0, w: 100, h: 46 },
      { x: 0, y: 54, w: 100, h: 46 }
    ])
    expect(slotRects('single', box)).toEqual([box])
  })
})
