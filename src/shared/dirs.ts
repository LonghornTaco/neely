import type { DirEntry } from './types'

const TRAILING_SEPARATORS = /[\\/]+$/
const SEPARATOR = /[\\/]/

/** Last path segment, ignoring trailing slashes or backslashes; the path itself if none. */
export function defaultDirName(path: string): string {
  const trimmed = path.trim().replace(TRAILING_SEPARATORS, '')
  const last = trimmed.split(SEPARATOR).pop() ?? ''
  return last || path.trim()
}

/** Comparison key: case-insensitive, one separator style, no trailing separator. */
function pathKey(path: string): string {
  return path.trim().replace(/\//g, '\\').replace(TRAILING_SEPARATORS, '').toLowerCase()
}

export function hasDirPath(dirs: DirEntry[], path: string): boolean {
  const key = pathKey(path)
  return dirs.some((d) => pathKey(d.path) === key)
}

/** Appends a directory named after its folder; returns the same array when already listed. */
export function addDir(dirs: DirEntry[], path: string, id: string): DirEntry[] {
  if (hasDirPath(dirs, path)) return dirs
  return [...dirs, { id, name: defaultDirName(path), path }]
}

/** Renames to the trimmed name; returns the same array when the name is empty or unchanged. */
export function renameDir(dirs: DirEntry[], id: string, name: string): DirEntry[] {
  const next = name.trim()
  if (!next) return dirs
  const cur = dirs.find((d) => d.id === id)
  if (!cur || cur.name === next) return dirs
  return dirs.map((d) => (d.id === id ? { ...d, name: next } : d))
}

export function removeDir(dirs: DirEntry[], id: string): DirEntry[] {
  return dirs.some((d) => d.id === id) ? dirs.filter((d) => d.id !== id) : dirs
}
