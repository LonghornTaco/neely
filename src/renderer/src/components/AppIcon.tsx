import {
  ICON_INK,
  ICON_MARK,
  ICON_STROKES,
  ICON_TILE,
  ICON_VIEW,
  strokePath
} from '@shared/appIcon'
import { overallStatus, STATUS_COLOR } from '@shared/statusColors'
import { useStore } from '../store'
import { STATUS } from '../theme'

/** The app icon, its tile in the color of the sessions' overall status (as the tray icon is). */
export function AppIcon({ size }: { size: number }): React.JSX.Element {
  const status = useStore((s) => overallStatus(Object.values(s.sessions)))
  return (
    <svg
      className="app-icon"
      role="img"
      aria-label={`Overall status: ${STATUS[status].label}`}
      width={size}
      height={size}
      viewBox={`0 0 ${ICON_VIEW} ${ICON_VIEW}`}
    >
      <title>{`Overall status: ${STATUS[status].label}`}</title>
      <rect
        x={ICON_TILE.x}
        y={ICON_TILE.y}
        width={ICON_TILE.size}
        height={ICON_TILE.size}
        rx={ICON_TILE.radius}
        fill={STATUS_COLOR[status]}
      />
      <g
        transform={`translate(${ICON_MARK.offset} ${ICON_MARK.offset}) scale(${ICON_MARK.scale})`}
        fill="none"
        stroke={ICON_INK}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {ICON_STROKES.map((stroke) => (
          <path key={stroke.width} d={strokePath(stroke)} strokeWidth={stroke.width} />
        ))}
      </g>
    </svg>
  )
}
