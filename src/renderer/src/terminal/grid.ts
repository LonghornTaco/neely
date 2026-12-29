import { MAX_TERMINAL_DIM } from '@shared/validate'

type Grid = { cols: number; rows: number }

/**
 * A grid within what a terminal may have: never below 2x1, never past the size main accepts
 * (a grid main refused would leave the terminal and its pty at different sizes).
 */
export function clampGrid(grid: Grid): Grid {
  return {
    cols: Math.min(MAX_TERMINAL_DIM, Math.max(2, grid.cols)),
    rows: Math.min(MAX_TERMINAL_DIM, Math.max(1, grid.rows))
  }
}

/** Columns and rows that fit a pixel area for a given cell size, within clampGrid's limits. */
export function gridFor(
  widthPx: number,
  heightPx: number,
  cell: { width: number; height: number },
  scrollbarPx = 0
): Grid {
  return clampGrid({
    cols: Math.floor((widthPx - scrollbarPx) / cell.width),
    rows: Math.floor(heightPx / cell.height)
  })
}
