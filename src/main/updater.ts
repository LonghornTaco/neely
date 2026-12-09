import type { UpdateResult, UpdateState } from '@shared/types'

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
  on(event: 'checking-for-update' | 'update-not-available', cb: () => void): unknown
  on(
    event: 'update-available' | 'update-downloaded',
    cb: (info: { version: string }) => void
  ): unknown
  on(event: 'download-progress', cb: (progress: { percent: number }) => void): unknown
  on(event: 'error', cb: (err: Error) => void): unknown
}

export interface UpdaterDeps {
  updater: UpdaterLike
  /** The "install updates automatically" setting, read each time. */
  enabled(): boolean
  /** A new version has been downloaded and will be installed when the app quits. */
  onReady(version: string): void
  /** The state or the result changed: show it (the Updates dialog, the menus). */
  onChange(): void
  log(message: string): void
  setTimeout(cb: () => void, ms: number): unknown
  setInterval(cb: () => void, ms: number): unknown
}

export interface Updates {
  /** The check made on a timer: only with the setting on. */
  check(): Promise<void>
  /** The check the user asked for ("Check for Updates"): made even with the setting off. */
  checkNow(): Promise<void>
  state(): UpdateState
  /** How the last check the user asked for ended; null while one is under way or found a version. */
  result(): UpdateResult | null
}

/**
 * Keeps the app up to date without ever interrupting a session: it looks for a new version a
 * moment after the start and every few hours, downloads it in the background, and leaves the
 * install to the next quit, or to "Restart to Update". Nothing restarts by itself, because a
 * restart ends every open session. With the setting off it does not look on its own and a
 * version already downloaded is not installed on quit; a check the user asks for is still made.
 * A check that fails (offline, no release yet) is logged, and kept as the result when the user
 * asked for it.
 */
export function startUpdater(deps: UpdaterDeps): Updates {
  const { updater } = deps
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = deps.enabled()
  let state: UpdateState = { kind: 'idle' }
  let result: UpdateResult | null = null
  // A check the user asked for, whose outcome is not known yet.
  let manual = false
  let announced = ''

  const setState = (next: UpdateState): void => {
    state = next
    deps.onChange()
  }
  const finishManual = (outcome: UpdateResult): void => {
    if (!manual) return
    manual = false
    result = outcome
    deps.onChange()
  }

  // A version that is ready stays on offer through later checks, unless a newer one comes.
  updater.on('checking-for-update', () => {
    if (state.kind !== 'ready') setState({ kind: 'checking' })
  })
  updater.on('update-available', (info) => {
    if (state.kind === 'ready' && state.version === info.version) return
    setState({ kind: 'downloading', version: info.version, percent: 0 })
  })
  updater.on('download-progress', (progress) => {
    if (state.kind !== 'downloading') return
    const percent = Math.max(0, Math.min(100, Math.floor(progress.percent)))
    if (percent !== state.percent) setState({ ...state, percent })
  })
  updater.on('update-not-available', () => {
    if (state.kind !== 'ready') setState({ kind: 'idle' })
    finishManual({ kind: 'up-to-date' })
  })
  updater.on('update-downloaded', (info) => {
    const asked = manual
    manual = false
    setState({ kind: 'ready', version: info.version })
    if ((!deps.enabled() && !asked) || info.version === announced) return
    announced = info.version
    deps.onReady(info.version)
  })
  // Without a listener electron-updater's errors would be unhandled 'error' events.
  updater.on('error', (err) => {
    deps.log(`update: ${err.message}`)
    if (state.kind !== 'ready') setState({ kind: 'idle' })
    finishManual({ kind: 'failed', message: err.message })
  })

  const run = async (): Promise<void> => {
    try {
      await updater.checkForUpdates()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      deps.log(`update check failed: ${message}`)
      if (state.kind !== 'ready') setState({ kind: 'idle' })
      finishManual({ kind: 'failed', message })
    }
  }
  const check = async (): Promise<void> => {
    const on = deps.enabled()
    updater.autoInstallOnAppQuit = on
    if (!on) return
    await run()
  }
  const checkNow = async (): Promise<void> => {
    // Already under way, or a version is ready and the restart is what is on offer.
    if (state.kind !== 'idle') return
    updater.autoInstallOnAppQuit = deps.enabled()
    manual = true
    result = null
    setState({ kind: 'checking' })
    await run()
  }
  deps.setTimeout(() => void check(), FIRST_CHECK_MS)
  deps.setInterval(() => void check(), CHECK_EVERY_MS)
  return { check, checkNow, state: () => state, result: () => result }
}

/**
 * The updates item in the tray menu (and the app menu on macOS). Every state opens the Updates
 * dialog, except a version that is ready: that item restarts to install it.
 */
export function updateMenuLabel(state: UpdateState): string {
  switch (state.kind) {
    case 'idle':
      return 'Check for Updates...'
    case 'checking':
      return 'Checking for Updates...'
    case 'downloading':
      return `Downloading ${state.version}...`
    case 'ready':
      return `Restart to Update to ${state.version}`
  }
}
