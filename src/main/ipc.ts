import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { IPC, type DirEntry, type LaunchResult, type RestoreResult } from '@shared/types'
import { normalizeSettings } from '@shared/settings'
import { isAgentKind } from '@shared/agents'
import type { AccountUsage } from '@shared/usage'
import {
  loadDirs,
  loadSavedSessions,
  loadSettings,
  saveDirs,
  saveSavedSessions,
  saveSettings
} from './config'
import { installedAgents } from './installed'
import type { SessionManager } from './sessionManager'
import { isNonEmptyString } from '@shared/validate'
import { isAgentId } from '@shared/subagents'
import { confirmBusy } from './dialogs'
import {
  isAllowedExternalUrl,
  isDirEntryList,
  isLaunchMode,
  isSessionIdList,
  isTerminalDim
} from './ipcValidation'

export interface IpcDeps {
  manager: SessionManager
  configDir: string
  getWindow(): BrowserWindow | null
  /** The Claude account's rate limits as last reported by a session. */
  getUsage(): AccountUsage | null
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

export function registerIpc({ manager, configDir, getWindow, getUsage }: IpcDeps): void {
  ipcMain.handle(IPC.listDirs, () => loadDirs(configDir))

  ipcMain.handle(IPC.getUsage, () => getUsage())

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

  ipcMain.handle(IPC.getSettings, () => loadSettings(configDir))

  ipcMain.handle(IPC.installedAgents, () => installedAgents(process.env.PATH))

  ipcMain.handle(IPC.saveSettings, (_e, settings: unknown) => {
    const next = normalizeSettings(settings)
    saveSettings(configDir, next)
    return next
  })

  // What was open last time, read before anything this run can overwrite it. Restoring happens
  // once per run, when the renderer first asks (it knows the terminal size).
  let pending: ReturnType<typeof loadSavedSessions> | null = loadSavedSessions(configDir)
  ipcMain.handle(IPC.restore, (_e, cols: unknown, rows: unknown): RestoreResult => {
    const result: RestoreResult = { sessions: [], skipped: [] }
    const saved = pending
    pending = null
    if (!saved || !isTerminalDim(cols) || !isTerminalDim(rows)) return result
    let enabled = false
    try {
      enabled = loadSettings(configDir).restoreSessions
    } catch (err) {
      console.error('restore: could not read the settings', err)
    }
    if (enabled)
      for (const s of saved) {
        try {
          result.sessions.push(manager.launchSaved(s, cols, rows))
        } catch {
          result.skipped.push(s.dirPath)
        }
      }
    // From here on the file follows this run (with restore off, last run's list is dropped).
    try {
      saveSavedSessions(configDir, manager.saved())
    } catch (err) {
      console.error('restore: could not save the session list', err)
    }
    return result
  })

  ipcMain.handle(
    IPC.launch,
    (
      _e,
      dirId: unknown,
      mode: unknown,
      cols: unknown,
      rows: unknown,
      agent: unknown
    ): LaunchResult => {
      if (
        !isNonEmptyString(dirId) ||
        !isLaunchMode(mode) ||
        !isTerminalDim(cols) ||
        !isTerminalDim(rows) ||
        !isAgentKind(agent)
      )
        return { ok: false, error: 'Invalid launch request' }
      try {
        const dir: DirEntry | undefined = loadDirs(configDir).find((d) => d.id === dirId)
        if (!dir) return { ok: false, error: `Unknown directory: ${dirId}` }
        return { ok: true, session: manager.launch(dir, mode, cols, rows, undefined, agent) }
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

  // Undo of the last close: the session comes back in its folder, in its conversation if known.
  ipcMain.handle(
    IPC.reopen,
    async (_e, id: unknown, cols: unknown, rows: unknown): Promise<LaunchResult> => {
      if (!isNonEmptyString(id) || !isTerminalDim(cols) || !isTerminalDim(rows))
        return { ok: false, error: 'Invalid reopen request' }
      try {
        const session = await manager.reopen(id, cols, rows)
        return session
          ? { ok: true, session }
          : { ok: false, error: 'That session can no longer be reopened.' }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  ipcMain.on(IPC.focused, (_e, id: unknown) => {
    if (isNonEmptyString(id)) manager.focused(id)
  })

  ipcMain.on(IPC.order, (_e, ids: unknown) => {
    if (isSessionIdList(ids)) manager.reorder(ids)
  })

  ipcMain.handle(IPC.subagentTranscript, (_e, id: unknown, agentId: unknown) =>
    isNonEmptyString(id) && isAgentId(agentId) ? manager.subagentTranscript(id, agentId) : []
  )

  ipcMain.handle(IPC.clipboardText, () => clipboard.readText())

  ipcMain.on(IPC.openExternal, (_e, url: unknown) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url)
  })
}
