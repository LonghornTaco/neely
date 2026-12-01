import fs from 'fs'
import path from 'path'
import type { DirEntry, LaunchMode } from '@shared/types'

export function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0
}

export function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0
}

export function isLaunchMode(v: unknown): v is LaunchMode {
  return v === 'new' || v === 'continue' || v === 'resume'
}

export function isDirEntryList(v: unknown): v is DirEntry[] {
  return (
    Array.isArray(v) &&
    v.every(
      (e) =>
        typeof e === 'object' &&
        e !== null &&
        isNonEmptyString((e as DirEntry).id) &&
        isNonEmptyString((e as DirEntry).name) &&
        isNonEmptyString((e as DirEntry).path)
    )
  )
}

/** Only http and https URLs may be opened in the user's browser. */
export function isAllowedExternalUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false
  try {
    const p = new URL(v).protocol
    return p === 'http:' || p === 'https:'
  } catch {
    return false
  }
}

function isFileOnDisk(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

/** True if `exe` exists as a file in any directory of the given PATH value. */
export function existsOnPath(
  exe: string,
  pathVar: string | undefined,
  isFile: (p: string) => boolean = isFileOnDisk
): boolean {
  if (!pathVar) return false
  return pathVar
    .split(path.delimiter)
    .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter((d) => d.length > 0)
    .some((d) => isFile(path.join(d, exe)))
}

/** process.env with undefined values dropped. */
export function definedEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) if (v !== undefined) out[k] = v
  return out
}
