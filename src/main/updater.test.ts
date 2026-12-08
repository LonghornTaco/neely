import { describe, expect, it, vi } from 'vitest'
import {
  CHECK_EVERY_MS,
  FIRST_CHECK_MS,
  isDeveloperIdSigned,
  startUpdater,
  type UpdaterLike
} from './updater'

function setup(enabled = true): {
  updater: UpdaterLike & { checkForUpdates: ReturnType<typeof vi.fn> }
  emit(event: string, arg: unknown): void
  timers: { ms: number; cb: () => void; repeat: boolean }[]
  ready: string[]
  logs: string[]
  on: { value: boolean }
  check(): Promise<void>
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
  const on = { value: enabled }
  const { check } = startUpdater({
    updater,
    enabled: () => on.value,
    onReady: (v) => ready.push(v),
    log: (m) => logs.push(m),
    setTimeout: (cb, ms) => timers.push({ ms, cb, repeat: false }),
    setInterval: (cb, ms) => timers.push({ ms, cb, repeat: true })
  })
  const emit = (event: string, arg: unknown): void => listeners.get(event)?.(arg as never)
  return { updater, emit, timers, ready, logs, on, check }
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
})
