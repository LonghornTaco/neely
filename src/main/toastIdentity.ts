import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { rasterizeIcon, ICON_NEUTRAL } from '@shared/appIcon'
import { encodePng } from './png'

const ICON_SIZE = 64

/** The `reg.exe` calls that give an app id its name and icon on Windows notifications. */
export function toastIdentityCommands(appId: string, name: string, iconFile: string): string[][] {
  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${appId}`
  return [
    ['add', key, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', name, '/f'],
    ['add', key, '/v', 'IconUri', '/t', 'REG_SZ', '/d', iconFile, '/f']
  ]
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
