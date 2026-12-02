import { resultText, type SubagentInfo } from './subagents'

/** A command a session left running in the background (Claude Code calls it a shell). */
export interface ShellRecord {
  /** Claude Code's task id, for example "bwnr1s3gz". */
  id: string
  command: string
  /** The short description Claude gave the command; may be empty. */
  description: string
  status: 'working' | 'finished'
  /** How it ended, in Claude Code's words ("completed", "failed", ...) or "stopped". */
  result?: string
  startedAt: number
  endedAt?: number
  /** Where Claude Code writes its output, as the transcript states it. Not validated here. */
  outputFile?: string
}

/** What has been learned from a transcript so far; fed more lines as the transcript grows. */
export interface ShellScan {
  /** Commands that were started and have no result line yet, by tool-use id. */
  pending: Map<string, { command: string; description: string }>
  shells: Map<string, ShellRecord>
}

export function newShellScan(): ShellScan {
  return { pending: new Map(), shells: new Map() }
}

const COMMAND_TOOLS = new Set(['Bash', 'PowerShell'])
const STOP_TOOLS = new Set(['TaskStop', 'KillShell'])
/** Commands waiting for their result line; more than this and the oldest are forgotten. */
const PENDING_MAX = 200

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function timeOf(entry: { timestamp?: unknown }, fallback: number): number {
  const t = Date.parse(str(entry.timestamp))
  return Number.isFinite(t) ? t : fallback
}

function tag(text: string, name: string): string {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)
  return m ? m[1].trim() : ''
}

/**
 * Reads more transcript lines (oldest first) into `scan`. A background shell shows up three
 * times: the command Claude ran, that command's result carrying a `backgroundTaskId` (it is
 * running), and later a task notification with the same id and how it ended (or Claude stopping
 * it). Shells started before `since` are ignored: they belonged to an earlier run of the session
 * and died with it. `now` dates lines that carry no timestamp.
 */
export function scanShellLines(scan: ShellScan, lines: string[], since: number, now: number): void {
  for (const line of lines) {
    const mayStart = line.includes('"tool_use"')
    const mayRun = line.includes('"backgroundTaskId"')
    const mayEnd = line.includes('<task-notification>')
    if (!mayStart && !mayRun && !mayEnd) continue
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof entry !== 'object' || entry === null) continue
    const e = entry as {
      type?: unknown
      operation?: unknown
      content?: unknown
      isSidechain?: unknown
      timestamp?: unknown
      toolUseResult?: unknown
      message?: { content?: unknown }
    }
    if (e.isSidechain === true) continue
    const at = timeOf(e, now)
    const content = e.message?.content

    if (e.type === 'assistant' && Array.isArray(content)) {
      for (const block of content) {
        const b = block as { type?: unknown; id?: unknown; name?: unknown; input?: unknown } | null
        if (b?.type !== 'tool_use' || typeof b.input !== 'object' || b.input === null) continue
        const input = b.input as Record<string, unknown>
        if (COMMAND_TOOLS.has(str(b.name)) && typeof b.id === 'string') {
          scan.pending.set(b.id, {
            command: str(input.command),
            description: str(input.description)
          })
          if (scan.pending.size > PENDING_MAX)
            scan.pending.delete(scan.pending.keys().next().value as string)
        } else if (STOP_TOOLS.has(str(b.name))) {
          end(scan, str(input.task_id) || str(input.shell_id), 'stopped', at)
        }
      }
      continue
    }

    if (e.type === 'user' && Array.isArray(content)) {
      const result = content.find(
        (b) => (b as { type?: unknown } | null)?.type === 'tool_result'
      ) as { tool_use_id?: unknown; content?: unknown } | undefined
      const useId = str(result?.tool_use_id)
      const started = scan.pending.get(useId)
      scan.pending.delete(useId)
      const taskId = str(
        (e.toolUseResult as { backgroundTaskId?: unknown } | null)?.backgroundTaskId
      )
      if (!taskId || at < since || scan.shells.has(taskId)) continue
      const said = resultText(result?.content)
      const file = /Output is being written to: (.+?\.output)/.exec(said)?.[1]
      scan.shells.set(taskId, {
        id: taskId,
        command: started?.command ?? '',
        description: started?.description ?? '',
        status: 'working',
        startedAt: at,
        ...(file ? { outputFile: file } : {})
      })
      continue
    }

    // The notification is queued the moment the shell ends, then repeated as a user message.
    const note =
      e.type === 'queue-operation' && e.operation === 'enqueue'
        ? str(e.content)
        : e.type === 'user'
          ? str(content)
          : ''
    if (!note.includes('<task-notification>')) continue
    const id = tag(note, 'task-id')
    const shell = scan.shells.get(id)
    if (shell && !shell.outputFile && tag(note, 'output-file'))
      shell.outputFile = tag(note, 'output-file')
    end(scan, id, tag(note, 'status') || 'finished', at)
  }
}

function end(scan: ShellScan, id: string, result: string, at: number): void {
  const shell = scan.shells.get(id)
  if (!shell || shell.status === 'finished') return
  scan.shells.set(id, {
    ...shell,
    status: 'finished',
    result,
    endedAt: Math.max(at, shell.startedAt)
  })
}

/** The first line of a command, for where there is no description. */
function firstLine(command: string): string {
  return command.trim().split(/\r?\n/)[0] ?? ''
}

/** The shells as children of their session, oldest first: listed with its subagents. */
export function shellKids(scan: ShellScan): SubagentInfo[] {
  return [...scan.shells.values()]
    .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      kind: 'shell' as const,
      type: 'shell',
      description: s.description || firstLine(s.command),
      status: s.status,
      startedAt: s.startedAt,
      ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
      ...(s.result ? { result: s.result } : {})
    }))
}
