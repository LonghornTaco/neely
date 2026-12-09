import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC } from '@shared/types'
import type { AmApi } from './index.d'

/** Subscribes to a main-to-renderer channel and returns an unsubscribe function. */
function subscribe<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const am: AmApi = {
  listDirs: () => ipcRenderer.invoke(IPC.listDirs),
  saveDirs: (dirs) => ipcRenderer.invoke(IPC.saveDirs, dirs),
  pickFolder: () => ipcRenderer.invoke(IPC.pickFolder),
  listSessions: () => ipcRenderer.invoke(IPC.list),
  launch: (dirId, mode, cols, rows, agent) =>
    ipcRenderer.invoke(IPC.launch, dirId, mode, cols, rows, agent),
  write: (id, data) => ipcRenderer.send(IPC.write, id, data),
  resize: (id, cols, rows) => ipcRenderer.send(IPC.resize, id, cols, rows),
  close: (id) => ipcRenderer.invoke(IPC.close, id),
  reopen: (id, cols, rows) => ipcRenderer.invoke(IPC.reopen, id, cols, rows),
  notifyFocused: (id) => ipcRenderer.send(IPC.focused, id),
  setOrder: (ids) => ipcRenderer.send(IPC.order, ids),
  readClipboardText: () => ipcRenderer.invoke(IPC.clipboardText),
  pathForFile: (file) => webUtils.getPathForFile(file),
  openExternal: (url) => ipcRenderer.send(IPC.openExternal, url),
  subagentTranscript: (id, agentId) => ipcRenderer.invoke(IPC.subagentTranscript, id, agentId),
  restoreSessions: (cols, rows) => ipcRenderer.invoke(IPC.restore, cols, rows),
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  installedAgents: () => ipcRenderer.invoke(IPC.installedAgents),
  saveSettings: (settings) => ipcRenderer.invoke(IPC.saveSettings, settings),
  onData: (cb) => subscribe(IPC.data, cb),
  onUpdated: (cb) => subscribe(IPC.updated, cb),
  onRemoved: (cb) => subscribe(IPC.removed, cb),
  onReveal: (cb) => subscribe(IPC.reveal, cb),
  getUsage: () => ipcRenderer.invoke(IPC.getUsage),
  onUsage: (cb) => subscribe(IPC.usage, cb),
  onConfirm: (cb) => subscribe(IPC.confirmAsk, cb),
  answerConfirm: (id, ok) => ipcRenderer.send(IPC.confirmReply, id, ok),
  onShutdown: (cb) => subscribe(IPC.shutdown, cb),
  onCliOpen: (cb) => subscribe(IPC.cliOpen, cb),
  takeOpens: () => ipcRenderer.invoke(IPC.cliTake),
  getUpdate: () => ipcRenderer.invoke(IPC.updateGet),
  onUpdate: (cb) => subscribe(IPC.updateState, cb),
  onShowUpdates: (cb) => subscribe(IPC.updateShow, cb),
  checkUpdate: () => ipcRenderer.send(IPC.updateCheck),
  restartToUpdate: () => ipcRenderer.send(IPC.updateRestart)
}

contextBridge.exposeInMainWorld('am', am)
