import { app, shell, BrowserWindow, dialog, Menu } from 'electron'
import { randomBytes } from 'crypto'
import fs from 'fs'
import { join } from 'path'
import { electronApp, is } from '@electron-toolkit/utils'
import { IPC } from '@shared/types'
import icon from '../../resources/icon.png?asset'
import { createClaudeAdapter } from './adapters/claude'
import { startHookServer } from './hookServer'
import { registerIpc, sendToRenderer } from './ipc'
import { existsOnPath, isAllowedExternalUrl } from './ipcValidation'
import { createPtyFactory, killProcessTree } from './pty'
import { SessionManager } from './sessionManager'
import { isDevToolsToggle } from './shortcuts'
import { sessionBaseEnv } from './sessionEnv'
import { resolveShell } from './shell'

let mainWindow: BrowserWindow | null = null
let manager: SessionManager | null = null
let hookServer: { close(): Promise<void> } | null = null
let tickTimer: ReturnType<typeof setInterval> | null = null
let shuttingDown = false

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
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.on('ready-to-show', () => win.show())

  win.on('close', (e) => {
    if (shuttingDown || !manager?.hasBusy()) return
    const busy = manager.list().filter((s) => manager?.isBusy(s.id)).length
    e.preventDefault()
    void dialog
      .showMessageBox(win, {
        type: 'warning',
        message: `${busy} session${busy === 1 ? ' is' : 's are'} still busy. Quit and end them?`,
        buttons: ['Quit', 'Cancel'],
        defaultId: 1,
        cancelId: 1
      })
      .then((r) => {
        if (r.response !== 0) return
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
    emitUpdated: (info) => sendToRenderer(mainWindow, IPC.updated, info),
    emitRemoved: (id) => sendToRenderer(mainWindow, IPC.removed, id)
  })
  tickTimer = setInterval(() => manager?.tick(), 1000)

  registerIpc({ manager, configDir: dataDir, getWindow: () => mainWindow })
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.agentmanager')
  // The default menu binds Ctrl+R (reload), Ctrl+W (close) and zoom keys; the terminal needs them.
  Menu.setApplicationMenu(null)

  await startBackend()
  mainWindow = createWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
      mainWindow.on('closed', () => {
        mainWindow = null
      })
    }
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
  void (async () => {
    try {
      await m?.closeAll()
      await server?.close()
    } catch (err) {
      console.error('shutdown failed', err)
    } finally {
      app.quit()
    }
  })()
})
