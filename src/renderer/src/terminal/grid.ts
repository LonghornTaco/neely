/** Columns and rows that fit a pixel area for a given cell size. Never below 2x1. */
export function gridFor(
  widthPx: number,
  heightPx: number,
  cell: { width: number; height: number },
  scrollbarPx = 0
): { cols: number; rows: number } {
  return {
    cols: Math.max(2, Math.floor((widthPx - scrollbarPx) / cell.width)),
    rows: Math.max(1, Math.floor(heightPx / cell.height))
  }
}
