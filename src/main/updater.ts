/** How long after the app starts the first look for an update happens. */
export const FIRST_CHECK_MS = 15_000
/** How often it looks again while the app stays open. */
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

/**
 * Whether a macOS app is signed for distribution, from what `codesign -dvv` prints about it.
 * Only such an app can update itself: macOS refuses to swap in a new version of an app that is
 * unsigned or signed for this machine only (a local build).
 */
export function isDeveloperIdSigned(codesignOutput: string): boolean {
  return /^Authority=Developer ID Application:/m.test(codesignOutput)
}

/** The part of electron-updater's `autoUpdater` that is used here. */
export interface UpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  checkForUpdates(): Promise<unknown>
  on(event: 'update-downloaded', cb: (info: { version: string }) => void): unknown
  on(event: 'error', cb: (err: Error) => void): unknown
}

export interface UpdaterDeps {
  updater: UpdaterLike
  /** The "install updates automatically" setting, read each time. */
  enabled(): boolean
  /** A new version has been downloaded and will be installed when the app quits. */
  onReady(version: string): void
  log(message: string): void
  setTimeout(cb: () => void, ms: number): unknown
  setInterval(cb: () => void, ms: number): unknown
}

/**
 * Keeps the app up to date without ever interrupting a session: it looks for a new version a
 * moment after the start and every few hours, downloads it in the background, and leaves the
 * install to the next quit. Nothing restarts by itself, because a restart ends every open
 * session. With the setting off it neither looks nor downloads, and a version already
 * downloaded is not installed. A check that fails (offline, no release yet) is only logged.
 */
export function startUpdater(deps: UpdaterDeps): { check(): Promise<void> } {
  const { updater } = deps
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = deps.enabled()
  let announced = ''
  updater.on('update-downloaded', (info) => {
    if (!deps.enabled() || info.version === announced) return
    announced = info.version
    deps.onReady(info.version)
  })
  // Without a listener electron-updater's errors would be unhandled 'error' events.
  updater.on('error', (err) => deps.log(`update: ${err.message}`))

  const check = async (): Promise<void> => {
    const on = deps.enabled()
    updater.autoInstallOnAppQuit = on
    if (!on) return
    try {
      await updater.checkForUpdates()
    } catch (err) {
      deps.log(`update check failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  deps.setTimeout(() => void check(), FIRST_CHECK_MS)
  deps.setInterval(() => void check(), CHECK_EVERY_MS)
  return { check }
}
