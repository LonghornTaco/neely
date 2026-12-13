/** One rate-limit window of the Claude account: how much is used, and when it starts over. */
export interface UsageWindow {
  /** Share of the limit used, 0 to 100. */
  percent: number
  /** When the window resets, in ms since the epoch. */
  resetsAt: number
}

/** A weekly limit that counts one model only, as the account's usage page shows it. */
export interface ModelUsage extends UsageWindow {
  /** The model's name as the account states it, for example "Fable". */
  model: string
}

/**
 * The account's usage as last reported. The two windows come from Claude Code's status line
 * input, the per-model limits from the account itself (see parseModelLimits). A window that was
 * not reported is absent.
 */
export interface AccountUsage {
  fiveHour?: UsageWindow
  sevenDay?: UsageWindow
  models?: ModelUsage[]
}

type WindowKey = 'fiveHour' | 'sevenDay'

/**
 * What a model's name may look like: short, and letters, digits and plain punctuation only. The
 * name comes from a reply and ends up in the toolbar and its tooltips, where control or
 * direction-changing characters have no business.
 */
const MODEL_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._()+-]{0,23}$/u

/** No more per-model limits than this are kept, so the toolbar they are shown in stays usable. */
export const MAX_MODEL_LIMITS = 3

/** The windows, in the order they are shown. The per-model limits follow them. */
export const USAGE_WINDOWS: { key: WindowKey; label: string; name: string }[] = [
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

/**
 * Reads the weekly per-model limits from the account's usage reply: the entries of `limits`
 * with `kind: "weekly_scoped"`, each with `scope.model.display_name`, `percent` (and a finer
 * `percent_precise`) and `resets_at` as an ISO time. A limit that has already reset at `now` is
 * skipped; at most MAX_MODEL_LIMITS are read, one per model name. An empty
 * list when the account has none; null when the reply has no `limits` list at all, so it says
 * nothing either way.
 */
export function parseModelLimits(input: unknown, now: number): ModelUsage[] | null {
  const limits = (input as { limits?: unknown } | null)?.limits
  if (!Array.isArray(limits)) return null
  const models: ModelUsage[] = []
  for (const entry of limits as unknown[]) {
    if (models.length === MAX_MODEL_LIMITS) break
    if (typeof entry !== 'object' || entry === null) continue
    const e = entry as Record<string, unknown>
    if (e.kind !== 'weekly_scoped') continue
    const model = (e.scope as { model?: { display_name?: unknown } } | null)?.model?.display_name
    if (typeof model !== 'string' || !MODEL_NAME.test(model)) continue
    // The name is all that tells two limits apart on screen: a second one of the same name is dropped.
    if (models.some((m) => m.model === model)) continue
    const used = typeof e.percent_precise === 'number' ? e.percent_precise : e.percent
    if (typeof used !== 'number' || !Number.isFinite(used)) continue
    const resetsAt = typeof e.resets_at === 'string' ? Date.parse(e.resets_at) : NaN
    if (!Number.isFinite(resetsAt) || resetsAt <= now) continue
    models.push({ model, percent: Math.max(0, Math.min(100, used)), resetsAt })
  }
  return models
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
  const models = (u.models ?? []).filter((m) => m.resetsAt > now)
  if (models.length > 0) live.models = models
  return Object.keys(live).length > 0 ? live : null
}

export function sameUsage(a: AccountUsage | null, b: AccountUsage | null): boolean {
  const am = a?.models ?? []
  const bm = b?.models ?? []
  return (
    USAGE_WINDOWS.every(
      ({ key }) =>
        a?.[key]?.percent === b?.[key]?.percent && a?.[key]?.resetsAt === b?.[key]?.resetsAt
    ) &&
    am.length === bm.length &&
    am.every(
      (m, i) =>
        m.model === bm[i].model && m.percent === bm[i].percent && m.resetsAt === bm[i].resetsAt
    )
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
