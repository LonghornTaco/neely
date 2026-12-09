import { describe, expect, it, vi } from 'vitest'
import {
  CHECK_EVERY_MS,
  FIRST_CHECK_MS,
  isDeveloperIdSigned,
  startUpdater,
  updateMenuLabel,
  type UpdaterLike
} from './updater'
import type { UpdateState } from '@shared/types'

function setup(enabled = true): {
  updater: UpdaterLike & { checkForUpdates: ReturnType<typeof vi.fn> }
  emit(event: string, arg?: unknown): void
  timers: { ms: number; cb: () => void; repeat: boolean }[]
  ready: string[]
  logs: string[]
  states: UpdateState[]
  on: { value: boolean }
  check(): Promise<void>
  checkNow(): Promise<void>
  state(): UpdateState
  result(): ReturnType<ReturnType<typeof startUpdater>['result']>
} {
  const listeners = new Map<string, (arg: never) => void>()
  const updater = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    checkForUpdates: vi.fn(async () => null),
    on: (event: string, cb: (arg: never) => void) => listeners.set(event, cb)
  }
  const timers: { ms: number; cb: () => void; repeat: boolean }[] = []
  const ready: string[] = []
  const logs: string[] = []
  const states: UpdateState[] = []
  const on = { value: enabled }
  const { check, checkNow, state, result } = startUpdater({
    updater,
    enabled: () => on.value,
    onReady: (v) => ready.push(v),
    // the states as they are told, repeats left out
    onChange: () => {
      const now = state()
      if (JSON.stringify(states.at(-1)) !== JSON.stringify(now)) states.push(now)
    },
    log: (m) => logs.push(m),
    setTimeout: (cb, ms) => timers.push({ ms, cb, repeat: false }),
    setInterval: (cb, ms) => timers.push({ ms, cb, repeat: true })
  })
  const emit = (event: string, arg?: unknown): void => listeners.get(event)?.(arg as never)
  return { updater, emit, timers, ready, logs, states, on, check, checkNow, state, result }
}

describe('isDeveloperIdSigned', () => {
  it('is true for an app signed with a Developer ID certificate', () => {
    const out = [
      'Executable=/Applications/neely.app/Contents/MacOS/neely',
      'Identifier=com.longhorntaco.neely',
      'Authority=Developer ID Application: Some Name (ABCDE12345)',
      'Authority=Developer ID Certification Authority',
      'Authority=Apple Root CA'
    ].join('\n')
    expect(isDeveloperIdSigned(out)).toBe(true)
  })

  it('is false for a local build: signed for development, ad hoc, or not at all', () => {
    expect(isDeveloperIdSigned('Authority=Apple Development: someone (ABCDE12345)')).toBe(false)
    expect(isDeveloperIdSigned('Signature=adhoc')).toBe(false)
    expect(isDeveloperIdSigned('code object is not signed at all')).toBe(false)
    expect(isDeveloperIdSigned('')).toBe(false)
  })
})

describe('startUpdater', () => {
  it('downloads in the background and installs on quit, never by itself', () => {
    const x = setup()
    expect(x.updater.autoDownload).toBe(true)
    expect(x.updater.autoInstallOnAppQuit).toBe(true)
    expect(x.updater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('looks a moment after the start, and again every few hours', async () => {
    const x = setup()
    expect(x.timers).toEqual([
      { ms: FIRST_CHECK_MS, cb: expect.any(Function), repeat: false },
      { ms: CHECK_EVERY_MS, cb: expect.any(Function), repeat: true }
    ])
    x.timers[0].cb()
    x.timers[1].cb()
    await Promise.resolve()
    expect(x.updater.checkForUpdates).toHaveBeenCalledTimes(2)
  })

  it('says once that a version is ready', () => {
    const x = setup()
    x.emit('update-downloaded', { version: '1.1.0' })
    x.emit('update-downloaded', { version: '1.1.0' })
    expect(x.ready).toEqual(['1.1.0'])
  })

  it('a failed check, or an error from the updater, is only logged', async () => {
    const x = setup()
    x.updater.checkForUpdates.mockRejectedValueOnce(new Error('404'))
    await expect(x.check()).resolves.toBeUndefined()
    x.emit('error', new Error('no network'))
    expect(x.logs).toEqual(['update check failed: 404', 'update: no network'])
  })

  it('with the setting off it does not look, install or announce; turning it on takes effect', async () => {
    const x = setup(false)
    expect(x.updater.autoInstallOnAppQuit).toBe(false)
    await x.check()
    x.emit('update-downloaded', { version: '1.1.0' })
    expect(x.updater.checkForUpdates).not.toHaveBeenCalled()
    expect(x.ready).toEqual([])
    x.on.value = true
    await x.check()
    expect(x.updater.checkForUpdates).toHaveBeenCalledTimes(1)
    expect(x.updater.autoInstallOnAppQuit).toBe(true)
    x.on.value = false
    await x.check()
    expect(x.updater.autoInstallOnAppQuit).toBe(false)
  })

  it('follows the updater: checking, downloading with progress, ready', () => {
    const x = setup()
    expect(x.state()).toEqual({ kind: 'idle' })
    x.emit('checking-for-update')
    x.emit('update-available', { version: '1.1.0' })
    x.emit('download-progress', { percent: 41.7 })
    x.emit('download-progress', { percent: 41.9 })
    x.emit('update-downloaded', { version: '1.1.0' })
    expect(x.states).toEqual([
      { kind: 'checking' },
      { kind: 'downloading', version: '1.1.0', percent: 0 },
      { kind: 'downloading', version: '1.1.0', percent: 41 },
      { kind: 'ready', version: '1.1.0' }
    ])
  })

  it('goes back to idle when there is nothing new or the check fails', () => {
    const x = setup()
    x.emit('checking-for-update')
    x.emit('update-not-available')
    expect(x.state()).toEqual({ kind: 'idle' })
    x.emit('checking-for-update')
    x.emit('error', new Error('offline'))
    expect(x.state()).toEqual({ kind: 'idle' })
  })

  it('stays ready through later checks, until a newer version starts downloading', () => {
    const x = setup()
    x.emit('update-downloaded', { version: '1.1.0' })
    x.emit('checking-for-update')
    x.emit('update-not-available')
    x.emit('error', new Error('offline'))
    x.emit('update-available', { version: '1.1.0' })
    expect(x.state()).toEqual({ kind: 'ready', version: '1.1.0' })
    x.emit('update-available', { version: '1.2.0' })
    expect(x.state()).toEqual({ kind: 'downloading', version: '1.2.0', percent: 0 })
  })

  it('checks now when asked, even with the setting off, and keeps "up to date" as the result', async () => {
    const x = setup(false)
    const done = x.checkNow()
    expect(x.state()).toEqual({ kind: 'checking' })
    x.emit('checking-for-update')
    x.emit('update-not-available')
    await done
    expect(x.updater.checkForUpdates).toHaveBeenCalledTimes(1)
    expect(x.result()).toEqual({ kind: 'up-to-date' })
    // the next check asked for starts without one
    const again = x.checkNow()
    expect(x.result()).toBeNull()
    await again
  })

  it('a check on its own does not set the result', async () => {
    const x = setup()
    await x.check()
    x.emit('update-not-available')
    expect(x.result()).toBeNull()
  })

  it('announces a version found by a check that was asked for, even with the setting off', async () => {
    const x = setup(false)
    await x.checkNow()
    x.emit('update-available', { version: '1.1.0' })
    x.emit('update-downloaded', { version: '1.1.0' })
    expect(x.ready).toEqual(['1.1.0'])
    expect(x.result()).toBeNull()
  })

  it('keeps the failure of a check that was asked for, and goes back to idle', async () => {
    const x = setup()
    x.updater.checkForUpdates.mockRejectedValueOnce(new Error('404'))
    await x.checkNow()
    x.emit('error', new Error('404 again'))
    expect(x.result()).toEqual({ kind: 'failed', message: '404' })
    expect(x.state()).toEqual({ kind: 'idle' })
  })

  it('does not start a second check while one is under way or a version is ready', async () => {
    const x = setup()
    x.emit('checking-for-update')
    await x.checkNow()
    x.emit('update-available', { version: '1.1.0' })
    await x.checkNow()
    x.emit('update-downloaded', { version: '1.1.0' })
    await x.checkNow()
    expect(x.updater.checkForUpdates).not.toHaveBeenCalled()
  })
})

describe('updateMenuLabel', () => {
  it('names the step under way, and the restart once a version is ready', () => {
    expect(updateMenuLabel({ kind: 'idle' })).toBe('Check for Updates...')
    expect(updateMenuLabel({ kind: 'checking' })).toBe('Checking for Updates...')
    expect(updateMenuLabel({ kind: 'downloading', version: '1.1.0', percent: 5 })).toBe(
      'Downloading 1.1.0...'
    )
    expect(updateMenuLabel({ kind: 'ready', version: '1.1.0' })).toBe('Restart to Update to 1.1.0')
  })
})
