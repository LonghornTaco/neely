import { isAgentKind, type AgentKind } from '@shared/agents'

/** Rays of the Claude Code mark: angle in degrees and length, from a small gap at the center. */
const RAYS: [number, number][] = [
  [0, 6.2],
  [33, 5.2],
  [62, 6.4],
  [90, 5.4],
  [122, 6.2],
  [152, 5.2],
  [180, 6.4],
  [212, 5.4],
  [240, 6.2],
  [270, 5.2],
  [298, 6.4],
  [330, 5.4]
]

/** A burst of rays, in Claude's orange. */
function ClaudeMark(): React.JSX.Element {
  return (
    <g stroke="#D97757" strokeWidth="1.7" strokeLinecap="round">
      {RAYS.map(([deg, len]) => {
        const a = (deg * Math.PI) / 180
        return (
          <line
            key={deg}
            x1={8 + Math.cos(a) * 1.4}
            y1={8 + Math.sin(a) * 1.4}
            x2={8 + Math.cos(a) * len}
            y2={8 + Math.sin(a) * len}
          />
        )
      })}
    </g>
  )
}

/** Three interlocked loops, for Codex. */
function CodexMark(): React.JSX.Element {
  return (
    <g fill="none" stroke="#E8EBF0" strokeWidth="1.3">
      {[0, 60, 120].map((deg) => (
        <rect
          key={deg}
          x="1.9"
          y="5.1"
          width="12.2"
          height="5.8"
          rx="2.9"
          transform={`rotate(${deg} 8 8)`}
        />
      ))}
    </g>
  )
}

/** Two lenses under a brow, for Copilot. */
function CopilotMark(): React.JSX.Element {
  return (
    <g fill="none" stroke="#B9A5F5" strokeWidth="1.4" strokeLinecap="round">
      <rect x="2" y="6.2" width="5" height="5.6" rx="2.3" />
      <rect x="9" y="6.2" width="5" height="5.6" rx="2.3" />
      <path d="M4 4.2c2.4-1.2 5.6-1.2 8 0" />
    </g>
  )
}

/** A cube seen from a corner, for Cursor. */
function CursorMark(): React.JSX.Element {
  return (
    <g fill="none" stroke="#E8EBF0" strokeWidth="1.3" strokeLinejoin="round">
      <path d="M8 1.8 13.4 4.9v6.2L8 14.2 2.6 11.1V4.9z" />
      <path d="M2.6 4.9 8 8l5.4-3.1M8 8v6.2" />
    </g>
  )
}

/** A ring cut by a slash, for Grok. */
function GrokMark(): React.JSX.Element {
  return (
    <g fill="none" stroke="#E8EBF0" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="8" cy="8" r="4.6" />
      <path d="M3 13.6 13.2 2.6" />
    </g>
  )
}

/** A wing, for Hermes. */
function HermesMark(): React.JSX.Element {
  return (
    <g fill="none" stroke="#E6B450" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 12.5c4.5 0 9-2.6 11-9" />
      <path d="M5.2 11.8c3-.6 5.4-2.4 6.8-5.4" />
      <path d="M2.8 9.4c2.6-.2 4.6-1.4 6-3.6" />
    </g>
  )
}

const MARKS: Record<AgentKind, () => React.JSX.Element> = {
  claude: ClaudeMark,
  codex: CodexMark,
  copilot: CopilotMark,
  cursor: CursorMark,
  grok: GrokMark,
  hermes: HermesMark
}

/** The mark of the agent a session runs; nothing for an agent without one. */
export function AgentIcon({
  agentId,
  size = 16
}: {
  agentId: string
  size?: number
}): React.JSX.Element | null {
  if (!isAgentKind(agentId)) return null
  const Mark = MARKS[agentId]
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16">
      <Mark />
    </svg>
  )
}
