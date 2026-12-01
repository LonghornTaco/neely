/** How much of its context window a session's latest reply used. */
export interface ContextUsage {
  /** Input-side tokens of the latest main-thread reply: fresh, cache-written and cache-read. */
  tokens: number
  model: string
}

const SMALL_WINDOW = 200_000
const LARGE_WINDOW = 1_000_000

/**
 * Best guess at a model's context window. Transcripts do not record the window size, so this is
 * an estimate: models known to run with a 1M window, an explicit "[1m]" marker, or usage that
 * already exceeds 200k mean 1M; everything else is assumed to be 200k.
 */
export function contextWindowFor(model: string, tokens: number): number {
  if (/\[1m\]/i.test(model)) return LARGE_WINDOW
  if (/^claude-(fable|mythos)-/i.test(model)) return LARGE_WINDOW
  if (tokens > SMALL_WINDOW) return LARGE_WINDOW
  return SMALL_WINDOW
}

/** Estimated share of the window in use, 0 to 100, rounded to a whole percent. */
export function contextPercent(u: ContextUsage): number {
  const pct = (u.tokens / contextWindowFor(u.model, u.tokens)) * 100
  return Math.max(0, Math.min(100, Math.round(pct)))
}

/** 950 -> "950", 47_300 -> "47k", 477_703 -> "478k", 1_240_000 -> "1.2M". */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.max(0, Math.round(n)))
  if (n < 999_500) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
}

/**
 * Finds the latest main-thread assistant reply in transcript lines (oldest first) and returns its
 * context usage. Subagent ("sidechain") replies have their own context and are skipped, as are
 * lines that are not valid JSON (the first line of a tail read is usually cut off).
 */
export function latestContext(lines: string[]): ContextUsage | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line.includes('"usage"')) continue
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof entry !== 'object' || entry === null) continue
    const e = entry as { type?: unknown; isSidechain?: unknown; message?: unknown }
    if (e.type !== 'assistant' || e.isSidechain === true) continue
    const m = e.message as { model?: unknown; usage?: unknown } | undefined
    if (typeof m !== 'object' || m === null || typeof m.usage !== 'object' || m.usage === null)
      continue
    const u = m.usage as Record<string, unknown>
    const tokens =
      num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens)
    if (tokens === 0) continue
    return { tokens, model: typeof m.model === 'string' ? m.model : '' }
  }
  return null
}

/**
 * Pulls "transcript_path" out of a hook request body. The body may be cut off (only its start is
 * kept), so this does not require the whole body to be valid JSON.
 */
export function extractTranscriptPath(bodyStart: string): string | undefined {
  const m = /"transcript_path"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(bodyStart)
  if (!m) return undefined
  try {
    const v: unknown = JSON.parse(m[1])
    return typeof v === 'string' && v.length > 0 ? v : undefined
  } catch {
    return undefined
  }
}
