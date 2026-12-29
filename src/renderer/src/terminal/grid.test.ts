import { describe, expect, it } from 'vitest'
import { MAX_TERMINAL_DIM } from '@shared/validate'
import { clampGrid, gridFor } from './grid'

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

describe('the largest grid', () => {
  it('is not passed by a pane wide and tall enough for more cells', () => {
    expect(gridFor(70000, 40000, { width: 6, height: 12 })).toEqual({
      cols: MAX_TERMINAL_DIM,
      rows: MAX_TERMINAL_DIM
    })
  })
  it('holds for a grid the terminal proposes too', () => {
    expect(clampGrid({ cols: 1200, rows: 30 })).toEqual({ cols: MAX_TERMINAL_DIM, rows: 30 })
    expect(clampGrid({ cols: 0, rows: 0 })).toEqual({ cols: 2, rows: 1 })
  })
})
