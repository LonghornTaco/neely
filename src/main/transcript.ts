import path from 'node:path'
import type { ContextUsage } from '@shared/context'
import { isInside, readTail, realPathInside } from './files'

const FIRST_READ = 512 * 1024
const MAX_READ = 8 * 1024 * 1024

function isJsonl(p: string): boolean {
  return path.extname(p).toLowerCase() === '.jsonl'
}

/**
 * A transcript path is only read if it is a .jsonl file inside one of the allowed roots (the
 * agents' own data folders). The path arrives in a hook request, so it is not trusted as given.
 * This looks at the path as written; `allowedTranscriptFile` also follows links.
 */
export function isAllowedTranscriptPath(p: string, roots: string[]): boolean {
  return path.isAbsolute(p) && isJsonl(p) && roots.some((root) => isInside(p, root))
}

/**
 * The file to open for a transcript path: its real path, with links and junctions resolved, if
 * that is still a .jsonl file inside one of the allowed roots. Null otherwise, and while the
 * file does not exist yet.
 */
export async function allowedTranscriptFile(p: string, roots: string[]): Promise<string | null> {
  if (!isAllowedTranscriptPath(p, roots)) return null
  const real = await realPathInside(p, roots)
  return real && isJsonl(real) ? real : null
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
  try {
    for (let want = FIRST_READ; ; want *= 4) {
      const { buf, size } = await readTail(file, want)
      const found = find(buf.toString('utf8').split('\n'))
      if (found || buf.length >= size || want >= MAX_READ) return found
    }
  } catch {
    return null
  }
}
