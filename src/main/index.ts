import { app, shell, BrowserWindow, dialog, Menu, Notification } from 'electron'
import { homedir } from 'node:os'
import { sep } from 'node:path'
import { randomBytes } from 'crypto'
import fs from 'fs'
import { join } from 'path'
import { electronApp, is } from '@electron-toolkit/utils'
import { APP_NAME } from '@shared/appName'
import { IPC } from '@shared/types'
import icon from '../../resources/icon.png?asset'
import { createClaudeAdapter } from './adapters/claude'
import { confirmBusy, registerConfirmReplies } from './dialogs'
import { loadSettings, saveSavedSessions } from './config'
import { Notifier, type Notice } from './notifier'
import { startHookServer } from './hookServer'
import { registerIpc, sendToRenderer } from './ipc'
import { existsOnPath, isAllowedExternalUrl } from './ipcValidation'
import { createPtyFactory, killProcessTree } from './pty'
import { SessionManager } from './sessionManager'
import { isAllowedTranscriptPath, readLatestContext } from './transcript'
import { listSubagents, readSubagentTranscript } from './subagents'
import { isDevToolsToggle } from './shortcuts'
import { settleWithin, SHUTDOWN_TIMEOUT_MS } from './shutdown'
import { sessionBaseEnv } from './sessionEnv'
import { resolveShell } from './shell'

let mainWindow: BrowserWindow | null = null
let manager: SessionManager | null = null
let hookServer: { close(): Promise<void> } | null = null
let tickTimer: ReturnType<typeof setInterval> | null = null
let shuttingDown = false
/** True while the quit confirmation is on screen, so repeated close clicks do not stack. */
let quitAsking = false
/** Notifications on screen, kept so their click handlers stay alive until they are dismissed. */
const openNotices = new Set<Notification>()

/** Shows a desktop notification; clicking it brings the window forward on that session. */
function showNotice(notice: Notice): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: notice.title, body: notice.body, silent: notice.silent })
  openNotices.add(n)
  const forget = (): void => {
    openNotices.delete(n)
  }
  n.on('close', forget)
  n.on('failed', forget)
  n.on('click', () => {
    forget()
    const win = mainWindow
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    sendToRenderer(win, IPC.reveal, notice.sessionId)
  })
  n.show()
  // The taskbar button flashes until the window is focused again.
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.flashFrame(true)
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
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.on('ready-to-show', () => win.show())
  win.on('focus', () => win.flashFrame(false))

  win.on('close', (e) => {
    if (shuttingDown || !manager?.hasBusy()) return
    const busy = manager.list().filter((s) => manager?.isBusy(s.id)).length
    e.preventDefault()
    if (quitAsking) return
    quitAsking = true
    const message = `${busy} session${busy === 1 ? ' is' : 's are'} still busy. Quitting ends ${busy === 1 ? 'it' : 'them'}.`
    const prompt = { title: `Quit ${APP_NAME}?`, message, confirmLabel: 'Quit' }
    void confirmBusy(win, prompt).then((quit) => {
      quitAsking = false
      if (!quit) return
      shuttingDown = true
      app.quit()
    })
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

async function startBackend(): Promise<void> {
  const secret = randomBytes(32).toString('hex')
  const adapter = createClaudeAdapter()
  const server = await startHookServer({ secret, onEvent: (e) => manager?.handleHook(e) })
  hookServer = server
  const dataDir = app.getPath('userData')
  fs.mkdirSync(dataDir, { recursive: true })
  adapter.prepare({ dataDir, port: server.port })

  // Transcripts are only read from Claude's own data folders.
  const transcriptRoots = [homedir() + sep + '.claude', process.env.CLAUDE_CONFIG_DIR].filter(
    (r): r is string => !!r
  )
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
    adapter,
    secret,
    baseEnv: sessionBaseEnv(process.env),
    now: () => Date.now(),
    dirExists: (p) => fs.existsSync(p) && fs.statSync(p).isDirectory(),
    killTree: killProcessTree,
    emitData: (id, data) => sendToRenderer(mainWindow, IPC.data, id, data),
    emitUpdated: (info) => {
      sendToRenderer(mainWindow, IPC.updated, info)
      notifier.update(info)
    },
    emitRemoved: (id) => {
      sendToRenderer(mainWindow, IPC.removed, id)
      notifier.remove(id)
    },
    readContext: (p) => (transcriptAllowed(p) ? readLatestContext(p) : Promise.resolve(null)),
    listSubagents: (p, since) =>
      transcriptAllowed(p) ? listSubagents(p, since) : Promise.resolve([]),
    readSubagentTranscript: (p, agentId) =>
      transcriptAllowed(p) ? readSubagentTranscript(p, agentId) : Promise.resolve([]),
    onSavedChanged: (sessions) => saveSavedSessions(dataDir, sessions)
  })
  tickTimer = setInterval(() => manager?.tick(), 1000)

  registerIpc({ manager, configDir: dataDir, getWindow: () => mainWindow })
  registerConfirmReplies()
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.agentmanager')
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
