import type { DirEntry, LaunchMode, SessionId, SessionInfo } from '@shared/types'

export interface AmApi {
  listDirs(): Promise<DirEntry[]>
  saveDirs(dirs: DirEntry[]): Promise<void>
  pickFolder(): Promise<string | null>
  listSessions(): Promise<SessionInfo[]>
  launch(
    dirId: string,
    mode: LaunchMode,
    cols: number,
    rows: number
  ): Promise<{ ok: true; session: SessionInfo } | { ok: false; error: string }>
  write(id: SessionId, data: string): void
  resize(id: SessionId, cols: number, rows: number): void
  /** Resolves false if the user cancelled the busy-session confirmation. */
  close(id: SessionId): Promise<boolean>
  notifyFocused(id: SessionId): void
  readClipboardText(): Promise<string>
  /** webUtils.getPathForFile */
  pathForFile(file: File): string
  /** http and https only; anything else is ignored. */
  openExternal(url: string): void
  onData(cb: (id: SessionId, data: string) => void): () => void
  onUpdated(cb: (s: SessionInfo) => void): () => void
  onRemoved(cb: (id: SessionId) => void): () => void
}

declare global {
  interface Window {
    am: AmApi
  }
}
