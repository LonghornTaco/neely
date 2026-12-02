import { contextPercent, contextWindow, formatTokens, type ContextUsage } from '@shared/context'

/** Share of the context window at which the meter turns amber, then red. */
const WARN_PCT = 75
const CRITICAL_PCT = 90

/**
 * How full a session's context window is: a small bar with the token count and an estimated
 * percentage. `compact` (strip tiles) shows the percentage only. Nothing until the first reply.
 */
export function ContextMeter({
  usage,
  compact = false
}: {
  usage: ContextUsage | undefined
  compact?: boolean
}): React.JSX.Element | null {
  if (!usage) return null
  const pct = contextPercent(usage)
  const tokens = formatTokens(usage.tokens)
  const window = formatTokens(contextWindow(usage))
  const level = pct >= CRITICAL_PCT ? 'critical' : pct >= WARN_PCT ? 'warn' : 'ok'
  // Without a recorded window size the percentage is an estimate.
  const description = usage.window
    ? `Context: ${pct}% used (${tokens} of ${window} tokens)`
    : `Context: about ${pct}% used (${tokens} of an estimated ${window} tokens)`
  return (
    <span className={`ctx ctx-${level}`} title={description} aria-label={description}>
      {!compact && (
        <span className="ctx-bar" aria-hidden="true">
          <span className="ctx-fill" style={{ width: `${pct}%` }} />
        </span>
      )}
      <span className="ctx-text" aria-hidden="true">
        {compact ? `${pct}%` : `${tokens} · ${pct}%`}
      </span>
    </span>
  )
}
