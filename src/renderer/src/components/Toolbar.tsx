import type { Status } from '@shared/types'
import { TOOLBAR_H } from '../geometry'
import { STATUS, STATUS_ORDER } from '../theme'
import { useStore } from '../store'
import { StatusDot } from './Tile'

export function Toolbar(): React.JSX.Element {
  const sessions = useStore((s) => s.sessions)
  const list = Object.values(sessions)
  const counts: Record<Status, number> = { waiting: 0, working: 0, finished: 0, idle: 0 }
  // an ended session is drawn as idle, so it counts as idle
  for (const s of list) counts[s.ended ? 'idle' : s.status]++

  return (
    <div className="toolbar" style={{ height: TOOLBAR_H }}>
      <div className="toolbar-left">
        <div className="agent-count">
          {list.length} {list.length === 1 ? 'agent' : 'agents'}
        </div>
        <div className="chips">
          {STATUS_ORDER.map((k) => (
            <div key={k} className="chip">
              <StatusDot color={STATUS[k].color} />
              <span>
                {counts[k]} {STATUS[k].label.toLowerCase()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
