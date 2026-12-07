import { activeId, targetId, type LayoutAction } from '@shared/layout'
import { kidsLabel } from '@shared/subagents'
import { HEADER_H, HEADER_TOP } from '../geometry'
import { statusLook } from '../theme'
import { useStore } from '../store'
import { StatusDot } from './Tile'
import { CloseButton } from './CloseButton'
import { ContextMeter } from './ContextMeter'
import { GitLine } from './GitLine'

const ICON_RECT = (
  <rect
    x="1"
    y="1.5"
    width="16"
    height="13"
    rx="2"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
  />
)

const LAYOUT_BUTTONS: {
  key: 'left' | 'full' | 'right'
  label: string
  action: LayoutAction
  fill: { x: number; w: number }
}[] = [
  {
    key: 'left',
    label: 'Dock left',
    action: { type: 'dock', side: 'left' },
    fill: { x: 3, w: 5.5 }
  },
  { key: 'full', label: 'Full width', action: { type: 'full' }, fill: { x: 3, w: 12 } },
  {
    key: 'right',
    label: 'Dock right',
    action: { type: 'dock', side: 'right' },
    fill: { x: 9.5, w: 5.5 }
  }
]

export function FocusHeader(): React.JSX.Element {
  const layout = useStore((s) => s.layout)
  const sessions = useStore((s) => s.sessions)
  const dispatchLayout = useStore((s) => s.dispatchLayout)

  const visible = layout.mode !== 'grid'
  const currentId = activeId(layout)
  const current = currentId ? sessions[currentId] : undefined
  const target = targetId(layout)
  const highlighted =
    layout.mode === 'full'
      ? 'full'
      : layout.mode === 'split' && target !== null
        ? layout.left === target
          ? 'left'
          : 'right'
        : null
  const look = current ? statusLook(current) : null

  const back = (
    <button type="button" className="back-button" onClick={() => dispatchLayout({ type: 'back' })}>
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="M10 3L5 8l5 5" />
      </svg>
      All agents
    </button>
  )
  // The session the header controls apply to: its name, state and close button, kept together.
  const session = (
    <div className="focus-session">
      <span className="focus-name">
        {current
          ? current.dirName
          : layout.mode === 'split'
            ? `Choose an agent for the ${layout.active} side`
            : ''}
      </span>
      {current && look && (
        <>
          <span className="status-pill" style={{ background: `${look.color}22`, color: look.color }}>
            <StatusDot color={look.color} pulse={look.pulse} />
            {look.label}
          </span>
          <span className="focus-path">{current.dirPath}</span>
          {current.git && <GitLine git={current.git} />}
          <ContextMeter usage={current.context} />
          {!!current.subagents?.length && (
            <span className="focus-kids">{kidsLabel(current.subagents)}</span>
          )}
          <CloseButton info={current} className="close-button header-close" />
        </>
      )}
    </div>
  )
  const layoutButtons = (
    <div className="layout-buttons" role="group" aria-label="Layout">
      {LAYOUT_BUTTONS.map((b) => (
        <button
          key={b.key}
          type="button"
          aria-label={b.label}
          aria-pressed={highlighted === b.key}
          className={highlighted === b.key ? 'layout-button on' : 'layout-button'}
          onClick={() => dispatchLayout(b.action)}
        >
          <svg aria-hidden="true" width="18" height="16" viewBox="0 0 18 16">
            {ICON_RECT}
            <rect x={b.fill.x} y="3.5" width={b.fill.w} height="9" rx=".5" fill="currentColor" />
          </svg>
        </button>
      ))}
    </div>
  )

  const className = `focus-header${visible ? '' : ' hidden'}${layout.mode === 'split' ? ' split' : ''}`
  return (
    <div className={className} style={{ top: HEADER_TOP, height: HEADER_H }} aria-hidden={!visible}>
      {layout.mode === 'split' ? (
        // Two halves, each as wide as the pane under it: the session is named above its own pane.
        <>
          <div className="focus-half">
            {back}
            {layout.active === 'left' && session}
          </div>
          <div className="focus-half">
            {layout.active === 'right' && session}
            {layoutButtons}
          </div>
        </>
      ) : (
        <>
          {back}
          {session}
          {layoutButtons}
        </>
      )}
    </div>
  )
}
