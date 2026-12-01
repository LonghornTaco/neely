import fs from 'fs'
import path from 'path'
import type { DirEntry } from '@shared/types'

const FILE = 'config.json'

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0
}

function isDirEntry(v: unknown): v is DirEntry {
  if (typeof v !== 'object' || v === null) return false
  const e = v as Record<string, unknown>
  return isNonEmptyString(e.id) && isNonEmptyString(e.name) && isNonEmptyString(e.path)
}

export function loadDirs(configDir: string): DirEntry[] {
  const file = path.join(configDir, FILE)
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return []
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
