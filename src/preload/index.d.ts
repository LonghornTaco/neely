import type { AgentKind } from '@shared/agents'
import type { Settings } from '@shared/settings'
import type { TranscriptEntry } from '@shared/subagents'
import type { AccountUsage } from '@shared/usage'
import type {
  ConfirmRequest,
  DirEntry,
  LaunchMode,
  RestoreResult,
  SessionId,
  SessionInfo
} from '@shared/types'

export interface AmApi {
  listDirs(): Promise<DirEntry[]>
  saveDirs(dirs: DirEntry[]): Promise<void>
  pickFolder(): Promise<string | null>
  listSessions(): Promise<SessionInfo[]>
  launch(
    dirId: string,
    mode: LaunchMode,
    cols: number,
    rows: number,
    agent: AgentKind
  ): Promise<{ ok: true; session: SessionInfo } | { ok: false; error: string }>
  write(id: SessionId, data: string): void
  resize(id: SessionId, cols: number, rows: number): void
  /** Resolves false if the user cancelled the busy-session confirmation. */
  close(id: SessionId): Promise<boolean>
  notifyFocused(id: SessionId): void
  /** The tile order after the user rearranged it. */
  setOrder(ids: SessionId[]): void
  readClipboardText(): Promise<string>
  /** webUtils.getPathForFile */
  pathForFile(file: File): string
  /** http and https only; anything else is ignored. */
  openExternal(url: string): void
  /** The read-only transcript of one of a session's subagents (latest entries). */
  subagentTranscript(id: SessionId, agentId: string): Promise<TranscriptEntry[]>
  /**
   * Reopens last run's sessions if the setting is on. Does something only the first time it is
   * called in a run of the app.
   */
  restoreSessions(cols: number, rows: number): Promise<RestoreResult>
  getSettings(): Promise<Settings>
  /** The agents whose program is on PATH. */
  installedAgents(): Promise<AgentKind[]>
  /** Saves the settings and resolves with what was stored. */
  saveSettings(settings: Settings): Promise<Settings>
  onData(cb: (id: SessionId, data: string) => void): () => void
  onUpdated(cb: (s: SessionInfo) => void): () => void
  onRemoved(cb: (id: SessionId) => void): () => void
  /** The user clicked a notification: show that session. */
  onReveal(cb: (id: SessionId) => void): () => void
  /** The Claude account's rate limits as last reported by a session; null if none has yet. */
  getUsage(): Promise<AccountUsage | null>
  onUsage(cb: (usage: AccountUsage) => void): () => void
  /** Main asks a yes/no question to show in the app's own dialog. */
  onConfirm(cb: (req: ConfirmRequest) => void): () => void
  /** The user's answer to a question from onConfirm. */
  answerConfirm(id: string, ok: boolean): void
}

declare global {
  interface Window {
    am: AmApi
  }
}
