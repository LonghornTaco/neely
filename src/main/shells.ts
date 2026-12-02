import fs from 'node:fs/promises'
import path from 'node:path'
import { newShellScan, scanShellLines, type ShellRecord, type ShellScan } from '@shared/shells'
import type { TranscriptEntry } from '@shared/subagents'

/** The first look at a transcript reads at most this much of its end. */
const FIRST_READ = 4 * 1024 * 1024
/** At most this much new transcript is read in one go; more than that and the rest is skipped. */
const MAX_STEP = 32 * 1024 * 1024
/** At most this much of the end of a shell's output is shown. */
const OUTPUT_READ = 32 * 1024

/** Terminal color and cursor codes, which a plain text view cannot show. */
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g

/**
 * The folders Claude Code keeps the output of background shells under: `claude` in the temp
 * folder on Windows, `/tmp/claude-<user id>` on macOS and Linux. Output is only read from these.
 */
export function shellOutputRoots(tmp: string, platform: NodeJS.Platform, uid: number): string[] {
  const inTemp = path.join(tmp, 'claude')
  return platform === 'win32' ? [inTemp] : [inTemp, `/tmp/claude-${uid}`, '/tmp/claude']
}

/** Where reading a transcript for shells has got to. */
export interface ShellTail {
  file: string
  /** Bytes of the file already read. */
  offset: number
  /** The start of a line whose end had not been written yet. */
  carry: Buffer
  scan: ShellScan
}

/**
 * Reads what was added to a transcript since `prev` and returns the updated state. Read-only.
 * The first call (or a different or shortened file) starts from the end of the file: shells
 * older than `since` are ignored anyway. A file that cannot be read leaves the state as it was.
 */
export async function readShells(
  file: string,
  prev: ShellTail | undefined,
  since: number,
  now: number
): Promise<ShellTail> {
  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(file, 'r')
    const { size } = await handle.stat()
    const fresh = !prev || prev.file !== file || size < prev.offset
    let tail: ShellTail = fresh
      ? {
          file,
          offset: Math.max(0, size - FIRST_READ),
          carry: Buffer.alloc(0),
          scan: newShellScan()
        }
      : prev
    // a read that starts mid-file starts mid-line
    let midLine = fresh && tail.offset > 0
    if (size - tail.offset > MAX_STEP) {
      tail = { ...tail, offset: size - MAX_STEP, carry: Buffer.alloc(0) }
      midLine = true
    }
    const length = size - tail.offset
    if (length === 0) return tail
    const buf = Buffer.alloc(length)
    await handle.read(buf, 0, length, tail.offset)
    const all = Buffer.concat([tail.carry, buf])
    const lastBreak = all.lastIndexOf(0x0a)
    const lines = lastBreak < 0 ? [] : all.subarray(0, lastBreak).toString('utf8').split('\n')
    if (midLine) lines.shift()
    scanShellLines(tail.scan, lines, since, now)
    return { ...tail, offset: size, carry: Buffer.from(all.subarray(lastBreak + 1)) }
  } catch {
    return prev ?? { file, offset: 0, carry: Buffer.alloc(0), scan: newShellScan() }
  } finally {
    await handle?.close()
  }
}

/**
 * A shell's output file is only read if it is `<id>.output` in a `tasks` folder under one of
 * the allowed roots (Claude Code's temp folder). The path comes from a transcript, so it is not
 * trusted as given. Links and short names are resolved before comparing.
 */
export async function allowedOutputFile(
  shell: ShellRecord,
  roots: string[]
): Promise<string | null> {
  const file = shell.outputFile
  if (!file || !path.isAbsolute(file)) return null
  if (path.basename(file) !== `${shell.id}.output`) return null
  try {
    const real = (await fs.realpath(file)).toLowerCase()
    if (path.basename(path.dirname(real)) !== 'tasks') return null
    for (const root of roots) {
      const base = (await fs.realpath(root).catch(() => '')).toLowerCase()
      if (base && real.startsWith(base.endsWith(path.sep) ? base : base + path.sep)) return real
    }
  } catch {
    // no such file (yet)
  }
  return null
}

/** The read-only view of a shell: the command, then the end of what it has printed. */
export async function readShellOutput(
  shell: ShellRecord,
  roots: string[]
): Promise<TranscriptEntry[]> {
  const entries: TranscriptEntry[] = []
  if (shell.command) entries.push({ kind: 'bash', text: shell.command })
  const file = await allowedOutputFile(shell, roots)
  if (!file) return entries
  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(file, 'r')
    const { size } = await handle.stat()
    const length = Math.min(size, OUTPUT_READ)
    const buf = Buffer.alloc(length)
    await handle.read(buf, 0, length, size - length)
    let text = buf.toString('utf8')
    // a read that starts mid-file starts mid-line
    if (length < size) text = `...\n${text.slice(text.indexOf('\n') + 1)}`
    text = text.replace(ANSI, '').replace(/\r\n/g, '\n').trimEnd()
    if (text) entries.push({ kind: 'out', text })
  } catch {
    // unreadable: the command alone is shown
  } finally {
    await handle?.close()
  }
  return entries
}
