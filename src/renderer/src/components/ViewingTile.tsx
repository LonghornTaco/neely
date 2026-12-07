import type { SessionInfo, Side } from '@shared/types'
import type { Placement } from '../geometry'
import { flatRing, statusLook } from '../theme'
import { useStore } from '../store'
import { TileFooter } from './Tile'

/**
 * The strip slot of a session that is shown as a pane. The session's terminal is in the pane, so
 * the slot holds no preview: it says the session is being viewed, under a bar that no status
 * uses. Every session thus keeps its place in the strip, whichever one is viewed. It has no
 * close button: the viewed session is closed from the header.
 */
export function ViewingTile({
  info,
  placement,
  side,
  active,
  offsetY
}: {
  info: SessionInfo
  placement: Placement
  /** Split view: the pane it is shown in; null in full view. */
  side: Side | null
  /** The pane that header controls and strip picks apply to (always, in full view). */
  active: boolean
  offsetY: number
}): React.JSX.Element {
  const activatePane = useStore((s) => s.activatePane)
  const { rect, footer } = placement
  const look = statusLook(info)
  const where = side === null ? 'Viewing' : side === 'left' ? 'Left pane' : 'Right pane'
  return (
    <div
      className={active ? 'viewing-tile active' : 'viewing-tile'}
      data-viewing={info.id}
      role="group"
      aria-label={`${info.dirName}, ${side === null ? 'currently viewed' : `shown in the ${side} pane`}, ${look.label}`}
      style={{
        left: rect.x,
        top: rect.y + offsetY,
        width: rect.w,
        height: rect.h,
        boxShadow: flatRing(look)
      }}
    >
      <div className="tile-clip">
        <div className="viewing-screen">
          <span className="viewing-label">{where}</span>
        </div>
        <TileFooter info={info} look={look} role="strip" height={footer} width={rect.w} />
      </div>
      {side !== null && !active && (
        <button
          type="button"
          className="tile-hit"
          aria-label={`Make ${info.dirName} the active pane`}
          title={`Make ${info.dirName} the active pane`}
          onClick={() => activatePane(side)}
        />
      )}
    </div>
  )
}
