import { describe, expect, it } from 'vitest'
import { DataRouter } from './dataRouter'

describe('DataRouter', () => {
  it('routes by id once registered', () => {
    const r = new DataRouter()
    const a: string[] = []
    const b: string[] = []
    r.register('a', (d) => a.push(d))
    r.register('b', (d) => b.push(d))
    r.push('a', '1')
    r.push('b', '2')
    expect(a).toEqual(['1'])
    expect(b).toEqual(['2'])
  })
  it('buffers data for unknown ids and flushes in order on register', () => {
    const r = new DataRouter()
    r.push('a', '1')
    r.push('a', '2')
    const got: string[] = []
    r.register('a', (d) => got.push(d))
    expect(got).toEqual(['1', '2'])
    r.push('a', '3')
    expect(got).toEqual(['1', '2', '3'])
  })
  it('drop discards the buffer and the sink', () => {
    const r = new DataRouter()
    r.push('a', '1')
    r.drop('a')
    const got: string[] = []
    r.register('a', (d) => got.push(d))
    expect(got).toEqual([])
    r.drop('a')
    r.push('a', 'x')
    expect(got).toEqual([])
  })
  it('dispose drops late data until register or drop', () => {
    const r = new DataRouter()
    r.register('a', () => {})
    r.dispose('a')
    r.push('a', 'late')
    const got: string[] = []
    r.register('a', (d) => got.push(d))
    expect(got).toEqual([])
    r.dispose('a')
    r.drop('a')
    r.push('a', 'x')
    r.register('a', (d) => got.push(d))
    expect(got).toEqual(['x'])
  })
  it('does not leak buffered data across ids', () => {
    const r = new DataRouter()
    r.push('a', '1')
    const got: string[] = []
    r.register('b', (d) => got.push(d))
    expect(got).toEqual([])
  })
})
