import { describe, expect, it, vi } from 'vitest'
import { singleFlight } from './singleFlight'

function deferred(): { promise: Promise<void>; resolve(): void; reject(e: Error): void } {
  let resolve!: () => void
  let reject!: (e: Error) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('singleFlight', () => {
  it('ignores calls while one is pending', async () => {
    const d = deferred()
    const fn = vi.fn((id: string) => d.promise.then(() => void id))
    const once = singleFlight(fn)
    const first = once('a')
    await once('b')
    await once('c')
    expect(fn).toHaveBeenCalledTimes(1)
    expect(fn).toHaveBeenCalledWith('a')
    d.resolve()
    await first
  })

  it('accepts a new call once the pending one has finished', async () => {
    const fn = vi.fn(async (id: string) => void id)
    const once = singleFlight(fn)
    await once('a')
    await once('b')
    expect(fn.mock.calls).toEqual([['a'], ['b']])
  })

  it('accepts a new call after the pending one rejected, and passes the rejection on', async () => {
    const d = deferred()
    const fn = vi.fn((id: string) => d.promise.then(() => void id))
    const once = singleFlight(fn)
    const first = once('a')
    d.reject(new Error('boom'))
    await expect(first).rejects.toThrow('boom')
    fn.mockResolvedValueOnce(undefined)
    await once('b')
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
