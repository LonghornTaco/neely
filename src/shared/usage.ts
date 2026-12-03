/** One rate-limit window of the Claude account: how much is used, and when it starts over. */
export interface UsageWindow {
  /** Share of the limit used, 0 to 100. */
  percent: number
  /** When the window resets, in ms since the epoch. */
  resetsAt: number
}

/** The account's usage as Claude Code last reported it. A window it did not report is absent. */
export interface AccountUsage {
  fiveHour?: UsageWindow
  sevenDay?: UsageWindow
}

/** The windows, in the order they are shown. */
export const USAGE_WINDOWS: { key: keyof AccountUsage; label: string; name: string }[] = [
  { key: 'fiveHour', label: '5h', name: '5-hour limit' },
  { key: 'sevenDay', label: 'Week', name: 'Weekly limit' }
]

function windowOf(v: unknown): UsageWindow | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const { used_percentage: used, resets_at: resets } = v as Record<string, unknown>
  if (typeof used !== 'number' || !Number.isFinite(used)) return undefined
  if (typeof resets !== 'number' || !Number.isFinite(resets) || resets <= 0) return undefined
  return { percent: Math.max(0, Math.min(100, used)), resetsAt: resets * 1000 }
}

/**
 * Reads the account's rate limits from the JSON Claude Code hands to a status line command
 * (`rate_limits.five_hour` and `rate_limits.seven_day`, each with `used_percentage` and
 * `resets_at` in epoch seconds). Null when it carries none: Claude Code only reports them for
 * subscription accounts, and only after a session's first reply.
 */
export function parseRateLimits(input: unknown): AccountUsage | null {
  const limits = (input as { rate_limits?: unknown } | null)?.rate_limits
  if (typeof limits !== 'object' || limits === null) return null
  const l = limits as { five_hour?: unknown; seven_day?: unknown }
  const fiveHour = windowOf(l.five_hour)
  const sevenDay = windowOf(l.seven_day)
  if (!fiveHour && !sevenDay) return null
  return { ...(fiveHour ? { fiveHour } : {}), ...(sevenDay ? { sevenDay } : {}) }
}

/** A newer report laid over an older one: a window the newer one lacks keeps its old figure. */
export function mergeUsage(prev: AccountUsage | null, next: AccountUsage): AccountUsage {
  return { ...prev, ...next }
}

/** The usage with every window that has already reset removed; null when none is left. */
export function currentUsage(u: AccountUsage | null, now: number): AccountUsage | null {
  if (!u) return null
  const live: AccountUsage = {}
  for (const { key } of USAGE_WINDOWS) {
    const w = u[key]
    if (w && w.resetsAt > now) live[key] = w
  }
  return Object.keys(live).length > 0 ? live : null
}

export function sameUsage(a: AccountUsage | null, b: AccountUsage | null): boolean {
  return USAGE_WINDOWS.every(
    ({ key }) =>
      a?.[key]?.percent === b?.[key]?.percent && a?.[key]?.resetsAt === b?.[key]?.resetsAt
  )
}

/** "in 45m", "in 3h 20m", "in 2d 4h": how long until a window resets. */
export function untilReset(resetsAt: number, now: number): string {
  const mins = Math.max(1, Math.ceil((resetsAt - now) / 60_000))
  if (mins < 60) return `in ${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return mins % 60 === 0 ? `in ${hours}h` : `in ${hours}h ${mins % 60}m`
  return hours % 24 === 0 ? `in ${hours / 24}d` : `in ${Math.floor(hours / 24)}d ${hours % 24}h`
}
