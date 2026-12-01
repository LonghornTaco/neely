import { randomUUID } from 'crypto'
import type { DirEntry, LaunchMode, SessionId, SessionInfo } from '@shared/types'
import { initialStatus, reduceStatus, type StatusEvent, type StatusState } from '@shared/status'
import type { AgentAdapter } from './adapters/types'
import { SECRET_ENV, SESSION_ENV } from './adapters/claude'
import type { HookEvent } from './hookServer'

export interface PtyLike {
  pid: number
  onData(cb: (d: string) => void): void
  onExit(cb: () => void): void
  write(d: string): void
  resize(cols: number, rows: number): void
  kill(): void
}
export type PtyFactory = (
  file: string,
  args: string[],
  opts: { cwd: string; cols: number; rows: number; env: Record<string, string> }
) => PtyLike

export interface SessionManagerDeps {
  ptyFactory: PtyFactory
  shell: { file: string; baseArgs: string[] }
  adapter: AgentAdapter
  secret: string
  baseEnv: Record<string, string>
  now(): number
  dirExists(path: string): boolean
  killTree(pid: number): Promise<void>
  emitData(id: SessionId, data: string): void
  emitUpdated(info: SessionInfo): void
  emitRemoved(id: SessionId): void
}

interface Session {
  info: SessionInfo
  pty: PtyLike
  state: StatusState
}

export class SessionManager {
  private sessions = new Map<SessionId, Session>()

  constructor(private deps: SessionManagerDeps) {}

  launch(dir: DirEntry, mode: LaunchMode, cols: number, rows: number): SessionInfo {
    const d = this.deps
    if (!d.dirExists(dir.path)) throw new Error(`Directory not found: ${dir.path}`)
    const id = randomUUID()
    const env = { ...d.baseEnv, [SESSION_ENV]: id, [SECRET_ENV]: d.secret }
    const pty = d.ptyFactory(d.shell.file, [...d.shell.baseArgs, d.adapter.command(mode)], {
      cwd: dir.path,
      cols,
      rows,
      env
    })
    const state = initialStatus(d.now(), d.adapter.reportsStatus)
    const session: Session = {
      pty,
      state,
      info: {
        id,
        dirName: dir.name,
        dirPath: dir.path,
        agentId: d.adapter.id,
        agentLabel: d.adapter.label,
        status: state.status,
        statusSince: state.statusSince,
        ended: false
      }
    }
    this.sessions.set(id, session)
    pty.onData((data) => {
      if (this.sessions.get(id) !== session || session.info.ended) return
      d.emitData(id, data)
      this.apply(session, { type: 'output', at: d.now() })
    })
    pty.onExit(() => {
      if (this.sessions.get(id) !== session || session.info.ended) return
      session.info = { ...session.info, ended: true, status: 'idle', statusSince: d.now() }
      d.emitUpdated({ ...session.info })
    })
    return { ...session.info }
  }

  handleHook(e: HookEvent): void {
    const s = this.live(e.sessionId)
    if (s)
      this.apply(s, {
        type: 'hook',
        name: e.name,
        notificationType: e.notificationType,
        at: this.deps.now()
      })
  }

  write(id: SessionId, data: string): void {
    const s = this.live(id)
    if (!s) return
    s.pty.write(data)
    this.apply(s, { type: 'input', data, at: this.deps.now() })
  }

  resize(id: SessionId, cols: number, rows: number): void {
    this.live(id)?.pty.resize(cols, rows)
  }

  focused(id: SessionId): void {
    const s = this.live(id)
    if (s) this.apply(s, { type: 'focused', at: this.deps.now() })
  }

  tick(): void {
    const at = this.deps.now()
    for (const s of this.sessions.values()) if (!s.info.ended) this.apply(s, { type: 'tick', at })
  }

  /**
   * Live: kill the process tree, then remove. Always removes, even if killTree rejects: then the
   * pty is killed directly (best effort) and the killTree error is rethrown after removing.
   */
  async close(id: SessionId): Promise<void> {
    const s = this.sessions.get(id)
    if (!s) return
    try {
      if (!s.info.ended) {
        s.info = { ...s.info, ended: true }
        try {
          await this.deps.killTree(s.pty.pid)
        } catch (err) {
          try {
            s.pty.kill()
          } catch {
            // best effort: the killTree error below is the one that matters
          }
          throw err
        }
      }
    } finally {
      this.sessions.delete(id)
      this.deps.emitRemoved(id)
    }
  }

  async closeAll(): Promise<void> {
    const results = await Promise.allSettled([...this.sessions.keys()].map((id) => this.close(id)))
    const failed = results.filter((r) => r.status === 'rejected')
    if (failed.length > 0)
      console.error(`closeAll: ${failed.length} session(s) failed to close cleanly`, failed[0])
  }

  list(): SessionInfo[] {
    return [...this.sessions.values()].map((s) => ({ ...s.info }))
  }

  isBusy(id: SessionId): boolean {
    const s = this.sessions.get(id)
    return !!s && !s.info.ended && (s.info.status === 'working' || s.info.status === 'waiting')
  }

  hasBusy(): boolean {
    return [...this.sessions.keys()].some((id) => this.isBusy(id))
  }

  private live(id: SessionId): Session | undefined {
    const s = this.sessions.get(id)
    return s && !s.info.ended ? s : undefined
  }

  private apply(s: Session, event: StatusEvent): void {
    const prev = s.info
    s.state = reduceStatus(s.state, event)
    if (s.state.status === prev.status && s.state.statusSince === prev.statusSince) return
    s.info = { ...prev, status: s.state.status, statusSince: s.state.statusSince }
    this.deps.emitUpdated({ ...s.info })
  }
}
