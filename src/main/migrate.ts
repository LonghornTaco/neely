import fs from 'node:fs'
import path from 'node:path'

/** The app's data folder was named after this before the app was renamed. */
export const LEGACY_DATA_DIR = 'agent-manager'
/** The files worth bringing along: the folder list with the settings, and the open sessions. */
const FILES = ['config.json', 'sessions.json']

/**
 * Brings the user's settings over from the data folder of the old name, once: only when the new
 * folder has no config yet. The old folder is left as it is. Returns the names of the files
 * copied. Best effort: a file that cannot be copied is skipped.
 */
export function migrateUserData(oldDir: string, newDir: string): string[] {
  const copied: string[] = []
  if (path.resolve(oldDir) === path.resolve(newDir)) return copied
  if (fs.existsSync(path.join(newDir, FILES[0]))) return copied
  for (const name of FILES) {
    try {
      fs.mkdirSync(newDir, { recursive: true })
      fs.copyFileSync(path.join(oldDir, name), path.join(newDir, name), fs.constants.COPYFILE_EXCL)
      copied.push(name)
    } catch {
      // nothing to bring along, or it is already there
    }
  }
  return copied
}
