import {
  app,
  shell,
  BrowserWindow,
  dialog,
  Menu,
  Notification,
  Tray,
  net,
  session,
  type MenuItemConstructorOptions
} from 'electron'
import { homedir, tmpdir, userInfo } from 'node:os'
import { execFile, execFileSync } from 'child_process'
import { autoUpdater } from 'electron-updater'
import { randomBytes } from 'crypto'
import fs from 'fs'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { APP_ID, APP_NAME, LEGACY_APP_ID } from '@shared/appName'
import { IPC } from '@shared/types'
import { overallStatus } from '@shared/statusColors'
import type { SwitchSetting } from '@shared/settings'
import type { OpenRequest, ShutdownProgress, Status, UpdateView } from '@shared/types'
import { mergeUsage, sameUsage, type AccountUsage } from '@shared/usage'
import { statusIcon } from './appIcons'
import { createClaudeAdapter, curlCanRelay, readUserStatusLine } from './adapters/claude'
import { createCodexAdapter } from './adapters/codex'
import { createModelUsagePoller, readClaudeCredentials, storedCredentials } from './claudeUsage'
import { createPlainAdapters } from './adapters/plain'
import { cliSessions, cliStateFile, openRequestOf } from './cliProtocol'
import { startCliServer } from './cliServer'
import { confirmBusy, registerConfirmReplies } from './dialogs'
import { dialectFor, type ShellDialect } from './dialect'
import { loginShellPath } from './loginEnv'
import { loadSettings, saveSavedSessions } from './config'
import { readGitInfo } from './git'
import { Notifier, type Notice } from './notifier'
import { startHookServer } from './hookServer'
import { registerIpc, sendToRenderer } from './ipc'
import { existsOnPath, isAllowedExternalUrl } from './ipcValidation'
import { createPtyFactory, killProcessTree } from './pty'
import { SessionManager } from './sessionManager'
import { allowedTranscriptFile, readLatestContext } from './transcript'
import { realPathInside } from './files'
import { NO_VIEW } from '@shared/subagents'
import { createTranscriptReader, listSubagents } from './subagents'
import { readShellOutput, readShells, shellOutputRoots } from './shells'
import { isDevToolsToggle } from './shortcuts'
import { settleWithin, shutdownTimeoutMs } from './shutdown'
import { sessionBaseEnv } from './sessionEnv'
import { resolveShell } from './shell'
import { forgetToastIdentity, registerToastIdentity } from './toastIdentity'
import { LEGACY_DATA_DIR, migrateUserData } from './migrate'
import { isDeveloperIdSigned, startUpdater, updateMenuLabel, type Updates } from './updater'
import { hidesOnClose, quitWarning, trayTooltip, type QuitWarning } from './trayState'

const IS_MAC = process.platform === 'darwin'

let mainWindow: BrowserWindow | null = null
let manager: SessionManager | null = null
let hookServer: { close(): Promise<void> } | null = null
let cliServer: { close(): Promise<void> } | null = null
/** Sessions the `neely` command asked for, until the renderer takes them (IPC.cliTake). */
const pendingOpens: OpenRequest[] = []
let tickTimer: ReturnType<typeof setInterval> | null = null
let shuttingDown = false
/** Ending the sessions before the app exits: not begun, under way, or finished. */
let shutdown: 'no' | 'running' | 'done' = 'no'
/** True while the quit confirmation is on screen, so repeated close clicks do not stack. */
let quitAsking = false
/** Notifications on screen, kept so their click handlers stay alive until they are dismissed. */
const openNotices = new Set<Notification>()
let tray: Tray | null = null
/**
 * The Claude account's rate limits: the windows as the sessions' status lines last reported
 * them, and the per-model weekly limits as the account last stated them.
 */
let accountUsage: AccountUsage | null = null

/** Lays newer figures over the known ones and tells the window when something changed. */
function updateUsage(newer: AccountUsage): void {
  const next = mergeUsage(accountUsage, newer)
  if (sameUsage(accountUsage, next)) return
  accountUsage = next
  sendToRenderer(mainWindow, IPC.usage, next)
}
/** The "still running in the tray" note is shown once per run. */
let trayHintShown = false
/** The updater, when this copy updates itself (installed, and signed on macOS). */
let updates: Updates | null = null
/** "Restart to Update" was chosen: install the downloaded version once the sessions are ended. */
let installAfterQuit = false
/** How long Restart to Update waits for the updater to quit the app before quitting anyway. */
const INSTALL_WAIT_MS = 2 * 60_000

/** Brings the window back from the tray, the taskbar or behind other windows. */
function showWindow(): BrowserWindow | null {
  const win = mainWindow
  if (!win || win.isDestroyed()) return null
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  return win
}

/** Queues the session a command line asks for, if it asks for one, and tells the renderer. */
function takeOpenRequest(argv: readonly string[]): void {
  const req = openRequestOf(argv)
  if (!req) return
  pendingOpens.push(req)
  sendToRenderer(mainWindow, IPC.cliOpen)
}

/** Shows a notification and keeps it alive until it is dismissed or clicked. */
function notify(
  options: { title: string; body: string; silent: boolean },
  onClick: () => void
): void {
  if (!Notification.isSupported()) return
  const n = new Notification(options)
  openNotices.add(n)
  const forget = (): void => {
    openNotices.delete(n)
  }
  n.on('close', forget)
  n.on('failed', forget)
  n.on('click', () => {
    forget()
    onClick()
  })
  n.show()
}

/** An on/off setting as it is now; off when the settings cannot be read. */
function settingOn(key: SwitchSetting): boolean {
  try {
    return loadSettings(app.getPath('userData'))[key]
  } catch {
    return false
  }
}

/** The warning to show before quitting, or null: the setting is off, or no session is open. */
function pendingQuitWarning(): QuitWarning | null {
  return settingOn('warnBeforeClose') ? quitWarning(APP_NAME, manager?.list() ?? []) : null
}

/**
 * Asks, in the app's own dialog, before quitting ends open sessions. The window is brought
 * forward for it. Resolves true when there is nothing to warn about or the user chose to quit.
 * A restart to update asks the same, under its own title and button.
 */
async function confirmQuit(restart = false): Promise<boolean> {
  const warning = pendingQuitWarning()
  if (!warning) return true
  if (quitAsking) return false
  quitAsking = true
  try {
    const win = showWindow()
    // nothing to ask in: quitting must still be possible
    if (!win) return true
    return await confirmBusy(win, {
      title: restart ? `Restart ${APP_NAME} to update?` : warning.message,
      message: warning.detail,
      confirmLabel: restart ? 'Restart' : 'Quit'
    })
  } finally {
    quitAsking = false
  }
}

/** Quit for real (tray menu, or closing the window when it does not hide): ends every session. */
async function requestQuit(): Promise<void> {
  if (shuttingDown) return
  if (!(await confirmQuit())) return
  shuttingDown = true
  app.quit()
}

/**
 * "Restart to Update": quits the way requestQuit does (asks first, ends every session), then
 * installs the downloaded version and starts the app again (see 'before-quit').
 */
async function restartToUpdate(): Promise<void> {
  if (shuttingDown || updates?.state().kind !== 'ready') return
  if (!(await confirmQuit(true))) return
  shuttingDown = true
  installAfterQuit = true
  app.quit()
}

/** What the Updates dialog shows. */
function updateView(): UpdateView {
  return updates
    ? { supported: true, state: updates.state(), result: updates.result() }
    : { supported: false, state: { kind: 'idle' }, result: null }
}

/**
 * Brings the window forward with the Updates dialog open, and starts a check when nothing is
 * under way yet. It shows each step as it happens, so nothing has to be clicked again.
 */
function showUpdates(): void {
  const win = showWindow()
  sendToRenderer(win, IPC.updateShow)
  void updates?.checkNow()
}

/** The updates item, or nothing when this copy does not update itself. */
function updateMenuItems(): MenuItemConstructorOptions[] {
  if (!updates) return []
  const ready = updates.state().kind === 'ready'
  return [
    {
      label: updateMenuLabel(updates.state()),
      click: () => (ready ? void restartToUpdate() : showUpdates())
    }
  ]
}

/** The label the menus were last built with: the download's progress does not rebuild them. */
let menuUpdateLabel = ''

/** Tells the Updates dialog, and rebuilds the menus when their item changed. */
function updateChanged(): void {
  sendToRenderer(mainWindow, IPC.updateState, updateView())
  const label = updates ? updateMenuLabel(updates.state()) : ''
  if (label === menuUpdateLabel) return
  menuUpdateLabel = label
  if (tray && !tray.isDestroyed()) tray.setContextMenu(trayMenu())
  if (IS_MAC) Menu.setApplicationMenu(macMenu())
}

/** Base sizes of the app icon at 100% display scaling. */
const TRAY_ICON = 16
const WINDOW_ICON = 32
const DOCK_ICON = 128

/** The status color on the app's own button: the taskbar button, or the Dock icon on macOS. */
function setAppIcon(status: Status): void {
  if (IS_MAC) app.dock?.setIcon(statusIcon(status, DOCK_ICON))
  else if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.setIcon(statusIcon(status, WINDOW_ICON))
}
/** The status the tray and taskbar icons are drawn in right now. */
let iconStatus: Status = 'idle'

/** Tooltip and color of the tray icon, and the color of the taskbar or Dock icon. */
function refreshTray(): void {
  const sessions = manager?.list() ?? []
  if (tray && !tray.isDestroyed()) tray.setToolTip(trayTooltip(APP_NAME, sessions))
  const status = overallStatus(sessions)
  if (status === iconStatus) return
  iconStatus = status
  if (tray && !tray.isDestroyed()) tray.setImage(statusIcon(status, TRAY_ICON))
  setAppIcon(status)
}

/**
 * macOS has no window without a menu bar, and its Edit menu is what makes Cmd+C and Cmd+V work.
 * Only what the terminal does not need is bound: no reload, no zoom. Quit goes through the same
 * question about busy sessions as everywhere else.
 */
function macMenu(): Menu {
  return Menu.buildFromTemplate([
    {
      label: APP_NAME,
      submenu: [
        { role: 'about' },
        ...updateMenuItems(),
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: `Quit ${APP_NAME}`, accelerator: 'Command+Q', click: () => void requestQuit() }
      ]
    },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ])
}

function trayMenu(): Menu {
  const update = updateMenuItems()
  return Menu.buildFromTemplate([
    { label: `Open ${APP_NAME}`, click: () => void showWindow() },
    { type: 'separator' },
    ...(update.length ? [...update, { type: 'separator' } as const] : []),
    { label: `Quit ${APP_NAME}`, click: () => void requestQuit() }
  ])
}

function createTray(): void {
  tray = new Tray(statusIcon(iconStatus, TRAY_ICON))
  tray.setContextMenu(trayMenu())
  tray.on('click', () => void showWindow())
  refreshTray()
}

/** Shows a desktop notification; clicking it brings the window forward on that session. */
function showNotice(notice: Notice): void {
  notify({ title: notice.title, body: notice.body, silent: notice.silent }, () => {
    const win = showWindow()
    if (win) sendToRenderer(win, IPC.reveal, notice.sessionId)
  })
  // The taskbar button flashes until the window is focused again.
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mainWindow.flashFrame(true)
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0D0F13',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#090A0D', symbolColor: '#B8BFCC', height: 44 },
    // macOS: the close, minimize and zoom buttons, centered in the 44 px title bar
    trafficLightPosition: { x: 16, y: 15 },
    icon: statusIcon(iconStatus, WINDOW_ICON),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // Windows draws a taskbar button with the icon of the Start Menu shortcut that carries the
  // same app id, when there is one (Electron creates one for notifications), and ignores the
  // window's own icon. The window gets an id no shortcut has, so its status-colored icon shows.
  if (process.platform === 'win32') win.setAppDetails({ appId: `${APP_ID}.window` })

  win.on('ready-to-show', () => win.show())
  win.on('focus', () => win.flashFrame(false))

  win.on('close', (e) => {
    if (shuttingDown) return
    if (hidesOnClose(settingOn('closeToTray'), manager?.list() ?? [])) {
      // Sessions keep running; the tray icon brings the window back.
      e.preventDefault()
      win.hide()
      if (!trayHintShown) {
        trayHintShown = true
        notify(
          {
            title: `${APP_NAME} is still running`,
            body: 'Your sessions keep running. Use the tray icon to reopen or quit.',
            silent: true
          },
          () => void showWindow()
        )
      }
      return
    }
    if (!pendingQuitWarning()) return
    e.preventDefault()
    void requestQuit()
  })

  // No app shortcuts reach past the terminal: Ctrl+R, Ctrl+W and the zoom keys belong to xterm.
  // In development only, F12 toggles devtools.
  if (!app.isPackaged)
    win.webContents.on('before-input-event', (e, input) => {
      if (!isDevToolsToggle(input)) return
      e.preventDefault()
      win.webContents.toggleDevTools()
    })

  win.webContents.setWindowOpenHandler((details) => {
    if (isAllowedExternalUrl(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // The renderer is a single local page; never let it navigate away.
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

/** Whether this machine's curl can do the status line relay (see buildStatusLine). */
function curlRelays(dialect: ShellDialect): boolean {
  if (dialect.oneShell) return true
  try {
    return curlCanRelay(
      execFileSync(dialect.curl, ['--version'], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true
      })
    )
  } catch {
    return false
  }
}

async function startBackend(): Promise<void> {
  const secret = randomBytes(32).toString('hex')
  const claudeDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')
  const dialect = dialectFor(process.platform)
  const adapters = [
    createClaudeAdapter({
      dialect,
      home: homedir(),
      ...(curlRelays(dialect) ? { userStatusLine: () => readUserStatusLine(claudeDir) } : {})
    }),
    createCodexAdapter({ dialect }),
    ...createPlainAdapters()
  ]
  const modelUsage = createModelUsagePoller({
    credentials: () =>
      readClaudeCredentials(storedCredentials(process.platform, homedir()), userInfo().username),
    fetch: (url, init) => net.fetch(url, init),
    onModels: (models) => updateUsage({ models })
  })
  const server = await startHookServer({
    secret,
    onEvent: (e) => manager?.handleHook(e),
    onStatus: (id, report) => manager?.handleStatus(id, report),
    onUsage: (reported, storedSignIn, sessionId) => {
      // Every session's secret reaches the programs it runs, and outlives it in them. Only a
      // Claude Code session that is still running speaks for the account.
      if (!manager?.runs(sessionId, 'claude')) return
      // The per-model limits are asked for with the stored sign-in, so they only belong beside
      // the figures of a session that uses it. Another session's figures are shown without.
      if (storedSignIn) {
        modelUsage.poke()
        updateUsage(reported)
      } else {
        modelUsage.hide()
        updateUsage({ ...reported, models: [] })
      }
    }
  })
  hookServer = server
  const dataDir = app.getPath('userData')
  fs.mkdirSync(dataDir, { recursive: true })
  for (const adapter of adapters) adapter.prepare({ dataDir, port: server.port })

  // Transcripts are only read from the agents' own data folders: every file is opened by its
  // real path, so a link inside those folders cannot lead a read out of them.
  const transcriptRoots = adapters.flatMap((a) => a.transcriptRoots(homedir(), process.env))
  const transcriptFile = (p: string): Promise<string | null> =>
    allowedTranscriptFile(p, transcriptRoots)
  const inTranscriptRoots = (file: string): Promise<string | null> =>
    realPathInside(file, transcriptRoots)
  const readTranscript = createTranscriptReader(inTranscriptRoots)
  const notifier = new Notifier({
    now: () => Date.now(),
    settings: () => loadSettings(dataDir),
    windowFocused: () => !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused(),
    show: showNotice
  })
  manager = new SessionManager({
    ptyFactory: createPtyFactory(),
    shell: resolveShell((exe) => existsOnPath(exe, process.env.PATH)),
    adapters,
    secret,
    baseEnv: sessionBaseEnv(process.env),
    now: () => Date.now(),
    dirExists: (p) => fs.existsSync(p) && fs.statSync(p).isDirectory(),
    fileExists: (p) => fs.existsSync(p),
    killTree: killProcessTree,
    emitData: (id, data) => sendToRenderer(mainWindow, IPC.data, id, data),
    emitUpdated: (info) => {
      sendToRenderer(mainWindow, IPC.updated, info)
      notifier.update(info)
      refreshTray()
    },
    emitRemoved: (id) => {
      sendToRenderer(mainWindow, IPC.removed, id)
      notifier.remove(id)
      refreshTray()
    },
    readContext: async (p, adapter) => {
      const file = await transcriptFile(p)
      return file ? readLatestContext(file, adapter.latestContext) : null
    },
    listSubagents: async (p, since) => {
      const file = await transcriptFile(p)
      return file ? listSubagents(file, since, inTranscriptRoots) : []
    },
    readSubagentTranscript: async (p, agentId) => {
      const file = await transcriptFile(p)
      return file ? readTranscript(file, agentId) : NO_VIEW
    },
    readShells: async (p, prev, since) => {
      const file = await transcriptFile(p)
      if (!file) throw new Error('transcript outside the allowed folders')
      return readShells(file, prev, since, Date.now())
    },
    readShellOutput: (shell) =>
      readShellOutput(shell, shellOutputRoots(tmpdir(), process.platform, userInfo().uid)),
    readGit: readGitInfo,
    onSavedChanged: (sessions) => saveSavedSessions(dataDir, sessions)
  })
  tickTimer = setInterval(() => manager?.tick(), 1000)

  registerIpc({
    manager,
    configDir: dataDir,
    getWindow: () => mainWindow,
    getUsage: () => accountUsage,
    takeOpens: () => pendingOpens.splice(0),
    getUpdate: () => updateView(),
    checkUpdate: () => void updates?.checkNow(),
    restartToUpdate: () => void restartToUpdate()
  })

  // `neely status` and `neely focus`. Without it the app works as before; the command says it
  // cannot reach the app.
  try {
    cliServer = await startCliServer({
      token: randomBytes(32).toString('hex'),
      stateFile: cliStateFile(process.platform, process.env, homedir()),
      platform: process.platform,
      sessions: () => cliSessions(manager?.list() ?? [], Date.now()),
      focus: (number) => {
        const session = manager?.list()[number - 1]
        const win = showWindow()
        if (win && session) sendToRenderer(win, IPC.reveal, session.id)
      }
    })
  } catch (err) {
    console.error('the command line server did not start', err)
  }
  registerConfirmReplies(() => mainWindow)
}

// One copy at a time: with the window hidden in the tray, starting the app again shows it. A
// folder given to `neely` reaches the running copy this way too.
if (!app.requestSingleInstanceLock()) app.quit()
else takeOpenRequest(process.argv)
app.on('second-instance', (_e, argv) => {
  showWindow()
  takeOpenRequest(argv)
})

app.whenReady().then(async () => {
  if (!app.hasSingleInstanceLock()) return
  // Not electronApp.setAppUserModelId: from source it uses the path of electron.exe as the id,
  // and notifications are then titled "Electron".
  app.setAppUserModelId(APP_ID)
  // The app had another name once: bring the settings along and drop what was registered for it.
  migrateUserData(join(app.getPath('appData'), LEGACY_DATA_DIR), app.getPath('userData'))
  forgetToastIdentity(LEGACY_APP_ID)
  registerToastIdentity(APP_ID, APP_NAME, app.getPath('userData'))
  // The default menu binds Ctrl+R (reload), Ctrl+W (close) and zoom keys; the terminal needs them.
  Menu.setApplicationMenu(IS_MAC ? macMenu() : null)
  // Started from the Finder or the Dock, the app does not have the PATH of the user's terminal.
  if (process.platform !== 'win32') {
    const loginPath = loginShellPath(process.env.SHELL || '/bin/zsh')
    if (loginPath) process.env.PATH = loginPath
  }

  // The page asks for nothing but to write the clipboard (copying a selection): camera,
  // microphone, location and the rest are refused.
  const allowed = (permission: string): boolean => permission === 'clipboard-sanitized-write'
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) =>
    done(allowed(permission))
  )
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed(permission))

  try {
    await startBackend()
  } catch (err) {
    // No window yet: without this the app would keep running with nothing on screen.
    console.error('startup failed', err)
    dialog.showErrorBox(
      `${APP_NAME} could not start`,
      err instanceof Error ? err.message : String(err)
    )
    app.quit()
    return
  }
  mainWindow = createWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  createTray()
  // The Dock shows Electron's icon until told otherwise; the window already has its own.
  if (IS_MAC) setAppIcon(iconStatus)
  // Updates: the installed app only (from source there is nothing to update). On macOS only
  // an app signed for distribution can update itself, so a local build does not look.
  const startUpdates = (): void => {
    updates = startUpdater({
      updater: autoUpdater,
      enabled: () => settingOn('autoUpdate'),
      onReady: (version) =>
        notify(
          {
            title: `${APP_NAME} ${version} is ready`,
            body: 'It will be installed the next time you quit, or click here to install it now. Your sessions keep running until then.',
            silent: true
          },
          () => showUpdates()
        ),
      onChange: () => updateChanged(),
      log: (message) => console.error(message),
      setTimeout,
      setInterval
    })
    updateChanged()
  }
  if (app.isPackaged && process.platform === 'win32') startUpdates()
  else if (app.isPackaged && IS_MAC)
    // codesign describes the signature on stderr
    execFile('codesign', ['-dvv', app.getPath('exe')], { timeout: 5000 }, (_err, _out, stderr) => {
      if (isDeveloperIdSigned(String(stderr))) startUpdates()
    })
})

// The window only closes for real when the app is to quit (otherwise it hides, see 'close'),
// on macOS too: without its window nothing would show the sessions that are still running.
app.on('window-all-closed', () => app.quit())

// macOS: clicking the Dock icon brings back a window that was hidden to the menu bar.
app.on('activate', () => void showWindow())

// Stop the tick, end every session and close the hook server before the app exits.
app.on('before-quit', (e) => {
  // A quit that did not come through requestQuit (the Dock's Quit on macOS, for one) has not
  // asked yet: ask now, and quit again if the answer is yes.
  if (!shuttingDown && pendingQuitWarning()) {
    e.preventDefault()
    void requestQuit()
    return
  }
  if (shutdown === 'done') return
  e.preventDefault()
  // Asked to quit again while the sessions are still being ended (closing the window does
  // that): the quit under way finishes first.
  if (shutdown === 'running') return
  shutdown = 'running'
  shuttingDown = true
  if (tickTimer) clearInterval(tickTimer)
  tickTimer = null
  const m = manager
  const server = hookServer
  const cli = cliServer
  manager = null
  hookServer = null
  cliServer = null
  const timeoutMs = shutdownTimeoutMs(m?.list().length ?? 0)
  const win = mainWindow
  const closing = (async () => {
    try {
      await m?.closeAll((closed, total) =>
        sendToRenderer(win, IPC.shutdown, { closed, total } satisfies ShutdownProgress)
      )
      await server?.close()
      await cli?.close()
    } catch (err) {
      console.error('shutdown failed', err)
    }
  })()
  // Quit even if a session or the server never finishes closing.
  void settleWithin(closing, timeoutMs).then((inTime) => {
    if (!inTime) console.error(`shutdown did not finish within ${timeoutMs} ms; quitting`)
    shutdown = 'done'
    // Restart to Update: the updater quits the app itself and starts the new version. On Windows
    // that is at once (the installer runs silently). On macOS Squirrel.Mac may first have to
    // prepare the downloaded version, which takes a few seconds: quitting before that would
    // leave the update uninstalled and the app closed. So the app quits by itself only when the
    // install fails, or as a last resort when nothing has happened after INSTALL_WAIT_MS.
    if (installAfterQuit) {
      autoUpdater.once('error', () => app.quit())
      setTimeout(() => app.quit(), INSTALL_WAIT_MS)
      autoUpdater.quitAndInstall(true, true)
    } else app.quit()
  })
})
