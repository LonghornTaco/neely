import type { DirEntry } from './types'

export function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0
}

/** An object with a non-empty string id, name and path (other fields are ignored). */
export function isDirEntry(v: unknown): v is DirEntry {
  if (typeof v !== 'object' || v === null) return false
  const e = v as Record<string, unknown>
  return isNonEmptyString(e.id) && isNonEmptyString(e.name) && isNonEmptyString(e.path)
}

/** Largest terminal width or height (in cells): main refuses a launch or a resize past it. */
export const MAX_TERMINAL_DIM = 1000
