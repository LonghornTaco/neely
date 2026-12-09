import { describe, expect, it } from 'vitest'
import type { SubagentInfo } from './subagents'
import {
  emptyDock,
  fitsLayout,
  newArrivals,
  offerChoices,
  reduceDock,
  shownKids,
  waitingIds,
  type Dock
} from './dock'

function kid(
  id: string,
  startedAt: number,
  status: 'working' | 'finished' = 'working'
): SubagentInfo {
  return { id, type: 'Explore', description: id, status, startedAt }
}

const ids = (n: number): SubagentInfo[] =>
  Array.from({ length: n }, (_, i) => kid(`k${i + 1}`, i + 1))

function synced(n: number, now = 100): Dock {
  return reduceDock(emptyDock, { type: 'sync', kids: ids(n), now })
}

function dockWith(
  layout: Dock['layout'],
  slots: (string | null)[],
  n: number,
  extra: Partial<Dock> = {}
): Dock {
  return { ...emptyDock, layout, slots, kids: ids(n), ...extra }
}

describe('dock reducer', () => {
  it('sync adds new ids to arrivals and does not place them', () => {
    const d = synced(2)
    expect(d.arrivals).toEqual(['k1', 'k2'])
    expect(d.layout).toBeNull()
    expect(d.slots).toEqual([])
  })

  it('settle with no layout makes single holding the oldest arrival', () => {
    const d = reduceDock(synced(1), { type: 'settle' })
    expect(d.layout).toBe('single')
    expect(d.slots).toEqual(['k1'])
    expect(d.arrivals).toEqual([])
  })

  it('three kids before one settle: single with k1, offer on, k2 and k3 waiting', () => {
    const d = reduceDock(synced(3), { type: 'settle' })
    expect(d.layout).toBe('single')
    expect(d.slots).toEqual(['k1'])
    expect(d.offer).toBe(true)
    expect(waitingIds(d)).toEqual(['k2', 'k3'])
  })

  it('settle fills an empty slot with an arrival and moves nothing else', () => {
    const base = dockWith('stack', ['k1', null], 1)
    const d = reduceDock(reduceDock(base, { type: 'sync', kids: ids(2), now: 100 }), {
      type: 'settle'
    })
    expect(d.slots).toEqual(['k1', 'k2'])
    expect(d.offer).toBe(false)
  })

  it('with quad full a new arrival waits and offer stays false', () => {
    const base = dockWith('quad', ['k1', 'k2', 'k3', 'k4'], 4)
    const d = reduceDock(reduceDock(base, { type: 'sync', kids: ids(5), now: 100 }), {
      type: 'settle'
    })
    expect(d.slots).toEqual(['k1', 'k2', 'k3', 'k4'])
    expect(waitingIds(d)).toEqual(['k5'])
    expect(d.offer).toBe(false)
  })

  it('choose wideTop from stack with k3 waiting gives k1, k2, k3', () => {
    const base = dockWith('stack', ['k1', 'k2'], 3, { offer: true })
    const d = reduceDock(base, { type: 'choose', layout: 'wideTop' })
    expect(d.layout).toBe('wideTop')
    expect(d.slots).toEqual(['k1', 'k2', 'k3'])
    expect(d.offer).toBe(false)
  })

  it('choose stack from quad with four kids leaves k3 and k4 waiting', () => {
    const base = dockWith('quad', ['k1', 'k2', 'k3', 'k4'], 4)
    const d = reduceDock(base, { type: 'choose', layout: 'stack' })
    expect(d.slots).toEqual(['k1', 'k2'])
    expect(waitingIds(d)).toEqual(['k3', 'k4'])
  })

  it('place into a full quad replaces the last-clicked pane and k3 waits', () => {
    const base = dockWith('quad', ['k1', 'k2', 'k3', 'k4'], 5, { lastSlot: 2 })
    const d = reduceDock(base, { type: 'place', id: 'k5' })
    expect(d.slots[2]).toBe('k5')
    expect(waitingIds(d)).toEqual(['k3'])
  })

  it('place into an empty slot fills it', () => {
    const base = dockWith('stack', ['k1', null], 3)
    const d = reduceDock(base, { type: 'place', id: 'k3', slot: 1 })
    expect(d.slots).toEqual(['k1', 'k3'])
  })

  it('a slotted kid that drops out of sync is held as finished; a waiting one is gone', () => {
    const base = dockWith('single', ['k1'], 2)
    const d = reduceDock(base, { type: 'sync', kids: [], now: 500 })
    expect(d.held.k1).toMatchObject({ id: 'k1', status: 'finished', endedAt: 500 })
    expect(d.held.k2).toBeUndefined()
    expect(d.slots).toEqual(['k1'])
  })

  it('sync with [] keeps every slotted kid as finished', () => {
    const base = dockWith('stack', ['k1', 'k2'], 2)
    const d = reduceDock(base, { type: 'sync', kids: [], now: 500 })
    expect(Object.keys(d.held).sort()).toEqual(['k1', 'k2'])
    expect(d.held.k2.status).toBe('finished')
  })

  it('a held kid listed again as working leaves held and keeps its slot', () => {
    const base = dockWith('single', ['k1'], 1)
    const gone = reduceDock(base, { type: 'sync', kids: [], now: 500 })
    const back = reduceDock(gone, { type: 'sync', kids: [kid('k1', 1)], now: 600 })
    expect(back.held).toEqual({})
    expect(back.slots).toEqual(['k1'])
    expect(back.arrivals).toEqual([])
  })

  it('holds a slotted child that is listed as finished', () => {
    const base = dockWith('stack', ['k1', 'k2'], 2)
    const k1 = { ...kid('k1', 1, 'finished'), endedAt: 300 }
    const d = reduceDock(base, { type: 'sync', kids: [k1, kid('k2', 2)], now: 500 })
    expect(d.kids.map((k) => k.id)).toEqual(['k2'])
    expect(d.held.k1).toMatchObject({ id: 'k1', status: 'finished', endedAt: 300 })
    expect(d.slots).toEqual(['k1', 'k2'])
    const noEnd = reduceDock(base, {
      type: 'sync',
      kids: [kid('k1', 1, 'finished'), kid('k2', 2)],
      now: 500
    })
    expect(noEnd.held.k1).toMatchObject({ status: 'finished', endedAt: 500 })
  })

  it('drops a waiting child that is listed as finished', () => {
    const base = dockWith('single', ['k1'], 3, { arrivals: ['k3'] })
    const d = reduceDock(base, {
      type: 'sync',
      kids: [kid('k1', 1), kid('k2', 2, 'finished'), kid('k3', 3, 'finished')],
      now: 500
    })
    expect(d.kids.map((k) => k.id)).toEqual(['k1'])
    expect(d.held).toEqual({})
    expect(d.arrivals).toEqual([])
    expect(waitingIds(d)).toEqual([])
    expect(shownKids(d).map((k) => k.id)).toEqual(['k1'])
  })

  it('a finished child closed with x does not come back as waiting', () => {
    const base = dockWith('stack', ['k1', 'k2'], 2)
    const listed = [kid('k1', 1, 'finished'), kid('k2', 2)]
    const held = reduceDock(base, { type: 'sync', kids: listed, now: 500 })
    const closed = reduceDock(held, { type: 'close', id: 'k1' })
    const again = reduceDock(closed, { type: 'sync', kids: [...listed], now: 600 })
    expect(shownKids(again).map((k) => k.id)).toEqual(['k2'])
    expect(waitingIds(again)).toEqual([])
    expect(again.slots).toEqual([null, 'k2'])
    expect(again.arrivals).toEqual([])
  })

  it('close empties the slot; closing the last one with no kids left resets the dock', () => {
    const base = dockWith('stack', ['k1', 'k2'], 2)
    const gone = reduceDock(base, { type: 'sync', kids: [], now: 500 })
    const one = reduceDock(gone, { type: 'close', id: 'k1' })
    expect(one.slots).toEqual([null, 'k2'])
    expect(one.held.k1).toBeUndefined()
    const none = reduceDock(one, { type: 'close', id: 'k2' })
    expect(none.layout).toBeNull()
    expect(none.slots).toEqual([])
  })

  it('fitsLayout and offerChoices', () => {
    expect(fitsLayout(1, 'quad')).toBe('single')
    expect(fitsLayout(2, 'quad')).toBe('stack')
    expect(fitsLayout(3, 'wideTop')).toBe('wideTop')
    expect(fitsLayout(5, 'wideTop')).toBe('quad')
    expect(offerChoices(synced(3), 'quad')).toEqual(['quad', 'wideTop'])
    expect(offerChoices(synced(5), 'quad')).toEqual(['quad'])
  })

  it('drops a finished child that choose pushes out of the panes', () => {
    const k4 = { ...kid('k4', 4, 'finished'), endedAt: 50 }
    const base = dockWith('quad', ['k1', 'k2', 'k3', 'k4'], 3, { held: { k4 } })
    const d = reduceDock(base, { type: 'choose', layout: 'wideTop' })
    expect(shownKids(d).map((k) => k.id)).not.toContain('k4')
    expect(d.held.k4).toBeUndefined()
    expect(waitingIds(d)).not.toContain('k4')
  })

  it('drops a finished child that place replaces', () => {
    const k1 = { ...kid('k1', 1, 'finished'), endedAt: 50 }
    const base = dockWith('quad', ['k1', 'k2', 'k3', 'k4'], 5, { held: { k1 } })
    base.kids = base.kids.filter((k) => k.id !== 'k1')
    const d = reduceDock(base, { type: 'place', id: 'k5', slot: 0 })
    expect(d.slots[0]).toBe('k5')
    expect(d.held.k1).toBeUndefined()
    expect(shownKids(d).map((k) => k.id)).not.toContain('k1')
  })

  it('returns the same object when nothing changes', () => {
    const d = reduceDock(synced(1), { type: 'settle' })
    expect(reduceDock(d, { type: 'sync', kids: ids(1), now: 999 })).toBe(d)
    expect(reduceDock(d, { type: 'settle' })).toBe(d)
    expect(reduceDock(d, { type: 'touch', slot: 0 })).toBe(d)
  })
})

describe('newArrivals', () => {
  it('is true only when a sync added an arrival id', () => {
    const one = synced(1)
    expect(newArrivals(emptyDock, one)).toBe(true)
    const two = reduceDock(one, { type: 'sync', kids: ids(2), now: 100 })
    expect(newArrivals(one, two)).toBe(true)
    // a status-only change: same arrivals, nothing new
    const desc = reduceDock(two, {
      type: 'sync',
      kids: ids(2).map((k) => ({ ...k, description: 'busy' })),
      now: 100
    })
    expect(desc.arrivals).toEqual(two.arrivals)
    expect(newArrivals(two, desc)).toBe(false)
    // one left: fewer arrivals, nothing new
    const less = reduceDock(two, { type: 'sync', kids: ids(1), now: 100 })
    expect(newArrivals(two, less)).toBe(false)
  })
})
