import { describe, expect, it } from 'vitest'
import { ICON_STROKES, rasterizeIcon, strokePath } from './appIcon'
import { overallStatus } from './statusColors'

describe('rasterizeIcon', () => {
  const size = 32
  const px = rasterizeIcon(size, '#F5A524')
  const at = (x: number, y: number): number[] => [
    ...px.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)
  ]

  it('is transparent outside the rounded tile', () => {
    expect(px).toHaveLength(size * size * 4)
    expect(at(0, 0)[3]).toBe(0)
    expect(at(31, 31)[3]).toBe(0)
  })

  it('fills the tile with the given color', () => {
    // just inside the top edge, between the uprights of the mark
    expect(at(16, 4)).toEqual([0xf5, 0xa5, 0x24, 255])
  })

  it('draws the mark in ink', () => {
    // the left upright of the N
    expect(at(8, 16)).toEqual([0x11, 0x13, 0x18, 255])
  })

  it('smooths the edge of the tile', () => {
    const alphas = new Set<number>()
    for (let i = 3; i < px.length; i += 4) alphas.add(px[i])
    expect(alphas.size).toBeGreaterThan(2)
  })
})

describe('strokePath', () => {
  it('writes each polyline as its own subpath', () => {
    expect(strokePath(ICON_STROKES[1])).toBe('M43 57 L57 69 L43 81 M65 86 L82 86')
  })
})

describe('overallStatus', () => {
  const s = (status: 'idle' | 'working' | 'waiting' | 'finished', ended = false) => ({
    status,
    ended
  })
  it('is idle with no session, or when every session is idle or ended', () => {
    expect(overallStatus([])).toBe('idle')
    expect(overallStatus([s('idle'), s('working', true), s('waiting', true)])).toBe('idle')
  })
  it('is working when at least one session is working and none needs input', () => {
    expect(overallStatus([s('idle'), s('finished'), s('working')])).toBe('working')
  })
  it('is needs input as soon as one session needs input', () => {
    expect(overallStatus([s('working'), s('working'), s('waiting')])).toBe('waiting')
  })
  it('is finished when nothing is running and a session has finished', () => {
    expect(overallStatus([s('idle'), s('finished')])).toBe('finished')
  })
})
