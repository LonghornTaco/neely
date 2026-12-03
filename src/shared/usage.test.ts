import { describe, expect, it } from 'vitest'
import { currentUsage, mergeUsage, parseRateLimits, sameUsage, untilReset } from './usage'

const MIN = 60_000
const HOUR = 60 * MIN

describe('parseRateLimits', () => {
  it('reads both windows, with the reset time in ms', () => {
    expect(
      parseRateLimits({
        rate_limits: {
          five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
          seven_day: { used_percentage: 41.2, resets_at: 1738857600 },
          spend_limit: { used_percentage: 62.8, resets_at: 1740787200 }
        }
      })
    ).toEqual({
      fiveHour: { percent: 23.5, resetsAt: 1738425600000 },
      sevenDay: { percent: 41.2, resetsAt: 1738857600000 }
    })
  })

  it('keeps the window that is there, and limits the figure to 0-100', () => {
    expect(
      parseRateLimits({ rate_limits: { seven_day: { used_percentage: 140, resets_at: 10 } } })
    ).toEqual({ sevenDay: { percent: 100, resetsAt: 10000 } })
  })

  it('is null without usable figures', () => {
    for (const v of [
      null,
      'x',
      {},
      { rate_limits: null },
      { rate_limits: {} },
      { rate_limits: { five_hour: { used_percentage: '5', resets_at: 10 } } },
      { rate_limits: { five_hour: { used_percentage: 5 } } },
      { rate_limits: { five_hour: { used_percentage: 5, resets_at: 0 } } }
    ])
      expect(parseRateLimits(v)).toBeNull()
  })
})

describe('mergeUsage', () => {
  it('keeps the old figure of a window the new report lacks', () => {
    const week = { percent: 5, resetsAt: 9000 }
    expect(
      mergeUsage(
        { fiveHour: { percent: 1, resetsAt: 100 }, sevenDay: week },
        { fiveHour: { percent: 2, resetsAt: 100 } }
      )
    ).toEqual({ fiveHour: { percent: 2, resetsAt: 100 }, sevenDay: week })
    expect(mergeUsage(null, { sevenDay: week })).toEqual({ sevenDay: week })
  })
})

describe('currentUsage', () => {
  it('drops the windows that have reset', () => {
    const u = {
      fiveHour: { percent: 50, resetsAt: 1000 },
      sevenDay: { percent: 5, resetsAt: 9000 }
    }
    expect(currentUsage(u, 500)).toEqual(u)
    expect(currentUsage(u, 1000)).toEqual({ sevenDay: u.sevenDay })
    expect(currentUsage(u, 9000)).toBeNull()
    expect(currentUsage(null, 0)).toBeNull()
  })
})

describe('sameUsage', () => {
  it('compares figures and reset times', () => {
    const a = { fiveHour: { percent: 1, resetsAt: 100 } }
    expect(sameUsage(a, { fiveHour: { percent: 1, resetsAt: 100 } })).toBe(true)
    expect(sameUsage(a, { fiveHour: { percent: 2, resetsAt: 100 } })).toBe(false)
    expect(sameUsage(a, { ...a, sevenDay: { percent: 1, resetsAt: 100 } })).toBe(false)
    expect(sameUsage(null, null)).toBe(true)
    expect(sameUsage(null, a)).toBe(false)
  })
})

describe('untilReset', () => {
  it('says how long is left, rounded up to the minute', () => {
    expect(untilReset(1, 5000)).toBe('in 1m')
    expect(untilReset(45 * MIN, 0)).toBe('in 45m')
    expect(untilReset(45 * MIN + 1, 0)).toBe('in 46m')
    expect(untilReset(2 * HOUR, 0)).toBe('in 2h')
    expect(untilReset(3 * HOUR + 20 * MIN, 0)).toBe('in 3h 20m')
    expect(untilReset(48 * HOUR, 0)).toBe('in 2d')
    expect(untilReset(52 * HOUR + 10 * MIN, 0)).toBe('in 2d 4h')
  })
})
