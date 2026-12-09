import {
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent
} from 'electron'
import {
  IPC,
  type DirEntry,
  type LaunchResult,
  type OpenRequest,
  type RestoreResult,
  type UpdateView
} from '@shared/types'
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
  isFromWindow,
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
  /** Hands over (and forgets) the sessions the `neely` command has asked for. */
  takeOpens(): OpenRequest[]
  /** What the Updates dialog shows. */
  getUpdate(): UpdateView
  /** "Check for Updates" in the Updates dialog. */
  checkUpdate(): void
  /** "Restart to Update" in the Updates dialog. */
  restartToUpdate(): void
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

export function registerIpc({
  manager,
  configDir,
  getWindow,
  getUsage,
  takeOpens,
  getUpdate,
  checkUpdate,
  restartToUpdate
}: IpcDeps): void {
  // Every channel answers the app's own window only (see isFromWindow).
  const handle = (
    channel: string,
    fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown
  ): void =>
    ipcMain.handle(channel, (e, ...args: unknown[]) => {
      if (!isFromWindow(e, getWindow())) throw new Error('Unexpected sender')
      return fn(e, ...args)
    })
  const on = (channel: string, fn: (e: IpcMainEvent, ...args: unknown[]) => void): void => {
    ipcMain.on(channel, (e, ...args: unknown[]) => {
      if (isFromWindow(e, getWindow())) fn(e, ...args)
    })
  }

  handle(IPC.listDirs, () => loadDirs(configDir))

  handle(IPC.getUsage, () => getUsage())

  handle(IPC.cliTake, () => takeOpens())

  handle(IPC.updateGet, () => getUpdate())
  on(IPC.updateCheck, () => checkUpdate())
  on(IPC.updateRestart, () => restartToUpdate())

  handle(IPC.saveDirs, (_e, dirs: unknown) => {
    if (!isDirEntryList(dirs)) throw new Error('Invalid directory list')
    saveDirs(configDir, dirs)
  })

  handle(IPC.pickFolder, async () => {
    const win = getWindow()
    const opts = { properties: ['openDirectory' as const] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })

  handle(IPC.list, () => manager.list())

  handle(IPC.getSettings, () => loadSettings(configDir))

  handle(IPC.installedAgents, () => installedAgents(process.env.PATH))

  handle(IPC.saveSettings, (_e, settings: unknown) => {
    const next = normalizeSettings(settings)
    saveSettings(configDir, next)
    return next
  })

  // What was open last time, read before anything this run can overwrite it. Restoring happens
  // once per run, when the renderer first asks (it knows the terminal size).
  let pending: ReturnType<typeof loadSavedSessions> | null = loadSavedSessions(configDir)
  handle(IPC.restore, (_e, cols: unknown, rows: unknown): RestoreResult => {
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

  handle(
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

  on(IPC.write, (_e, id: unknown, data: unknown) => {
    if (isNonEmptyString(id) && typeof data === 'string') manager.write(id, data)
  })

  on(IPC.resize, (_e, id: unknown, cols: unknown, rows: unknown) => {
    if (isNonEmptyString(id) && isTerminalDim(cols) && isTerminalDim(rows))
      manager.resize(id, cols, rows)
  })

  handle(IPC.close, async (_e, id: unknown): Promise<boolean> => {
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
  handle(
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

  on(IPC.focused, (_e, id: unknown) => {
    if (isNonEmptyString(id)) manager.focused(id)
  })

  on(IPC.order, (_e, ids: unknown) => {
    if (isSessionIdList(ids)) manager.reorder(ids)
  })

  handle(IPC.subagentTranscript, (_e, id: unknown, agentId: unknown) =>
    isNonEmptyString(id) && isAgentId(agentId)
      ? manager.subagentTranscript(id, agentId)
      : { entries: [], context: null }
  )

  handle(IPC.clipboardText, () => clipboard.readText())

  on(IPC.openExternal, (_e, url: unknown) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url)
  })
}
