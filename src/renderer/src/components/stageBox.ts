import type { Rect } from '../geometry'

/** The data type a dragged waiting child tile carries; its value is the child id. */
export const KID_DRAG_TYPE = 'application/x-neely-kid'

/** Absolute position of a stage rect, moved down by the grid's kept scroll offset. */
export function boxStyle(rect: Rect, offsetY: number): React.CSSProperties {
  return { left: rect.x, top: rect.y + offsetY, width: rect.w, height: rect.h }
}

/**
 * Mouse-down handler for the docked panes' buttons: a click acts without taking the keyboard
 * from the parent's terminal. Keyboard users still reach the buttons with Tab.
 */
export function keepFocus(e: React.MouseEvent): void {
  e.preventDefault()
}
