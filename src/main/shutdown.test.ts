import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHUTDOWN_TIMEOUT_MS, settleWithin, shutdownTimeoutMs } from './shutdown'

afterEach(() => {
  vi.useRealTimers()
})

describe('settleWithin', () => {
  it('is 10 s for shutdown', () => {
    expect(SHUTDOWN_TIMEOUT_MS).toBe(10000)
  })
  it('allows more time for each open session, which are ended one after the other', () => {
    expect(shutdownTimeoutMs(0)).toBe(10000)
    expect(shutdownTimeoutMs(20)).toBe(50000)
  })
  it('resolves true when the promise resolves in time', async () => {
    await expect(settleWithin(Promise.resolve(1), 1000)).resolves.toBe(true)
  })
  it('resolves true (never rejects) when the promise rejects in time', async () => {
    await expect(settleWithin(Promise.reject(new Error('x')), 1000)).resolves.toBe(true)
  })
  it('resolves false once the time is up', async () => {
    vi.useFakeTimers()
    const p = settleWithin(new Promise(() => {}), 10000)
    let done: boolean | undefined
    void p.then((v) => (done = v))
    await vi.advanceTimersByTimeAsync(9999)
    expect(done).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(false)
  })
  it('does not keep a timer after the promise settles', async () => {
    vi.useFakeTimers()
    await settleWithin(Promise.resolve(), 10000)
    expect(vi.getTimerCount()).toBe(0)
  })
})
