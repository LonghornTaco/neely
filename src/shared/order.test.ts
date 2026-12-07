import { describe, expect, it } from 'vitest'
import { arrange, moveTo, placeAt } from './order'

describe('placeAt', () => {
  it('puts an item at a place, wherever it was before', () => {
    expect(placeAt(['a', 'b', 'c', 'x'], 'x', 1)).toEqual(['a', 'x', 'b', 'c'])
    expect(placeAt(['a', 'b', 'c'], 'x', 0)).toEqual(['x', 'a', 'b', 'c'])
  })
  it('keeps to the ends of the list', () => {
    expect(placeAt(['a', 'b', 'x'], 'x', 9)).toEqual(['a', 'b', 'x'])
    expect(placeAt(['a', 'x', 'b'], 'x', -1)).toEqual(['x', 'a', 'b'])
  })
})

describe('moveTo', () => {
  const order = ['a', 'b', 'c', 'd']
  it('moves an item forward to the place of another', () => {
    expect(moveTo(order, 'a', 'c')).toEqual(['b', 'c', 'a', 'd'])
  })
  it('moves an item back to the place of another', () => {
    expect(moveTo(order, 'd', 'b')).toEqual(['a', 'd', 'b', 'c'])
  })
  it('swaps neighbors either way', () => {
    expect(moveTo(order, 'b', 'c')).toEqual(['a', 'c', 'b', 'd'])
    expect(moveTo(order, 'c', 'b')).toEqual(['a', 'c', 'b', 'd'])
  })
  it('returns the same list when nothing moves', () => {
    expect(moveTo(order, 'b', 'b')).toBe(order)
    expect(moveTo(order, 'x', 'b')).toBe(order)
    expect(moveTo(order, 'b', 'x')).toBe(order)
  })
})

describe('arrange', () => {
  it('orders the items as named', () => {
    expect(arrange(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b'])
  })
  it('ignores unknown and repeated names, and keeps unnamed items last', () => {
    expect(arrange(['a', 'b', 'c', 'd'], ['x', 'c', 'c', 'a'])).toEqual(['c', 'a', 'b', 'd'])
  })
})
