import fs from 'node:fs/promises'
import path from 'node:path'
import { latestContext, type ContextUsage } from '@shared/context'
import {
  createEntryParser,
  ENTRY_MAX,
  isAgentId,
  NO_VIEW,
  parseSubagentEntries,
  subagentDirFor,
  type SubagentInfo,
  type SubagentView,
  type TranscriptEntry
} from '@shared/subagents'
import { readTail } from './files'

/** At most this much of the end of a subagent transcript is read for the view. */
const MAX_READ = 4 * 1024 * 1024
/** The transcript reader remembers this many files; the one read longest ago goes first. */
const MAX_FILES = 64
const FILE = /^agent-([A-Za-z0-9_-]{1,64})\.jsonl$/

/**
 * Says which file to open for a path, or null when it must not be read. The app passes a check
 * that follows links and keeps reads inside the agents' data folders; the default reads the
 * path as given.
 */
export type FileCheck = (file: string) => Promise<string | null>

const asGiven: FileCheck = async (file) => file

interface Meta {
  agentType?: unknown
  description?: unknown
  finished?: unknown
  pickedEffortModel?: unknown
}

async function readMeta(file: string, check: FileCheck): Promise<Meta> {
  try {
    const real = await check(file)
    if (!real) return {}
    const v: unknown = JSON.parse(await fs.readFile(real, 'utf8'))
    return typeof v === 'object' && v !== null ? (v as Meta) : {}
  } catch {
    return {}
  }
}

/**
 * The subagents of the session whose transcript is `transcriptPath`, oldest first. Claude Code
 * keeps each one next to the transcript as `<session>/subagents/agent-<id>.jsonl` with a
 * `.meta.json` beside it, which says once it has stopped. That is reported as `finished`, though
 * an agent also stops while it waits on background work of its own: the caller decides which
 * ones are still children. Only those written to at or after `since` are returned, so a resumed
 * session does not show the children of its earlier runs, except one it has woken again: that
 * one carries on in the file it was started with. Read-only; a missing folder is empty.
 * Every folder and file is passed through `check` before it is read.
 */
export async function listSubagents(
  transcriptPath: string,
  since: number,
  check: FileCheck = asGiven
): Promise<SubagentInfo[]> {
  const given = subagentDirFor(transcriptPath, path.sep)
  const dir = given && (await check(given))
  if (!dir) return []
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch {
    return []
  }
  const found = await Promise.all(
    names.map(async (name): Promise<SubagentInfo | null> => {
      const m = FILE.exec(name)
      if (!m) return null
      try {
        const file = await check(path.join(dir, name))
        if (!file) return null
        const stat = await fs.stat(file)
        if (stat.mtimeMs < since) return null
        const meta = await readMeta(path.join(dir, `agent-${m[1]}.meta.json`), check)
        const finished = meta.finished === true
        const model = meta.pickedEffortModel
        return {
          id: m[1],
          type: typeof meta.agentType === 'string' && meta.agentType ? meta.agentType : 'subagent',
          description: typeof meta.description === 'string' ? meta.description : '',
          status: finished ? 'finished' : 'working',
          startedAt: Math.round(stat.birthtimeMs),
          ...(finished ? { endedAt: Math.round(stat.mtimeMs) } : {}),
          ...(typeof model === 'string' && model ? { model } : {})
        }
      } catch {
        return null
      }
    })
  )
  return found
    .filter((k): k is SubagentInfo => k !== null)
    .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
}

/**
 * The file of one subagent's transcript, or null when it cannot or must not be read: the id must
 * be a plain agent id and the file must pass `check`.
 */
async function agentTranscriptFile(
  transcriptPath: string,
  agentId: string,
  check: FileCheck
): Promise<string | null> {
  const dir = subagentDirFor(transcriptPath, path.sep)
  if (!dir || !isAgentId(agentId)) return null
  try {
    return await check(path.join(dir, `agent-${agentId}.jsonl`))
  } catch {
    return null
  }
}

interface CachedTranscript {
  size: number
  parser: ReturnType<typeof createEntryParser>
  entries: TranscriptEntry[]
  /** The latest reply's context usage seen so far. */
  context: ContextUsage | null
  /** Bytes after the last newline: a line that is not finished yet. */
  rest: Buffer
}

/**
 * Reads of the same transcript, over and over, without re-reading it: the cache keeps the entries,
 * the latest context usage and the unfinished last line per file, and each read takes only the
 * bytes added since the last one. A file that got smaller, or grew by more than is read at once,
 * is read again from its tail, which forgets the context usage until the next reply. Errors give
 * an empty view and drop the cache of that file. Only the files read last are remembered. Tests
 * may lower both limits.
 */
export function createTranscriptReader(
  check: FileCheck = asGiven,
  { maxRead = MAX_READ, maxFiles = MAX_FILES }: { maxRead?: number; maxFiles?: number } = {}
): (transcriptPath: string, agentId: string) => Promise<SubagentView> {
  // In the order last read, oldest first.
  const cache = new Map<string, CachedTranscript>()

  async function start(file: string): Promise<CachedTranscript> {
    const { buf, size } = await readTail(file, maxRead)
    // A read that did not begin at byte 0 starts in the middle of a line: drop that fragment.
    const from = size > buf.length ? buf.indexOf(0x0a) + 1 || buf.length : 0
    return feed(
      { size, parser: createEntryParser(), entries: [], context: null, rest: Buffer.alloc(0) },
      buf.subarray(from)
    )
  }

  function feed(c: CachedTranscript, bytes: Buffer): CachedTranscript {
    const data = Buffer.concat([c.rest, bytes])
    const end = data.lastIndexOf(0x0a)
    const lines = end < 0 ? [] : data.subarray(0, end).toString('utf8').split('\n')
    c.rest = data.subarray(end + 1)
    c.entries = [...c.entries, ...c.parser.push(lines)].slice(-ENTRY_MAX)
    c.context = latestContext(lines, { sidechain: true }) ?? c.context
    return c
  }

  async function append(file: string, c: CachedTranscript, size: number): Promise<void> {
    const handle = await fs.open(file, 'r')
    try {
      const buf = Buffer.alloc(size - c.size)
      const { bytesRead } = await handle.read(buf, 0, buf.length, c.size)
      feed(c, buf.subarray(0, bytesRead))
      c.size += bytesRead
    } finally {
      await handle.close()
    }
  }

  async function read(file: string): Promise<SubagentView> {
    try {
      const { size } = await fs.stat(file)
      let c = cache.get(file)
      cache.delete(file)
      if (!c || size < c.size || size - c.size > maxRead) {
        c = await start(file)
      } else if (size > c.size) {
        await append(file, c, size)
      }
      cache.set(file, c)
      while (cache.size > maxFiles) cache.delete(cache.keys().next().value!)
      return { entries: c.entries, context: c.context }
    } catch {
      cache.delete(file)
      return NO_VIEW
    }
  }

  // One read at a time per file, so a read that starts while another is under way sees its result
  // instead of reading the same bytes again.
  const queue = new Map<string, Promise<unknown>>()

  return async (transcriptPath, agentId) => {
    const file = await agentTranscriptFile(transcriptPath, agentId, check)
    if (!file) return NO_VIEW
    const run = (queue.get(file) ?? Promise.resolve()).then(() => read(file))
    queue.set(file, run)
    void run.then(() => {
      if (queue.get(file) === run) queue.delete(file)
    })
    return run
  }
}

/** The read-only view of one subagent's transcript; empty if it cannot or must not be read. */
export async function readSubagentTranscript(
  transcriptPath: string,
  agentId: string,
  check: FileCheck = asGiven
): Promise<TranscriptEntry[]> {
  const file = await agentTranscriptFile(transcriptPath, agentId, check)
  if (!file) return []
  try {
    const { buf } = await readTail(file, MAX_READ)
    return parseSubagentEntries(buf.toString('utf8').split('\n'))
  } catch {
    return []
  }
}
