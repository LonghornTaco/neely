import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { IPC, type DirEntry, type SessionInfo } from '@shared/types'
import { loadDirs, saveDirs } from './config'
import type { SessionManager } from './sessionManager'
import { isNonEmptyString } from '@shared/validate'
import { isAgentId } from '@shared/subagents'
import { confirmBusy } from './dialogs'
import { isAllowedExternalUrl, isDirEntryList, isLaunchMode, isTerminalDim } from './ipcValidation'

type LaunchResult = { ok: true; session: SessionInfo } | { ok: false; error: string }

export interface IpcDeps {
  manager: SessionManager
  configDir: string
  getWindow(): BrowserWindow | null
}

/** Sends an event to the renderer, ignoring a missing or destroyed window. */
export function sendToRenderer(
  win: BrowserWindow | null,
  channel: string,
  ...args: unknown[]
): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
    win.webContents.send(channel, ...args)
}

export function registerIpc({ manager, configDir, getWindow }: IpcDeps): void {
  ipcMain.handle(IPC.listDirs, () => loadDirs(configDir))

  ipcMain.handle(IPC.saveDirs, (_e, dirs: unknown) => {
    if (!isDirEntryList(dirs)) throw new Error('Invalid directory list')
    saveDirs(configDir, dirs)
  })

  ipcMain.handle(IPC.pickFolder, async () => {
    const win = getWindow()
    const opts = { properties: ['openDirectory' as const] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })

  ipcMain.handle(IPC.list, () => manager.list())

  ipcMain.handle(
    IPC.launch,
    (_e, dirId: unknown, mode: unknown, cols: unknown, rows: unknown): LaunchResult => {
      if (
        !isNonEmptyString(dirId) ||
        !isLaunchMode(mode) ||
        !isTerminalDim(cols) ||
        !isTerminalDim(rows)
      )
        return { ok: false, error: 'Invalid launch request' }
      try {
        const dir: DirEntry | undefined = loadDirs(configDir).find((d) => d.id === dirId)
        if (!dir) return { ok: false, error: `Unknown directory: ${dirId}` }
        return { ok: true, session: manager.launch(dir, mode, cols, rows) }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  ipcMain.on(IPC.write, (_e, id: unknown, data: unknown) => {
    if (isNonEmptyString(id) && typeof data === 'string') manager.write(id, data)
  })

  ipcMain.on(IPC.resize, (_e, id: unknown, cols: unknown, rows: unknown) => {
    if (isNonEmptyString(id) && isTerminalDim(cols) && isTerminalDim(rows))
      manager.resize(id, cols, rows)
  })

  ipcMain.handle(IPC.close, async (_e, id: unknown): Promise<boolean> => {
    if (!isNonEmptyString(id)) throw new Error('Invalid session id')
    if (
      manager.isBusy(id) &&
      !(await confirmBusy(getWindow(), {
        title: 'Close this session?',
        message: 'It is still busy. Closing it ends the agent and anything it is running.',
        confirmLabel: 'Close session'
      }))
    )
      return false
    try {
      await manager.close(id)
    } catch (err) {
      // The session is already removed; failing to kill the tree must not surface as a failed close.
      console.error(`close ${id}: failed to kill process tree`, err)
    }
    return true
  })

  ipcMain.on(IPC.focused, (_e, id: unknown) => {
    if (isNonEmptyString(id)) manager.focused(id)
  })

  ipcMain.handle(IPC.subagentTranscript, (_e, id: unknown, agentId: unknown) =>
    isNonEmptyString(id) && isAgentId(agentId) ? manager.subagentTranscript(id, agentId) : []
  )

  ipcMain.handle(IPC.clipboardText, () => clipboard.readText())

  ipcMain.on(IPC.openExternal, (_e, url: unknown) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url)
  })
}
