import { describe, expect, it } from 'vitest'
import {
  currentUsage,
  MAX_MODEL_LIMITS,
  mergeUsage,
  parseModelLimits,
  parseRateLimits,
  sameUsage,
  untilReset
} from './usage'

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

describe('parseModelLimits', () => {
  const resetsAt = Date.parse('2026-12-17T14:59:59.541Z')
  const scoped = {
    kind: 'weekly_scoped',
    percent: 78,
    percent_precise: 77.2,
    resets_at: '2026-12-17T14:59:59.541041+00:00',
    scope: { model: { id: null, display_name: 'Fable' }, surface: null }
  }
  const named = (name: unknown): unknown => ({
    ...scoped,
    scope: { model: { display_name: name } }
  })

  it('reads the weekly limits that count one model, and skips the others', () => {
    expect(
      parseModelLimits(
        {
          limits: [
            { kind: 'weekly_all', percent: 44, resets_at: scoped.resets_at, scope: null },
            scoped,
            { ...scoped, percent_precise: undefined, scope: { model: { display_name: 'Opus' } } }
          ]
        },
        0
      )
    ).toEqual([
      { model: 'Fable', percent: 77.2, resetsAt },
      { model: 'Opus', percent: 78, resetsAt }
    ])
  })

  it('skips an entry without a model name, a figure or a reset time', () => {
    expect(
      parseModelLimits(
        {
          limits: [
            null,
            { ...scoped, scope: null },
            named(''),
            named(5),
            { ...scoped, percent: 'x', percent_precise: null },
            { ...scoped, resets_at: 'soon' },
            { ...scoped, resets_at: null }
          ]
        },
        0
      )
    ).toEqual([])
  })

  it('skips a name that is long or carries characters a model name has no use for', () => {
    const odd = ['x'.repeat(25), 'Fa\u202eble', 'Fable\n', ' Fable', '<b>', 'Fable\u0007']
    expect(parseModelLimits({ limits: odd.map(named) }, 0)).toEqual([])
    expect(
      parseModelLimits({ limits: ['Fable 5.2', 'Opus (1M)'].map(named) }, 0)?.map((m) => m.model)
    ).toEqual(['Fable 5.2', 'Opus (1M)'])
  })

  it('limits the figure to 0-100', () => {
    const over = parseModelLimits({ limits: [{ ...scoped, percent_precise: 120 }] }, 0)
    expect(over?.[0].percent).toBe(100)
  })

  it('keeps the first of two limits with the same model name', () => {
    expect(parseModelLimits({ limits: [scoped, { ...scoped, percent_precise: 5 }] }, 0)).toEqual([
      { model: 'Fable', percent: 77.2, resetsAt }
    ])
  })

  it('skips a limit that has already reset, before counting or comparing names', () => {
    const past = { ...scoped, resets_at: '2026-12-10T15:00:00Z', percent_precise: 99 }
    const others = Array.from({ length: MAX_MODEL_LIMITS }, (_, i) => ({
      ...past,
      scope: { model: { display_name: `M${i}` } }
    }))
    expect(parseModelLimits({ limits: [...others, past, scoped] }, resetsAt - 1)).toEqual([
      { model: 'Fable', percent: 77.2, resetsAt }
    ])
    expect(parseModelLimits({ limits: [scoped] }, resetsAt)).toEqual([])
  })

  it('reads no more than the toolbar has room for', () => {
    const many = Array.from({ length: MAX_MODEL_LIMITS + 2 }, (_, i) => named(`M${i}`))
    expect(parseModelLimits({ limits: many }, 0)?.map((m) => m.model)).toEqual(
      Array.from({ length: MAX_MODEL_LIMITS }, (_, i) => `M${i}`)
    )
  })

  it('is null when the reply has no list of limits', () => {
    for (const v of [null, 'x', {}, { limits: null }, { limits: {} }])
      expect(parseModelLimits(v, 0)).toBeNull()
  })
})

describe('mergeUsage', () => {
  it('lays the model limits over a report from a status line, and keeps them under the next', () => {
    const week = { percent: 5, resetsAt: 9000 }
    const models = [{ model: 'Fable', percent: 78, resetsAt: 9000 }]
    const both = mergeUsage({ sevenDay: week }, { models })
    expect(both).toEqual({ sevenDay: week, models })
    expect(mergeUsage(both, { sevenDay: { percent: 6, resetsAt: 9000 } })).toEqual({
      sevenDay: { percent: 6, resetsAt: 9000 },
      models
    })
  })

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

  it('drops the model limits that have reset', () => {
    const fable = { model: 'Fable', percent: 78, resetsAt: 9000 }
    const u = { models: [{ model: 'Opus', percent: 10, resetsAt: 1000 }, fable] }
    expect(currentUsage(u, 500)).toEqual(u)
    expect(currentUsage(u, 1000)).toEqual({ models: [fable] })
    expect(currentUsage(u, 9000)).toBeNull()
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

  it('compares the model limits', () => {
    const fable = { model: 'Fable', percent: 78, resetsAt: 9000 }
    expect(sameUsage({ models: [fable] }, { models: [{ ...fable }] })).toBe(true)
    expect(sameUsage({ models: [fable] }, { models: [{ ...fable, percent: 79 }] })).toBe(false)
    expect(sameUsage({ models: [fable] }, { models: [{ ...fable, model: 'Opus' }] })).toBe(false)
    expect(sameUsage({ models: [fable] }, {})).toBe(false)
    expect(sameUsage({ models: [] }, {})).toBe(true)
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
