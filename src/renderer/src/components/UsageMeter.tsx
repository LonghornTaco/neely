import { useEffect, useState } from 'react'
import { meterLevel } from '@shared/context'
import { currentUsage, untilReset, USAGE_WINDOWS } from '@shared/usage'
import { useStore } from '../store'

/** The time left until a reset is worked out again this often. */
const REFRESH_MS = 30_000

function resetTime(resetsAt: number): string {
  return new Date(resetsAt).toLocaleString(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit'
  })
}

/**
 * How much of the Claude account's 5-hour and weekly limits is used, as the sessions last
 * reported it, followed by the weekly limits that count one model only. Nothing is shown until
 * a session has reported, and a window that has reset is dropped until it is reported again.
 */
export function UsageMeter(): React.JSX.Element | null {
  const reported = useStore((s) => s.usage)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), REFRESH_MS)
    return () => clearInterval(t)
  }, [])
  const usage = currentUsage(reported, now)
  if (!usage) return null
  const chips = [
    ...USAGE_WINDOWS.flatMap(({ key, label, name }) => {
      const w = usage[key]
      return w ? [{ key: key as string, label, name, w }] : []
    }),
    ...(usage.models ?? []).map((m) => ({
      key: `model:${m.model}`,
      label: m.model,
      name: `weekly ${m.model} limit`,
      w: m
    }))
  ]
  return (
    <div
      className={usage.models?.length ? 'usage usage-models' : 'usage'}
      role="group"
      aria-label="Claude usage"
    >
      {chips.map(({ key, label, name, w }) => {
        const pct = Math.round(w.percent)
        const description = `Claude ${name}: ${pct}% used. Resets ${untilReset(w.resetsAt, now)} (${resetTime(w.resetsAt)}).`
        return (
          <span
            key={key}
            className={`chip usage-chip ctx-${meterLevel(pct)}`}
            title={description}
            aria-label={description}
          >
            <span className="usage-label" aria-hidden="true">
              {label}
            </span>
            <span className="ctx-bar" aria-hidden="true">
              <span className="ctx-fill" style={{ width: `${pct}%` }} />
            </span>
            <span aria-hidden="true">{pct}%</span>
          </span>
        )
      })}
    </div>
  )
}
