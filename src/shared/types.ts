import type { AgentKind } from './agents'
import type { ContextUsage } from './context'
import type { GitInfo } from './git'
import type { SubagentInfo } from './subagents'

export type SessionId = string
export type Status = 'idle' | 'working' | 'waiting' | 'finished'
export type LaunchMode = 'new' | 'continue' | 'resume'
export type Side = 'left' | 'right'
export interface DirEntry {
  id: string
  name: string
  path: string
}
export interface SessionInfo {
  id: SessionId
  dirName: string
  dirPath: string
  agentId: string
  agentLabel: string
  status: Status
  statusSince: number
  ended: boolean
  /** Context usage of the latest reply, once the session has produced one. */
  context?: ContextUsage
  /** Subagents this session has started since the app launched it, oldest first. */
  subagents?: SubagentInfo[]
  /** Git state of the folder: null when it is not a repository, absent until first read. */
  git?: GitInfo | null
}
export const IPC = {
  listDirs: 'dirs:list',
  saveDirs: 'dirs:save',
  pickFolder: 'dirs:pick',
  launch: 'session:launch',
  write: 'session:write',
  resize: 'session:resize',
  close: 'session:close',
  reopen: 'session:reopen',
  focused: 'session:focused',
  order: 'session:order',
  list: 'session:list',
  data: 'session:data',
  updated: 'session:updated',
  removed: 'session:removed',
  clipboardText: 'clipboard:text',
  openExternal: 'shell:open',
  subagentTranscript: 'subagent:transcript',
  restore: 'session:restore',
  reveal: 'session:reveal',
  getSettings: 'settings:get',
  installedAgents: 'agents:installed',
  saveSettings: 'settings:save',
  getUsage: 'usage:get',
  usage: 'usage:updated',
  confirmAsk: 'ui:confirm',
  confirmReply: 'ui:confirm-reply',
  shutdown: 'app:shutdown',
  /** Main has sessions the `neely` command asked for; the renderer takes them with cliTake. */
  cliOpen: 'cli:open',
  cliTake: 'cli:take',
  /** Updates: main pushes the state (UpdateView) and asks to show the dialog; the renderer reads
   * the state, starts a check and asks for the restart. */
  updateState: 'update:state',
  updateShow: 'update:show',
  updateGet: 'update:get',
  updateCheck: 'update:check',
  updateRestart: 'update:restart'
} as const
/** Where the updater is. */
export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  /** `percent`: 0 to 100, whole numbers. */
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
/** How a check the user asked for ended, when it found nothing to download. */
export type UpdateResult = { kind: 'up-to-date' } | { kind: 'failed'; message: string }
/** What the Updates dialog shows. */
export interface UpdateView {
  /** This copy updates itself: installed, and signed on macOS. Otherwise there is nothing to do. */
  supported: boolean
  state: UpdateState
  /** The outcome of the last check the user asked for; null while one is under way. */
  result: UpdateResult | null
}
/** Quitting: how many of the sessions open at the time have been ended so far. */
export interface ShutdownProgress {
  closed: number
  total: number
}
/**
 * A session the `neely` command asked for: in `path` (absolute), in `mode`, with `agent` (none:
 * the one the launcher has selected).
 */
export interface OpenRequest {
  path: string
  mode: LaunchMode
  agent?: AgentKind
}
/** What starting (or reopening) a session gave: the session, or why there is none. */
export type LaunchResult = { ok: true; session: SessionInfo } | { ok: false; error: string }
/** What a restore did: the sessions it reopened and the folders it could not. */
export interface RestoreResult {
  sessions: SessionInfo[]
  skipped: string[]
}
/** A yes/no question main asks the renderer to show in the app's own dialog. */
export interface ConfirmRequest {
  id: string
  title: string
  message: string
  confirmLabel: string
}
