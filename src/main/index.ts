import { app, shell, BrowserWindow, dialog, Menu, Notification, Tray } from 'electron'
import { homedir, tmpdir } from 'node:os'
import { execFileSync } from 'child_process'
import { randomBytes } from 'crypto'
import fs from 'fs'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { APP_NAME } from '@shared/appName'
import { IPC } from '@shared/types'
import { overallStatus } from '@shared/statusColors'
import type { Status } from '@shared/types'
import { statusIcon } from './appIcons'
import { createClaudeAdapter, curlCanRelay, readUserStatusLine } from './adapters/claude'
import { createCodexAdapter } from './adapters/codex'
import { createPlainAdapters } from './adapters/plain'
import { confirmBusy, registerConfirmReplies } from './dialogs'
import { loadSettings, saveSavedSessions } from './config'
import { readGitInfo } from './git'
import { Notifier, type Notice } from './notifier'
import { startHookServer } from './hookServer'
import { registerIpc, sendToRenderer } from './ipc'
import { existsOnPath, isAllowedExternalUrl } from './ipcValidation'
import { createPtyFactory, killProcessTree } from './pty'
import { SessionManager } from './sessionManager'
import { isAllowedTranscriptPath, readLatestContext } from './transcript'
import { listSubagents, readSubagentTranscript } from './subagents'
import { readShellOutput, readShells } from './shells'
import { isDevToolsToggle } from './shortcuts'
import { settleWithin, SHUTDOWN_TIMEOUT_MS } from './shutdown'
import { sessionBaseEnv } from './sessionEnv'
import { resolveShell } from './shell'
import { registerToastIdentity } from './toastIdentity'
import { hidesOnClose, trayTooltip } from './trayState'

/** Windows app id: notifications and taskbar grouping go by it. */
const APP_ID = 'com.agentmanager'

let mainWindow: BrowserWindow | null = null
let manager: SessionManager | null = null
let hookServer: { close(): Promise<void> } | null = null
let tickTimer: ReturnType<typeof setInterval> | null = null
let shuttingDown = false
/** True while the quit confirmation is on screen, so repeated close clicks do not stack. */
let quitAsking = false
/** Notifications on screen, kept so their click handlers stay alive until they are dismissed. */
const openNotices = new Set<Notification>()
let tray: Tray | null = null
/** The "still running in the tray" note is shown once per run. */
let trayHintShown = false

/** Brings the window back from the tray, the taskbar or behind other windows. */
function showWindow(): BrowserWindow | null {
  const win = mainWindow
  if (!win || win.isDestroyed()) return null
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  return win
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

function closeToTrayEnabled(): boolean {
  try {
    return loadSettings(app.getPath('userData')).closeToTray
  } catch {
    return false
  }
}

/** Asks before ending busy sessions; resolves true when there are none or the user agrees. */
async function confirmQuit(win: BrowserWindow): Promise<boolean> {
  const m = manager
  if (!m?.hasBusy()) return true
  if (quitAsking) return false
  quitAsking = true
  const busy = m.list().filter((s) => m.isBusy(s.id)).length
  const message = `${busy} session${busy === 1 ? ' is' : 's are'} still busy. Quitting ends ${busy === 1 ? 'it' : 'them'}.`
  const quit = await confirmBusy(win, { title: `Quit ${APP_NAME}?`, message, confirmLabel: 'Quit' })
  quitAsking = false
  return quit
}

/** Quit for real (tray menu, or closing the window when it does not hide): ends every session. */
async function requestQuit(): Promise<void> {
  if (shuttingDown) return
  const win = manager?.hasBusy() ? showWindow() : mainWindow
  if (win && !win.isDestroyed() && !(await confirmQuit(win))) return
  shuttingDown = true
  app.quit()
}

/** Base sizes of the app icon at 100% display scaling. */
const TRAY_ICON = 16
const WINDOW_ICON = 32
/** The status the tray and taskbar icons are drawn in right now. */
let iconStatus: Status = 'idle'

/** Tooltip and color of the tray icon, and the color of the window (taskbar) icon. */
function refreshTray(): void {
  const sessions = manager?.list() ?? []
  if (tray && !tray.isDestroyed()) tray.setToolTip(trayTooltip(APP_NAME, sessions))
  const status = overallStatus(sessions)
  if (status === iconStatus) return
  iconStatus = status
  if (tray && !tray.isDestroyed()) tray.setImage(statusIcon(status, TRAY_ICON))
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setIcon(statusIcon(status, WINDOW_ICON))
}

function createTray(): void {
  tray = new Tray(statusIcon(iconStatus, TRAY_ICON))
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Open ${APP_NAME}`, click: () => void showWindow() },
      { type: 'separator' },
      { label: `Quit ${APP_NAME}`, click: () => void requestQuit() }
    ])
  )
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
    if (hidesOnClose(closeToTrayEnabled(), manager?.list() ?? [])) {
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
    if (!manager?.hasBusy()) return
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

/** Whether this machine's curl.exe can do the status line relay (see buildStatusLine). */
function curlRelays(): boolean {
  try {
    return curlCanRelay(
      execFileSync('curl.exe', ['--version'], {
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
  const adapters = [
    createClaudeAdapter(
      curlRelays() ? { userStatusLine: () => readUserStatusLine(claudeDir) } : {}
    ),
    createCodexAdapter(),
    ...createPlainAdapters()
  ]
  const server = await startHookServer({
    secret,
    onEvent: (e) => manager?.handleHook(e),
    onStatus: (id, report) => manager?.handleStatus(id, report)
  })
  hookServer = server
  const dataDir = app.getPath('userData')
  fs.mkdirSync(dataDir, { recursive: true })
  for (const adapter of adapters) adapter.prepare({ dataDir, port: server.port })

  // Transcripts are only read from the agents' own data folders.
  const transcriptRoots = adapters.flatMap((a) => a.transcriptRoots(homedir(), process.env))
  const transcriptAllowed = (p: string): boolean => isAllowedTranscriptPath(p, transcriptRoots)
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
    readContext: (p, adapter) =>
      transcriptAllowed(p) ? readLatestContext(p, adapter.latestContext) : Promise.resolve(null),
    listSubagents: (p, since) =>
      transcriptAllowed(p) ? listSubagents(p, since) : Promise.resolve([]),
    readSubagentTranscript: (p, agentId) =>
      transcriptAllowed(p) ? readSubagentTranscript(p, agentId) : Promise.resolve([]),
    readShells: (p, prev, since) =>
      transcriptAllowed(p)
        ? readShells(p, prev, since, Date.now())
        : Promise.reject(new Error('transcript outside the allowed folders')),
    // Claude Code keeps a shell's output under its own folder in the temp folder
    readShellOutput: (shell) => readShellOutput(shell, [join(tmpdir(), 'claude')]),
    readGit: readGitInfo,
    onSavedChanged: (sessions) => saveSavedSessions(dataDir, sessions)
  })
  tickTimer = setInterval(() => manager?.tick(), 1000)

  registerIpc({ manager, configDir: dataDir, getWindow: () => mainWindow })
  registerConfirmReplies()
}

// One copy at a time: with the window hidden in the tray, starting the app again shows it.
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => void showWindow())

app.whenReady().then(async () => {
  if (!app.hasSingleInstanceLock()) return
  // Not electronApp.setAppUserModelId: from source it uses the path of electron.exe as the id,
  // and notifications are then titled "Electron".
  app.setAppUserModelId(APP_ID)
  registerToastIdentity(APP_ID, APP_NAME, app.getPath('userData'))
  // The default menu binds Ctrl+R (reload), Ctrl+W (close) and zoom keys; the terminal needs them.
  Menu.setApplicationMenu(null)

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
})

// Quit when all windows are closed, except on macOS.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// Stop the tick, end every session and close the hook server before the app exits.
app.on('before-quit', (e) => {
  if (shuttingDown && !manager) return
  e.preventDefault()
  shuttingDown = true
  if (tickTimer) clearInterval(tickTimer)
  tickTimer = null
  const m = manager
  const server = hookServer
  manager = null
  hookServer = null
  const shutdown = (async () => {
    try {
      await m?.closeAll()
      await server?.close()
    } catch (err) {
      console.error('shutdown failed', err)
    }
  })()
  // Quit even if a session or the server never finishes closing.
  void settleWithin(shutdown, SHUTDOWN_TIMEOUT_MS).then((inTime) => {
    if (!inTime) console.error(`shutdown did not finish within ${SHUTDOWN_TIMEOUT_MS} ms; quitting`)
    app.quit()
  })
})
