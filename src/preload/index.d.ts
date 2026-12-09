import type { AgentKind } from '@shared/agents'
import type { Settings } from '@shared/settings'
import type { SubagentView } from '@shared/subagents'
import type { AccountUsage } from '@shared/usage'
import type {
  ConfirmRequest,
  DirEntry,
  LaunchMode,
  LaunchResult,
  OpenRequest,
  RestoreResult,
  SessionId,
  SessionInfo,
  ShutdownProgress,
  UpdateView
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
  ): Promise<LaunchResult>
  write(id: SessionId, data: string): void
  resize(id: SessionId, cols: number, rows: number): void
  /** Resolves false if the user cancelled the busy-session confirmation. */
  close(id: SessionId): Promise<boolean>
  /**
   * Undoes the last close: `id` is the closed session, which comes back as a new one in the same
   * folder and conversation. Fails if another session was closed since, or it was reopened already.
   */
  reopen(id: SessionId, cols: number, rows: number): Promise<LaunchResult>
  notifyFocused(id: SessionId): void
  /** The tile order after the user rearranged it. */
  setOrder(ids: SessionId[]): void
  readClipboardText(): Promise<string>
  /** webUtils.getPathForFile */
  pathForFile(file: File): string
  /** http and https only; anything else is ignored. */
  openExternal(url: string): void
  /** The read-only view of one of a session's children: latest entries, model and context. */
  subagentTranscript(id: SessionId, agentId: string): Promise<SubagentView>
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
  /** The app is quitting: how far ending the sessions has got. */
  onShutdown(cb: (progress: ShutdownProgress) => void): () => void
  /** The `neely` command asked for sessions: take them with takeOpens. */
  onCliOpen(cb: () => void): () => void
  /** The sessions the `neely` command has asked for since the last call. */
  takeOpens(): Promise<OpenRequest[]>
  /** What the Updates dialog shows, as it is now. */
  getUpdate(): Promise<UpdateView>
  /** The update state or the result of a check changed. */
  onUpdate(cb: (view: UpdateView) => void): () => void
  /** Main asks to open the Updates dialog (the tray menu, a notification). */
  onShowUpdates(cb: () => void): () => void
  /** Check for a new version now; does nothing while one is being checked or downloaded. */
  checkUpdate(): void
  /** Quit (asking first when sessions are open), install the downloaded version, start again. */
  restartToUpdate(): void
}

declare global {
  interface Window {
    am: AmApi
  }
}
