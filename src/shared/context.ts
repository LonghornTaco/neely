/** How much of its context window a session's latest reply used. */
export interface ContextUsage {
  /** Input-side tokens of the latest main-thread reply: fresh, cache-written and cache-read. */
  tokens: number
  model: string
  /** The window size, when the transcript records it; otherwise it is estimated from the model. */
  window?: number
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

/** The window a usage is measured against: the recorded one, or the best guess. */
export function contextWindow(u: ContextUsage): number {
  return u.window ?? contextWindowFor(u.model, u.tokens)
}

/** Share of the window in use, 0 to 100, rounded to a whole percent. */
export function contextPercent(u: ContextUsage): number {
  const pct = (u.tokens / contextWindow(u)) * 100
  return Math.max(0, Math.min(100, Math.round(pct)))
}

/** How pressing a meter's figure (0 to 100) is: amber from 75, red from 90. */
export function meterLevel(percent: number): 'ok' | 'warn' | 'critical' {
  return percent >= 90 ? 'critical' : percent >= 75 ? 'warn' : 'ok'
}

/** 950 -> "950", 47_300 -> "47k", 477_703 -> "478k", 1_240_000 -> "1.2M". */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.max(0, Math.round(n)))
  if (n < 999_500) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/**
 * A model id as people say it: "claude-fable-5-2" -> "Fable 5.2", "claude-sonnet-4-5-20250929"
 * -> "Sonnet 4.5". A "[1m]" marker is dropped; an id of any other shape is returned as given.
 */
export function modelLabel(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)-(\d{1,2})(?:-.*)?$/i.exec(id.replace(/\[1m\]$/i, ''))
  if (!m) return id
  return `${m[1].charAt(0).toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}`
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
}

/**
 * Finds the latest main-thread assistant reply in transcript lines (oldest first) and returns its
 * context usage. Subagent ("sidechain") replies have their own context and are skipped, unless
 * `sidechain` is set: a subagent's own transcript has nothing else. Lines that are not valid JSON
 * are skipped too (the first line of a tail read is usually cut off).
 */
export function latestContext(
  lines: string[],
  { sidechain = false }: { sidechain?: boolean } = {}
): ContextUsage | null {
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
    if (e.type !== 'assistant' || (e.isSidechain === true && !sidechain)) continue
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
 * The same for a Codex transcript: the latest `token_count` event carries the input tokens of
 * the last request and the size of the model's context window.
 */
export function latestCodexContext(lines: string[]): ContextUsage | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line.includes('"token_count"')) continue
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    const payload = (entry as { payload?: { type?: unknown; info?: unknown } } | null)?.payload
    if (payload?.type !== 'token_count') continue
    const info = payload.info as
      | { last_token_usage?: { input_tokens?: unknown }; model_context_window?: unknown }
      | null
      | undefined
    const tokens = num(info?.last_token_usage?.input_tokens)
    if (tokens === 0) continue
    const window = num(info?.model_context_window)
    return { tokens, model: '', ...(window > 0 ? { window } : {}) }
  }
  return null
}

/** What an agent's status line input says about its context: the real window, and the usage. */
export interface StatusReport {
  /** The context window size in tokens. */
  window: number
  /** Input-side tokens of the latest reply; 0 before the first one. */
  tokens: number
  model: string
}

/**
 * Reads the context figures from the JSON Claude Code hands to a status line command. This is
 * the only place the window size is stated, so it is what makes the percentage exact.
 */
export function parseStatusLine(input: unknown): StatusReport | null {
  if (typeof input !== 'object' || input === null) return null
  const { context_window: cw, model } = input as { context_window?: unknown; model?: unknown }
  if (typeof cw !== 'object' || cw === null) return null
  const c = cw as { context_window_size?: unknown; current_usage?: unknown }
  const window = num(c.context_window_size)
  if (window === 0) return null
  const u = (
    typeof c.current_usage === 'object' && c.current_usage !== null ? c.current_usage : {}
  ) as Record<string, unknown>
  const id = (model as { id?: unknown } | null | undefined)?.id
  return {
    window,
    tokens:
      num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens),
    model: typeof id === 'string' ? id : ''
  }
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
