import fs from 'fs'
import path from 'path'
import type { DirEntry } from '@shared/types'
import { isDirEntry } from '@shared/validate'

const FILE = 'config.json'

export function loadDirs(configDir: string): DirEntry[] {
  const file = path.join(configDir, FILE)
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    // Only a missing file means "no config yet". Any other read error must not look like an
    // empty list, or the next save would overwrite a file that is merely unreadable right now.
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
  try {
    const parsed: unknown = JSON.parse(text)
    const dirs = (parsed as { directories?: unknown } | null)?.directories
    if (!Array.isArray(dirs)) throw new Error('bad shape')
    return dirs.filter(isDirEntry).map(({ id, name, path }) => ({ id, name, path }))
  } catch {
    try {
      fs.renameSync(file, file + '.bad')
    } catch {
      // best effort: still fall back to an empty list
    }
    return []
  }
}

export function saveDirs(configDir: string, dirs: DirEntry[]): void {
  fs.mkdirSync(configDir, { recursive: true })
  const file = path.join(configDir, FILE)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, directories: dirs }, null, 2))
  fs.renameSync(tmp, file)
}
