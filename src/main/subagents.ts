import fs from 'node:fs/promises'
import path from 'node:path'
import {
  isAgentId,
  parseSubagentEntries,
  subagentDirFor,
  type SubagentInfo,
  type TranscriptEntry
} from '@shared/subagents'
import { readTail } from './files'

/** At most this much of the end of a subagent transcript is read for the view. */
const MAX_READ = 4 * 1024 * 1024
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
 * ones are still children. Only those started at or after `since` are returned, so a resumed
 * session does not show the children of its earlier runs. Read-only; a missing folder is empty.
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
        if (stat.birthtimeMs < since) return null
        const meta = await readMeta(path.join(dir, `agent-${m[1]}.meta.json`), check)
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

/** The read-only view of one subagent's transcript; empty if it cannot or must not be read. */
export async function readSubagentTranscript(
  transcriptPath: string,
  agentId: string,
  check: FileCheck = asGiven
): Promise<TranscriptEntry[]> {
  const dir = subagentDirFor(transcriptPath, path.sep)
  if (!dir || !isAgentId(agentId)) return []
  try {
    const file = await check(path.join(dir, `agent-${agentId}.jsonl`))
    if (!file) return []
    const { buf } = await readTail(file, MAX_READ)
    return parseSubagentEntries(buf.toString('utf8').split('\n'))
  } catch {
    return []
  }
}
