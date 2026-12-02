import fs from 'node:fs/promises'
import path from 'node:path'
import type { ContextUsage } from '@shared/context'

const FIRST_READ = 512 * 1024
const MAX_READ = 8 * 1024 * 1024

/**
 * A transcript path is only read if it is a .jsonl file inside one of the allowed roots (the
 * agents' own data folders). The path arrives in a hook request, so it is not trusted as given.
 */
export function isAllowedTranscriptPath(p: string, roots: string[]): boolean {
  if (!path.isAbsolute(p) || path.extname(p).toLowerCase() !== '.jsonl') return false
  const target = path.resolve(p).toLowerCase()
  return roots.some((root) => {
    const base = path.resolve(root).toLowerCase()
    return target.startsWith(base.endsWith(path.sep) ? base : base + path.sep)
  })
}

/**
 * Reads the end of a transcript and returns the latest context usage `find` sees in it, or null if the
 * file has none (or cannot be read). Read-only. Reads more of the tail if the first chunk holds
 * no reply, since single transcript lines can be very large.
 */
export async function readLatestContext(
  file: string,
  find: (lines: string[]) => ContextUsage | null
): Promise<ContextUsage | null> {
  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(file, 'r')
    const { size } = await handle.stat()
    for (let want = FIRST_READ; ; want *= 4) {
      const length = Math.min(size, want)
      const buf = Buffer.alloc(length)
      await handle.read(buf, 0, length, size - length)
      const found = find(buf.toString('utf8').split('\n'))
      if (found || length >= size || want >= MAX_READ) return found
    }
  } catch {
    return null
  } finally {
    await handle?.close()
  }
}
