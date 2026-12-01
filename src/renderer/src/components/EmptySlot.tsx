import type { Side } from '@shared/types'
import type { Rect } from '../geometry'
import { useStore } from '../store'

export function EmptySlot({
  side,
  rect,
  active
}: {
  side: Side
  rect: Rect
  active: boolean
}): React.JSX.Element {
  const dispatchLayout = useStore((s) => s.dispatchLayout)
  return (
    <button
      type="button"
      className={active ? 'empty-slot active' : 'empty-slot'}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      onClick={() => dispatchLayout({ type: 'activate', side })}
    >
      <span className="empty-slot-title">Dock an agent on the {side}</span>
      <span className="empty-slot-hint">Pick one from the strip below</span>
    </button>
  )
}
