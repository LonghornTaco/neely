import { resultText, type SubagentInfo } from './subagents'

/**
 * A command a session has running in the background (Claude Code calls it a shell). Only running
 * ones are kept: a shell is forgotten the moment it ends.
 */
export interface ShellRecord {
  /** Claude Code's task id, for example "bwnr1s3gz". */
  id: string
  command: string
  /** The short description Claude gave the command; may be empty. */
  description: string
  startedAt: number
  /** Where Claude Code writes its output, as the transcript states it. Not validated here. */
  outputFile?: string
}

/** What has been learned from a transcript so far; fed more lines as the transcript grows. */
export interface ShellScan {
  /** Commands that were started and have no result line yet, by tool-use id. */
  pending: Map<string, { command: string; description: string }>
  /** The shells still running, by task id. */
  shells: Map<string, ShellRecord>
  /**
   * Subagents that stopped while background work of their own was still running, by agent id.
   * Claude Code marks such an agent finished, but it resumes when that work reports: it is not
   * done until it notifies again.
   */
  waiting: Set<string>
  /** Stop calls (TaskStop) whose result is not in yet: the task each one names, by tool-use id. */
  stopping: Map<string, string>
}

export function newShellScan(): ShellScan {
  return { pending: new Map(), shells: new Map(), waiting: new Set(), stopping: new Map() }
}

/**
 * How Claude Code words the notice of an agent that stopped with background work of its own
 * still running. Nothing else in the notification tells it from one that is done. Looked for
 * in the note only, not in the agent's own result text.
 */
const WAITING_NOTE = /background work of its own still running/

/** How the result of a stop call (TaskStop) starts when the task was in fact stopped. */
const STOPPED = 'Successfully stopped task'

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
 * running), and later a task notification with the same id (or the result of Claude stopping
 * it), at which point it is dropped. The stop call alone does not drop it: the stop can be
 * refused or fail, and the shell then runs on. A task notification for a subagent says whether it stopped for good or
 * is waiting on background work of its own (see `ShellScan.waiting`); a waiting one that Claude
 * then stops is done, which the result of the stop call says. Shells started before `since` are
 * ignored: they belonged to an earlier run of the session and died with it. `now` dates lines that carry no timestamp.
 */
export function scanShellLines(scan: ShellScan, lines: string[], since: number, now: number): void {
  for (const line of lines) {
    const mayStart = line.includes('"tool_use"')
    const mayRun = line.includes('"backgroundTaskId"')
    const mayEnd =
      line.includes('<task-notification>') ||
      line.includes(STOPPED) ||
      (scan.stopping.size > 0 && line.includes('"tool_result"'))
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
        } else if (STOP_TOOLS.has(str(b.name)) && typeof b.id === 'string') {
          scan.stopping.set(b.id, str(input.task_id) || str(input.shell_id))
          if (scan.stopping.size > PENDING_MAX)
            scan.stopping.delete(scan.stopping.keys().next().value as string)
        }
      }
      continue
    }

    if (e.type === 'user' && Array.isArray(content)) {
      const result = content.find(
        (b) => (b as { type?: unknown } | null)?.type === 'tool_result'
      ) as { tool_use_id?: unknown; content?: unknown; is_error?: unknown } | undefined
      const useId = str(result?.tool_use_id)
      const started = scan.pending.get(useId)
      scan.pending.delete(useId)
      // The result of a stop call: unless it is an error (refused, no such task), the shell is gone.
      const stopped = scan.stopping.get(useId)
      scan.stopping.delete(useId)
      if (stopped !== undefined && result?.is_error !== true) scan.shells.delete(stopped)
      const tool = e.toolUseResult as {
        backgroundTaskId?: unknown
        message?: unknown
        task_id?: unknown
      } | null
      // a failed stop has no such message, and leaves a waiting agent waiting
      if (str(tool?.message).startsWith(STOPPED)) {
        scan.shells.delete(str(tool?.task_id))
        scan.waiting.delete(str(tool?.task_id))
        continue
      }
      const taskId = str(tool?.backgroundTaskId)
      if (!taskId || at < since || scan.shells.has(taskId)) continue
      const said = resultText(result?.content)
      const file = /Output is being written to: (.+?\.output)/.exec(said)?.[1]
      scan.shells.set(taskId, {
        id: taskId,
        command: started?.command ?? '',
        description: started?.description ?? '',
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
    const taskId = tag(note, 'task-id')
    scan.shells.delete(taskId)
    // the same id notifies again when the agent resumes and stops for good
    if (WAITING_NOTE.test(tag(note, 'note'))) scan.waiting.add(taskId)
    else scan.waiting.delete(taskId)
  }
}

/** The first line of a command, for where there is no description. */
function firstLine(command: string): string {
  return command.trim().split(/\r?\n/)[0] ?? ''
}

/** The running shells as children of their session, oldest first: listed with its subagents. */
export function shellKids(scan: ShellScan): SubagentInfo[] {
  return [...scan.shells.values()]
    .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      kind: 'shell' as const,
      type: 'shell',
      description: s.description || firstLine(s.command),
      status: 'working' as const,
      startedAt: s.startedAt
    }))
}
