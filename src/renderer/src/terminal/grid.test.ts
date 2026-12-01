import { describe, expect, it } from 'vitest'
import { gridFor } from './grid'

describe('gridFor', () => {
  it('floors to whole cells', () => {
    expect(gridFor(805, 410, { width: 8, height: 17 })).toEqual({ cols: 100, rows: 24 })
  })
  it('subtracts the scrollbar', () => {
    expect(gridFor(814, 170, { width: 8, height: 17 }, 14)).toEqual({ cols: 100, rows: 10 })
  })
  it('has a minimum size', () => {
    expect(gridFor(0, 0, { width: 8, height: 17 })).toEqual({ cols: 2, rows: 1 })
  })
})
