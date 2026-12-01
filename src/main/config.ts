import fs from 'fs'
import path from 'path'
import type { DirEntry } from '@shared/types'
import { isDirEntry } from '@shared/validate'
import {
  normalizeSavedSessions,
  normalizeSettings,
  type SavedSession,
  type Settings
} from '@shared/settings'

const FILE = 'config.json'
const SESSIONS_FILE = 'sessions.json'

interface Config {
  directories: DirEntry[]
  settings: Settings
}

/** Writes JSON through a temp file, so a crash never leaves a half-written file behind. */
function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2))
  fs.renameSync(tmp, file)
}

function readConfig(configDir: string): Config {
  const file = path.join(configDir, FILE)
  const empty: Config = { directories: [], settings: normalizeSettings(undefined) }
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    // Only a missing file means "no config yet". Any other read error must not look like an
    // empty config, or the next save would overwrite a file that is merely unreadable right now.
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return empty
    throw err
  }
  try {
    const parsed = JSON.parse(text) as { directories?: unknown; settings?: unknown } | null
    const dirs = parsed?.directories
    if (!Array.isArray(dirs)) throw new Error('bad shape')
    return {
      directories: dirs.filter(isDirEntry).map(({ id, name, path }) => ({ id, name, path })),
      settings: normalizeSettings(parsed?.settings)
    }
  } catch {
    try {
      fs.renameSync(file, file + '.bad')
    } catch {
      // best effort: still fall back to an empty config
    }
    return empty
  }
}

function writeConfig(configDir: string, config: Config): void {
  writeJson(path.join(configDir, FILE), { version: 1, ...config })
}

export function loadDirs(configDir: string): DirEntry[] {
  return readConfig(configDir).directories
}

/** Replaces the directory list; the settings in the file are kept. */
export function saveDirs(configDir: string, dirs: DirEntry[]): void {
  writeConfig(configDir, { ...readConfig(configDir), directories: dirs })
}

export function loadSettings(configDir: string): Settings {
  return readConfig(configDir).settings
}

/** Replaces the settings; the directory list in the file is kept. */
export function saveSettings(configDir: string, settings: Settings): void {
  writeConfig(configDir, { ...readConfig(configDir), settings })
}

/** The sessions that were open when the list was last saved; empty if missing or unreadable. */
export function loadSavedSessions(configDir: string): SavedSession[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(configDir, SESSIONS_FILE), 'utf8')) as {
      sessions?: unknown
    } | null
    return normalizeSavedSessions(parsed?.sessions)
  } catch {
    return []
  }
}

export function saveSavedSessions(configDir: string, sessions: SavedSession[]): void {
  writeJson(path.join(configDir, SESSIONS_FILE), { version: 1, sessions })
}
