import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import type { SessionInfo, Status } from '@shared/types'
import { NOTIFY_COOLDOWN_MS, NOTIFY_SETTLE_MS, Notifier, type Notice } from './notifier'

function setup(): {
  n: Notifier
  shown: Notice[]
  set(patch: Partial<Settings>): void
  focus(v: boolean): void
  session(status: Status, extra?: Partial<SessionInfo>): SessionInfo
} {
  const shown: Notice[] = []
  let settings = { ...DEFAULT_SETTINGS }
  let focused = false
  const n = new Notifier({
    now: () => Date.now(),
    settings: () => settings,
    windowFocused: () => focused,
    show: (notice) => shown.push(notice)
  })
  return {
    n,
    shown,
    set: (patch) => {
      settings = { ...settings, ...patch }
    },
    focus: (v) => {
      focused = v
    },
    session: (status, extra = {}) => ({
      id: 's1',
      dirName: 'checkout-api',
      dirPath: 'C:\\projects\\checkout-api',
      agentId: 'claude',
      agentLabel: 'Claude Code',
      status,
      statusSince: 0,
      ended: false,
      ...extra
    })
  }
}

describe('Notifier', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('announces Needs input and Finished once the status has settled', () => {
    const x = setup()
    x.n.update(x.session('working'))
    x.n.update(x.session('waiting'))
    expect(x.shown).toEqual([])
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    expect(x.shown).toEqual([
      {
        sessionId: 's1',
        title: 'checkout-api needs input',
        body: 'The agent is waiting for you.',
        silent: false
      }
    ])
    x.n.update(x.session('working'))
    x.n.update(x.session('finished'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    expect(x.shown[1]).toMatchObject({ title: 'checkout-api finished' })
  })

  it('says nothing for a status that does not last, or for Working and Idle', () => {
    const x = setup()
    x.n.update(x.session('waiting'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS - 1)
    x.n.update(x.session('working'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS * 2)
    x.n.update(x.session('idle'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS * 2)
    expect(x.shown).toEqual([])
  })

  it('says nothing while the app window is focused', () => {
    const x = setup()
    x.focus(true)
    x.n.update(x.session('waiting'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    expect(x.shown).toEqual([])
  })

  it('follows the settings, read at the time of the notification', () => {
    const x = setup()
    x.set({ notifyNeedsInput: false, notifySound: false })
    x.n.update(x.session('waiting'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    expect(x.shown).toEqual([])
    x.n.update(x.session('finished'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    expect(x.shown).toHaveLength(1)
    expect(x.shown[0].silent).toBe(true)
    x.set({ notifyFinished: false })
    x.n.update(x.session('working'))
    x.n.update(x.session('finished'))
    vi.advanceTimersByTime(NOTIFY_COOLDOWN_MS)
    expect(x.shown).toHaveLength(1)
  })

  it('does not repeat the same announcement for a session within the cooldown', () => {
    const x = setup()
    for (let i = 0; i < 3; i++) {
      x.n.update(x.session('working'))
      x.n.update(x.session('waiting'))
      vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    }
    expect(x.shown).toHaveLength(1)
    vi.advanceTimersByTime(NOTIFY_COOLDOWN_MS)
    x.n.update(x.session('working'))
    x.n.update(x.session('waiting'))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    expect(x.shown).toHaveLength(2)
  })

  it('says nothing for a session that ended or was removed', () => {
    const x = setup()
    x.n.update(x.session('waiting'))
    x.n.update(x.session('waiting', { ended: true }))
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    x.n.update(x.session('finished', { id: 's2' }))
    x.n.remove('s2')
    vi.advanceTimersByTime(NOTIFY_SETTLE_MS)
    expect(x.shown).toEqual([])
  })

  it('a settings read that fails means no notification, not a crash', () => {
    const shown: Notice[] = []
    const n = new Notifier({
      now: () => Date.now(),
      settings: () => {
        throw new Error('locked')
      },
      windowFocused: () => false,
      show: (notice) => shown.push(notice)
    })
    n.update(setup().session('waiting'))
    expect(() => vi.advanceTimersByTime(NOTIFY_SETTLE_MS)).not.toThrow()
    expect(shown).toEqual([])
  })
})
