import { describe, it, expect } from 'vitest'
import type { Layout } from '@shared/layout'
import { computePlacements, coverScale, paneRect, paneInnerSize } from './geometry'

const area = { w: 1200, h: 648 }
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `s${i}`)
const order8 = ids(8)
const [a, b] = order8

describe('computePlacements', () => {
  it('grid, 8 sessions: 4 columns of 270x250 with 24 gaps', () => {
    const p = computePlacements({ mode: 'grid' }, order8, area)
    expect(p.byId[order8[0]].rect).toEqual({ x: 24, y: 8, w: 270, h: 250 })
    expect(p.byId[order8[5]].rect).toMatchObject({ x: 318, y: 282 })
    for (const id of order8) expect(p.byId[id].role).toBe('tile')
    expect(p.emptySlot).toBeNull()
  })

  it('grid, 9 sessions: content taller than the area so it scrolls', () => {
    const p = computePlacements({ mode: 'grid' }, ids(9), area)
    expect(p.contentHeight).toBeGreaterThan(648)
  })

  it('full(a), 8 sessions: a is the pane, the other 7 form the strip in order', () => {
    const p = computePlacements({ mode: 'full', id: a }, order8, area)
    expect(p.byId[a].role).toBe('pane')
    expect(p.byId[a].rect.x).toBe(24)
    expect(p.byId[a].rect.w).toBe(1152)
    const strip = order8.slice(1).map((id) => p.byId[id])
    strip.forEach((s, i) => {
      expect(s.role).toBe('strip')
      expect(s.rect.w).toBe(156)
      expect(s.rect.h).toBe(104)
      expect(s.rect.x).toBe(24 + i * 166)
    })
    expect(strip[0].rect.y + 104 + 12).toBe(648)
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
    return order.slice(1).map((id) => p.byId[id])
  }

  it('8 sessions in full at 1200 wide: 7 strip tiles of 156, none hidden', () => {
    const s = strip(8, 1200)
    expect(s).toHaveLength(7)
    for (const t of s) {
      expect(t.rect.w).toBe(156)
      expect(t.rect.h).toBe(104)
      expect(t.hidden).toBeFalsy()
    }
  })

  it('12 sessions in full at 900 wide: 11 tiles of 68, none hidden, none past x 876', () => {
    const s = strip(12, 900)
    expect(s).toHaveLength(11)
    for (const t of s) {
      expect(t.rect.w).toBe(68)
      expect(t.hidden).toBeFalsy()
      expect(t.rect.x + t.rect.w).toBeLessThanOrEqual(876)
    }
  })

  it('20 sessions in full at 900 wide: width 56, the tiles that do not fit are hidden', () => {
    const s = strip(20, 900)
    for (const t of s) expect(t.rect.w).toBe(56)
    const shown = s.filter((t) => !t.hidden)
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.length).toBeLessThan(19)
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
