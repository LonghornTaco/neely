import type { ContextUsage } from './context'

/**
 * A read-only child of a session: a subagent it started, or a command it has running in the
 * background (a shell). It only takes instructions from its parent. Either is listed only while
 * it runs, which for a subagent includes waiting on background work of its own.
 */
export interface SubagentInfo {
  /** Set for a background shell; a subagent has none. */
  kind?: 'shell'
  /** Claude Code's agent id, as in the transcript file name `agent-<id>.jsonl`. */
  id: string
  /** Agent type, for example "Explore" or "general-purpose". */
  type: string
  /** The short task description its parent gave it. */
  description: string
  status: 'working' | 'finished'
  startedAt: number
  /** Set once finished: when its transcript was last written. */
  endedAt?: number
  /** The model it was started with, when known; a shell has none. */
  model?: string
}

export type EntryKind = 'task' | 'note' | 'read' | 'search' | 'bash' | 'edit' | 'tool' | 'out'

/** One line of the read-only transcript view. */
export interface TranscriptEntry {
  kind: EntryKind
  text: string
}

/** What the read-only view of a child shows: its entries, and its model and context when known. */
export interface SubagentView {
  entries: TranscriptEntry[]
  /** The latest reply's context usage; null for a shell, or before the first reply. */
  context: ContextUsage | null
}

/** The view of a child that is unknown or unreadable. Shared and frozen: never mutate it. */
export const NO_VIEW: SubagentView = Object.freeze({
  entries: Object.freeze([]) as unknown as TranscriptEntry[],
  context: null
})

const TEXT_MAX = 600
/** The view keeps this many of the latest entries. */
export const ENTRY_MAX = 300

/** Agent ids are used to build a file name, so only plain characters are accepted. */
export function isAgentId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v)
}

/** "<dir>/<session>.jsonl" -> "<dir>/<session>/subagents", or null if not a .jsonl path. */
export function subagentDirFor(transcriptPath: string, sep: string): string | null {
  if (!/\.jsonl$/i.test(transcriptPath)) return null
  return transcriptPath.slice(0, -'.jsonl'.length) + sep + 'subagents'
}

function clip(s: string): string {
  const t = s.trim()
  return t.length > TEXT_MAX ? `${t.slice(0, TEXT_MAX)} ...` : t
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

const TOOL_KINDS: Record<string, EntryKind> = {
  Read: 'read',
  Grep: 'search',
  Glob: 'search',
  WebSearch: 'search',
  Bash: 'bash',
  PowerShell: 'bash',
  Edit: 'edit',
  Write: 'edit',
  NotebookEdit: 'edit'
}

function toolEntry(name: string, input: Record<string, unknown>): TranscriptEntry {
  const kind = TOOL_KINDS[name] ?? 'tool'
  if (kind === 'read' || kind === 'edit')
    return { kind, text: clip(str(input.file_path) || str(input.notebook_path) || name) }
  if (kind === 'bash') return { kind, text: clip(str(input.command) || name) }
  if (kind === 'search') {
    const what = str(input.pattern) || str(input.query)
    const where = str(input.path)
    return { kind, text: clip(where ? `"${what}" in ${where}` : `"${what}"`) }
  }
  const detail =
    str(input.description) || str(input.url) || str(input.prompt) || str(input.skill) || ''
  return { kind, text: clip(detail ? `${name}: ${detail}` : name) }
}

/** The text of a tool result, whether it is a string or a list of text blocks. */
export function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => (typeof b === 'object' && b !== null ? str((b as { text?: unknown }).text) : ''))
    .join('\n')
}

/** The first few non-empty lines of a command's output. */
function outputPreview(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== '')
  const head = lines.slice(0, 3).join('\n')
  return clip(lines.length > 3 ? `${head}\n(${lines.length - 3} more lines)` : head)
}

/**
 * Turns a subagent transcript's lines (oldest first) into the entries of the read-only view:
 * the task it was given, what it said, the tools it ran and the start of each command's output.
 * Thinking, bookkeeping lines and lines that are not valid JSON are skipped.
 *
 * The parser can be fed a file in pieces: each `push` returns only the entries its lines add, and
 * it remembers which tool calls were commands so a result arriving in a later push still pairs up.
 */
export function createEntryParser(): { push(lines: string[]): TranscriptEntry[] } {
  const commandIds = new Set<string>()
  return {
    push(lines) {
      const out: TranscriptEntry[] = []
      for (const line of lines) {
        if (!line.includes('"message"')) continue
        let entry: unknown
        try {
          entry = JSON.parse(line)
        } catch {
          continue
        }
        if (typeof entry !== 'object' || entry === null) continue
        const e = entry as { type?: unknown; message?: { content?: unknown } }
        if (e.type !== 'user' && e.type !== 'assistant') continue
        const content = e.message?.content
        if (typeof content === 'string') {
          if (content.trim())
            out.push({ kind: e.type === 'user' ? 'task' : 'note', text: clip(content) })
          continue
        }
        if (!Array.isArray(content)) continue
        for (const block of content) {
          if (typeof block !== 'object' || block === null) continue
          const b = block as Record<string, unknown>
          if (b.type === 'text' && str(b.text).trim()) {
            out.push({ kind: e.type === 'user' ? 'task' : 'note', text: clip(str(b.text)) })
          } else if (b.type === 'tool_use' && e.type === 'assistant') {
            const input =
              typeof b.input === 'object' && b.input !== null
                ? (b.input as Record<string, unknown>)
                : {}
            const item = toolEntry(str(b.name), input)
            if (item.kind === 'bash' && typeof b.id === 'string') commandIds.add(b.id)
            out.push(item)
          } else if (b.type === 'tool_result' && commandIds.has(str(b.tool_use_id))) {
            const text = outputPreview(resultText(b.content))
            if (text) out.push({ kind: 'out', text })
          }
        }
      }
      return out
    }
  }
}

/** All the entries of a whole transcript, the newest ENTRY_MAX of them. */
export function parseSubagentEntries(lines: string[]): TranscriptEntry[] {
  return createEntryParser().push(lines).slice(-ENTRY_MAX)
}

/**
 * The subagents that are still children of their session: those running, and those in `waiting`,
 * which stopped only to wait on background work of their own and count as working until they
 * report again. One that has finished for good is left out.
 */
export function runningSubagents(
  kids: SubagentInfo[],
  waiting: ReadonlySet<string> | undefined
): SubagentInfo[] {
  return kids.flatMap((k): SubagentInfo[] => {
    if (k.status === 'working') return [k]
    if (!waiting?.has(k.id)) return []
    return [
      {
        id: k.id,
        type: k.type,
        description: k.description,
        status: 'working',
        startedAt: k.startedAt,
        ...(k.model ? { model: k.model } : {})
      }
    ]
  })
}

/** Same list of children, as far as the UI can tell. */
export function sameSubagents(a: SubagentInfo[] | undefined, b: SubagentInfo[]): boolean {
  const x = a ?? []
  return (
    x.length === b.length &&
    x.every(
      (k, i) =>
        k.id === b[i].id &&
        k.status === b[i].status &&
        k.endedAt === b[i].endedAt &&
        k.startedAt === b[i].startedAt &&
        k.description === b[i].description &&
        k.kind === b[i].kind &&
        k.type === b[i].type &&
        k.model === b[i].model
    )
  )
}

/** What to call a child in a sentence. */
export function kidNoun(kid: SubagentInfo): string {
  return kid.kind === 'shell' ? 'shell' : 'subagent'
}

/** "2 subagents", "1 shell", "2 subagents, 1 shell": a session's children, counted by kind. */
export function kidsLabel(kids: SubagentInfo[]): string {
  const shells = kids.filter((k) => k.kind === 'shell').length
  const agents = kids.length - shells
  const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`
  return [agents > 0 ? count(agents, 'subagent') : '', shells > 0 ? count(shells, 'shell') : '']
    .filter(Boolean)
    .join(', ')
}
