import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { rasterizeIcon, ICON_NEUTRAL } from '@shared/appIcon'
import { encodePng } from './png'

const ICON_SIZE = 64

/** Where Windows keeps the name and icon of an app id, for the current user. */
function toastKey(appId: string): string {
  return `HKCU\\Software\\Classes\\AppUserModelId\\${appId}`
}

/** The `reg.exe` calls that give an app id its name and icon on Windows notifications. */
export function toastIdentityCommands(appId: string, name: string, iconFile: string): string[][] {
  const key = toastKey(appId)
  return [
    ['add', key, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', name, '/f'],
    ['add', key, '/v', 'IconUri', '/t', 'REG_SZ', '/d', iconFile, '/f']
  ]
}

/** Removes what `registerToastIdentity` registered for an app id that is no longer used. */
export function forgetToastIdentity(appId: string): void {
  if (process.platform !== 'win32') return
  execFile(
    'reg.exe',
    ['delete', toastKey(appId), '/f'],
    { windowsHide: true, timeout: 5000 },
    () => {} // not there: nothing to remove
  )
}

/**
 * Windows titles a notification with the name of the Start Menu shortcut that carries the app
 * id; without one (running from source) it says "Electron". Registering the app id for the
 * current user names it either way. Best effort: a failure leaves the old title.
 */
export function registerToastIdentity(appId: string, name: string, dataDir: string): void {
  if (process.platform !== 'win32') return
  try {
    const iconFile = path.join(dataDir, 'toast-icon.png')
    fs.writeFileSync(
      iconFile,
      encodePng(rasterizeIcon(ICON_SIZE, ICON_NEUTRAL), ICON_SIZE, ICON_SIZE)
    )
    for (const args of toastIdentityCommands(appId, name, iconFile))
      execFile('reg.exe', args, { windowsHide: true, timeout: 5000 }, () => {})
  } catch {
    // the notification keeps its default title
  }
}
