import fs from 'fs'
import path from 'path'
import type { DirEntry, LaunchMode } from '@shared/types'
import { isDirEntry, isNonEmptyString } from '@shared/validate'

export function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0
}

/** Largest terminal width or height (in cells) the renderer may ask for. */
export const MAX_TERMINAL_DIM = 1000

/** A terminal column or row count: an integer from 1 to MAX_TERMINAL_DIM. */
export function isTerminalDim(v: unknown): v is number {
  return isPositiveInt(v) && v <= MAX_TERMINAL_DIM
}

export function isLaunchMode(v: unknown): v is LaunchMode {
  return v === 'new' || v === 'continue' || v === 'resume'
}

export function isDirEntryList(v: unknown): v is DirEntry[] {
  return Array.isArray(v) && v.every(isDirEntry)
}

/** More sessions than anyone opens; a longer list is not a tile order. */
const MAX_SESSIONS = 500

export function isSessionIdList(v: unknown): v is string[] {
  return Array.isArray(v) && v.length <= MAX_SESSIONS && v.every(isNonEmptyString)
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

/**
 * True when a message came from the top frame of the app's own window. Nothing else has a
 * reason to talk to main: a frame inside the page, or another window, is not the app.
 */
export function isFromWindow(
  e: { senderFrame: unknown },
  win: { isDestroyed(): boolean; webContents: { mainFrame: unknown } } | null
): boolean {
  return (
    !!win && !win.isDestroyed() && !!e.senderFrame && e.senderFrame === win.webContents.mainFrame
  )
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
