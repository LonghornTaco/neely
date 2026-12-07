import fs from 'node:fs/promises'
import path from 'node:path'
import {
  isAgentId,
  parseSubagentEntries,
  subagentDirFor,
  type SubagentInfo,
  type TranscriptEntry
} from '@shared/subagents'

/** At most this much of the end of a subagent transcript is read for the view. */
const MAX_READ = 4 * 1024 * 1024
const FILE = /^agent-([A-Za-z0-9_-]{1,64})\.jsonl$/

interface Meta {
  agentType?: unknown
  description?: unknown
  finished?: unknown
}

async function readMeta(file: string): Promise<Meta> {
  try {
    const v: unknown = JSON.parse(await fs.readFile(file, 'utf8'))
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
 * ones are still children. Only those started at or after `since` are returned, so a resumed
 * session does not show the children of its earlier runs. Read-only; a missing folder is empty.
 */
export async function listSubagents(
  transcriptPath: string,
  since: number
): Promise<SubagentInfo[]> {
  const dir = subagentDirFor(transcriptPath, path.sep)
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
        const stat = await fs.stat(path.join(dir, name))
        if (stat.birthtimeMs < since) return null
        const meta = await readMeta(path.join(dir, `agent-${m[1]}.meta.json`))
        const finished = meta.finished === true
        return {
          id: m[1],
          type: typeof meta.agentType === 'string' && meta.agentType ? meta.agentType : 'subagent',
          description: typeof meta.description === 'string' ? meta.description : '',
          status: finished ? 'finished' : 'working',
          startedAt: Math.round(stat.birthtimeMs),
          ...(finished ? { endedAt: Math.round(stat.mtimeMs) } : {})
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

/** The read-only view of one subagent's transcript; empty if it cannot be read. */
export async function readSubagentTranscript(
  transcriptPath: string,
  agentId: string
): Promise<TranscriptEntry[]> {
  const dir = subagentDirFor(transcriptPath, path.sep)
  if (!dir || !isAgentId(agentId)) return []
  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(path.join(dir, `agent-${agentId}.jsonl`), 'r')
    const { size } = await handle.stat()
    const length = Math.min(size, MAX_READ)
    const buf = Buffer.alloc(length)
    await handle.read(buf, 0, length, size - length)
    return parseSubagentEntries(buf.toString('utf8').split('\n'))
  } catch {
    return []
  } finally {
    await handle?.close()
  }
}
