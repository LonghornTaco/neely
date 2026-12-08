import fs from 'node:fs/promises'
import path from 'node:path'

/** File names compare without case on Windows and macOS, and with it everywhere else. */
const FOLD_CASE = process.platform === 'win32' || process.platform === 'darwin'

function fold(p: string): string {
  return FOLD_CASE ? p.toLowerCase() : p
}

/** True when `target` lies below the folder `root`. Compares the paths as written: no links are resolved. */
export function isInside(target: string, root: string): boolean {
  const base = fold(path.resolve(root))
  return fold(path.resolve(target)).startsWith(base.endsWith(path.sep) ? base : base + path.sep)
}

/**
 * The real path of `file`, with links, junctions and short names resolved, if that lies below
 * one of `roots` (resolved the same way). Null if it does not, or if the file does not exist.
 * Open the path this returns, not the one that was asked about.
 */
export async function realPathInside(file: string, roots: string[]): Promise<string | null> {
  try {
    const real = await fs.realpath(file)
    for (const root of roots) {
      const base = await fs.realpath(root).catch(() => '')
      if (base && isInside(real, base)) return real
    }
  } catch {
    // no such file (yet)
  }
  return null
}

/** The last `max` bytes of a file (all of it when it is smaller), and the size of the file. */
export async function readTail(file: string, max: number): Promise<{ buf: Buffer; size: number }> {
  const handle = await fs.open(file, 'r')
  try {
    const { size } = await handle.stat()
    const length = Math.min(size, max)
    const buf = Buffer.alloc(length)
    await handle.read(buf, 0, length, size - length)
    return { buf, size }
  } finally {
    await handle.close()
  }
}
