import { randomUUID } from 'crypto'
import type { AgentKind } from '@shared/agents'
import type { ContextUsage, StatusReport } from '@shared/context'
import type { ShellTail } from './shells'
import { sameGit, type GitInfo } from '@shared/git'
import { arrange } from '@shared/order'
import { shellKids, type ShellRecord } from '@shared/shells'
import { isBusyStatus } from '@shared/statusColors'
import {
  NO_VIEW,
  runningSubagents,
  sameSubagents,
  type SubagentInfo,
  type SubagentView,
  type TranscriptEntry
} from '@shared/subagents'
import { conversationIdOf, type SavedSession } from '@shared/settings'
import type { DirEntry, LaunchMode, SessionId, SessionInfo } from '@shared/types'
import { initialStatus, reduceStatus, type StatusEvent, type StatusState } from '@shared/status'
import { SECRET_ENV, SESSION_ENV, type AgentAdapter } from './adapters/types'
import type { HookEvent } from './hookServer'
import type { SessionShell } from './shell'
import { sessionSecret } from './sessionSecret'

export interface PtyLike {
  pid: number
  onData(cb: (d: string) => void): void
  /** `exitCode` is that of the shell, which is the agent's: the agent is the last thing it runs. */
  onExit(cb: (exitCode?: number) => void): void
  write(d: string): void
  resize(cols: number, rows: number): void
  kill(): void
}
export type PtyFactory = (
  file: string,
  args: string[],
  opts: { cwd: string; cols: number; rows: number; env: Record<string, string> }
) => PtyLike

/**
 * Hooks after which the files on disk are worth another look: the transcript holds a new reply
 * (or is about to), or a subagent has started or finished.
 */
const REFRESH_HOOKS = new Set([
  'SessionStart',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'PostToolUse',
  'PostToolUseFailure',
  'PreToolUse'
])
/** Wait this long after a hook before reading, so Claude has written the reply to disk. */
export const CONTEXT_READ_DELAY_MS = 300
/** While a subagent is running, look again this often: nothing else reports that it finished. */
export const SUBAGENT_POLL_MS = 2000
/** The branch is also read on this timer: you can switch branches without the agent doing anything. */
export const GIT_POLL_MS = 15_000

/**
 * Closing a session first asks the agent to quit, so it can shut down cleanly (Claude Code then
 * releases Remote Control and its place in the session registry): Ctrl+C, three times. At a
 * prompt the second one quits; mid-turn the first one interrupts. A key that arrives after the
 * agent has gone lands in the shell, where it does nothing.
 */
export const EXIT_KEYS = ['\x03', '\x03', '\x03']
export const EXIT_KEY_GAP_MS = 150
/** How long the agent then gets to leave before its processes are killed (it takes about 2 s). */
export const EXIT_GRACE_MS = 3000
/** After a session's processes are killed, its pty gets this long to report the exit. */
export const EXIT_SETTLE_MS = 1000

export interface SessionManagerDeps {
  ptyFactory: PtyFactory
  shell: SessionShell
  /** The agents a session can run; the first is used when none is named. */
  adapters: AgentAdapter[]
  /** The run's secret, as given to the hook server; each session gets one derived from it. */
  secret: string
  baseEnv: Record<string, string>
  now(): number
  dirExists(path: string): boolean
  fileExists(path: string): boolean
  killTree(pid: number): Promise<void>
  /** Resolves after `ms`; omitted means real time. Tests pass one that does not wait. */
  wait?(ms: number): Promise<void>
  emitData(id: SessionId, data: string): void
  emitUpdated(info: SessionInfo): void
  emitRemoved(id: SessionId): void
  /** Reads context usage from a transcript; omitted means context is not tracked. */
  readContext?(transcriptPath: string, adapter: AgentAdapter): Promise<ContextUsage | null>
  /** Lists the subagents active since `since`; omitted means subagents are not tracked. */
  listSubagents?(transcriptPath: string, since: number): Promise<SubagentInfo[]>
  /** Reads one subagent's transcript, model and context for the read-only view. */
  readSubagentTranscript?(transcriptPath: string, agentId: string): Promise<SubagentView>
  /**
   * Reads what a transcript has gained since `prev` and returns the background shells found so
   * far (started at or after `since`); omitted means shells are not tracked.
   */
  readShells?(
    transcriptPath: string,
    prev: ShellTail | undefined,
    since: number
  ): Promise<ShellTail>
  /** Reads a background shell's command and output for the read-only view. */
  readShellOutput?(shell: ShellRecord): Promise<TranscriptEntry[]>
  /** Reads the git state of a folder (null: not a repository); omitted means git is not shown. */
  readGit?(dirPath: string): Promise<GitInfo | null>
  /** Called with the sessions to reopen next time, whenever that list changes. */
  onSavedChanged?(sessions: SavedSession[]): void
}

interface Session {
  /** Set when the pty has exited: there is nothing left to ask or to wait for. */
  gone?: boolean
  /** Called when the pty exits while the session is being closed. */
  onGone?: () => void
  adapter: AgentAdapter
  info: SessionInfo
  pty: PtyLike
  state: StatusState
  /** When the app started it: subagents not active since belong to earlier runs of a resumed session. */
  launchedAt: number
  transcriptPath?: string
  /** The context window size its status line reported: exact, where a transcript only allows a guess. */
  window?: number
  /** The Claude conversation it is in, once known: what a restore resumes. */
  conversationId?: string
  refreshTimer?: ReturnType<typeof setTimeout>
  subagentsReadAt: number
  gitReadAt: number
  /** Its subagents as last listed; shown together with its background shells. */
  agentKids?: SubagentInfo[]
  /** How far its transcript has been read for background shells, and what was found. */
  shellTail?: ShellTail
  /** Every background shell seen, kept after it ends so its output stays readable. */
  seenShells?: Map<string, ShellRecord>
  /**
   * Children of the conversations it was in before (/clear, /resume), so their panes stay
   * readable: a subagent's id with the transcript it belongs to, and each shell's record.
   * Dropped when the session closes.
   */
  pastAgents?: Map<string, string>
  pastShells?: Map<string, ShellRecord>
  /** A read for shells is under way: the next one waits for the next hook or tick. */
  shellsReading?: boolean
  /** A read of the git state is under way. */
  gitReading?: boolean
  /** Another read of the git state was asked for meanwhile: it runs when this one is done. */
  gitStale?: boolean
}

/** What it takes to open the session again: its folder, agent and (once known) conversation. */
function savedOf(s: Session): SavedSession {
  return {
    dirName: s.info.dirName,
    dirPath: s.info.dirPath,
    agent: s.adapter.id,
    ...(s.conversationId ? { conversationId: s.conversationId } : {}),
    ...(s.conversationId && s.transcriptPath ? { transcriptPath: s.transcriptPath } : {})
  }
}

export class SessionManager {
  private sessions = new Map<SessionId, Session>()
  /** Set while the app shuts down: closing everything must not empty the saved list. */
  private closingAll = false
  /** Sessions already removed whose processes are still being ended. */
  private ending = new Set<Promise<void>>()
  /**
   * The kill under way, and those queued behind it. Sessions are killed one at a time, and the
   * next only after the pty of the one before has exited. node-pty 1.1.0 changes its list of
   * open ptys from the thread that notices each exit, with nothing guarding the list, so two
   * ptys exiting at the same moment crash the app (seen on quit: "Assertion failed ...
   * remove_pty_baton"). Fixed upstream after 1.1.0; this can go when node-pty is updated.
   */
  private killing: Promise<void> = Promise.resolve()
  /** The session closed last, so that the close can be undone; `ended` settles once it is gone. */
  private lastClosed?: {
    id: SessionId
    saved: SavedSession
    ended: Promise<void>
    session: Session
  }

  constructor(private deps: SessionManagerDeps) {}

  /** With a conversation id the session reopens that conversation (used by restore). */
  launch(
    dir: Pick<DirEntry, 'name' | 'path'> & Partial<DirEntry>,
    mode: LaunchMode,
    cols: number,
    rows: number,
    conversationId?: string,
    agent?: string
  ): SessionInfo {
    const d = this.deps
    const adapter = agent ? d.adapters.find((a) => a.id === agent) : d.adapters[0]
    if (!adapter) throw new Error(`Unknown agent: ${agent}`)
    if (!d.dirExists(dir.path)) throw new Error(`Directory not found: ${dir.path}`)
    const id = randomUUID()
    const env = { ...d.baseEnv, [SESSION_ENV]: id, [SECRET_ENV]: sessionSecret(d.secret, id) }
    const pty = d.ptyFactory(d.shell.file, d.shell.args(adapter.command(mode, conversationId)), {
      cwd: dir.path,
      cols,
      rows,
      env
    })
    const state = initialStatus(d.now(), adapter.reportsStatus)
    const session: Session = {
      pty,
      adapter,
      state,
      launchedAt: d.now(),
      subagentsReadAt: 0,
      gitReadAt: 0,
      ...(conversationId ? { conversationId } : {}),
      info: {
        id,
        dirName: dir.name,
        dirPath: dir.path,
        agentId: adapter.id,
        agentLabel: adapter.label,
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
    pty.onExit((exitCode) => {
      session.gone = true
      session.onGone?.()
      if (this.sessions.get(id) !== session || session.info.ended) return
      // The agent quit (/exit): the session closes, as if closed in the app, and can be reopened
      // the same way. One that failed stays on screen as ended, so its last words can be read.
      if (exitCode === 0) {
        session.info = { ...session.info, ended: true }
        void this.close(id)
        return
      }
      session.info = {
        ...session.info,
        ended: true,
        status: 'idle',
        statusSince: d.now(),
        // its children died with it: no subagent or shell is left running
        ...(session.info.subagents ? { subagents: [] } : {})
      }
      d.emitUpdated({ ...session.info })
      this.savedChanged()
    })
    this.savedChanged()
    void this.refreshGit(session)
    return { ...session.info }
  }

  /** The sessions to reopen next time: the live ones, in tile order. */
  saved(): SavedSession[] {
    return [...this.sessions.values()].filter((s) => !s.info.ended).map(savedOf)
  }

  /**
   * Opens a session as it was saved: in its folder, with its agent, in its conversation if there
   * is one to go back to and as a new session if not. A session nothing was said in has a
   * conversation id but no transcript yet, and the agent would refuse to resume it. Used by
   * restore and by undoing a close.
   */
  launchSaved(s: SavedSession, cols: number, rows: number): SessionInfo {
    const resume =
      s.conversationId && (!s.transcriptPath || this.deps.fileExists(s.transcriptPath))
        ? s.conversationId
        : undefined
    return this.launch(
      { name: s.dirName, path: s.dirPath },
      resume ? 'resume' : 'new',
      cols,
      rows,
      resume,
      s.agent
    )
  }

  /**
   * Undoes the last close, if `id` is the session that was closed last: it is opened again as it
   * was saved, once its old processes have ended (two agents must not write one conversation).
   * Works once; null when there is nothing to undo. Throws when the old processes could not be
   * ended and its terminal has not exited: the agent may still be running.
   */
  async reopen(id: SessionId, cols: number, rows: number): Promise<SessionInfo | null> {
    const closed = this.lastClosed
    if (!closed || closed.id !== id) return null
    this.lastClosed = undefined
    const killed = await closed.ended.then(
      () => true,
      () => false
    )
    if (this.closingAll) return null
    if (!killed && !closed.session.gone)
      throw new Error('The closed session could not be ended and may still be running.')
    return this.launchSaved(closed.saved, cols, rows)
  }

  /** Puts the sessions in the user's tile order: the order they are listed, saved and reopened in. */
  reorder(ids: SessionId[]): void {
    const next = new Map<SessionId, Session>()
    for (const id of arrange([...this.sessions.keys()], ids)) next.set(id, this.sessions.get(id)!)
    this.sessions = next
    this.savedChanged()
  }

  private savedChanged(): void {
    if (this.closingAll) return
    try {
      this.deps.onSavedChanged?.(this.saved())
    } catch (err) {
      console.error('could not save the session list', err)
    }
  }

  handleHook(e: HookEvent): void {
    const s = this.live(e.sessionId)
    if (!s) return
    this.apply(s, {
      type: 'hook',
      name: e.name,
      notificationType: e.notificationType,
      at: this.deps.now()
    })
    if (e.transcriptPath && e.transcriptPath !== s.transcriptPath) {
      // A different conversation (/clear, /resume): the old figures no longer apply, though the
      // old children stay readable.
      this.keepPastKids(s)
      s.transcriptPath = e.transcriptPath
      s.agentKids = undefined
      s.shellTail = undefined
      s.seenShells = undefined
      const conversationId = conversationIdOf(e.transcriptPath)
      if (conversationId && conversationId !== s.conversationId) {
        s.conversationId = conversationId
        this.savedChanged()
      }
      if (s.info.context || s.info.subagents?.length) {
        s.info = { ...s.info, context: undefined, subagents: undefined }
        this.deps.emitUpdated({ ...s.info })
      }
    }
    if (REFRESH_HOOKS.has(e.name)) this.scheduleRefresh(s)
  }

  /** Remembers how to read the children of the conversation the session is leaving. */
  private keepPastKids(s: Session): void {
    const from = s.transcriptPath
    if (from && s.agentKids?.length) {
      s.pastAgents ??= new Map()
      for (const k of s.agentKids) s.pastAgents.set(k.id, from)
    }
    if (s.seenShells?.size) {
      s.pastShells ??= new Map()
      for (const [shellId, shell] of s.seenShells) s.pastShells.set(shellId, shell)
    }
  }

  /** The session's status line input arrived: it states the window size and the latest usage. */
  handleStatus(sessionId: SessionId, r: StatusReport): void {
    const s = this.live(sessionId)
    if (!s) return
    s.window = r.window
    const prev = s.info.context
    // Before the first reply there is no usage yet: keep what the transcript gave, re-measured.
    const next = r.tokens > 0 ? { tokens: r.tokens, model: r.model, window: r.window } : prev
    if (next) this.setContext(s, { ...next, window: r.window })
  }

  private setContext(s: Session, usage: ContextUsage): void {
    const prev = s.info.context
    if (
      prev &&
      prev.tokens === usage.tokens &&
      prev.model === usage.model &&
      prev.window === usage.window
    )
      return
    s.info = { ...s.info, context: usage }
    this.deps.emitUpdated({ ...s.info })
  }

  /** One pending read per session: a burst of hooks reads the files once. */
  private scheduleRefresh(s: Session): void {
    clearTimeout(s.refreshTimer)
    s.refreshTimer = setTimeout(() => {
      void this.refreshContext(s)
      void this.refreshSubagents(s)
      void this.refreshShells(s)
      void this.refreshGit(s)
    }, CONTEXT_READ_DELAY_MS)
  }

  private async refreshGit(s: Session): Promise<void> {
    const { readGit } = this.deps
    if (!readGit) return
    // One read at a time per session: a burst of hooks must not pile up git processes, and an
    // older answer must not arrive after a newer one.
    if (s.gitReading) {
      s.gitStale = true
      return
    }
    s.gitReading = true
    try {
      do {
        s.gitStale = false
        s.gitReadAt = this.deps.now()
        let git: GitInfo | null
        try {
          git = await readGit(s.info.dirPath)
        } catch {
          continue // not known this time: what is shown stays
        }
        if (this.sessions.get(s.info.id) !== s) return
        if (sameGit(s.info.git, git)) continue
        s.info = { ...s.info, git }
        this.deps.emitUpdated({ ...s.info })
      } while (s.gitStale && this.sessions.get(s.info.id) === s)
    } finally {
      s.gitReading = false
    }
  }

  private async refreshSubagents(s: Session): Promise<void> {
    const { listSubagents } = this.deps
    if (!listSubagents || !s.transcriptPath) return
    const from = s.transcriptPath
    s.subagentsReadAt = this.deps.now()
    const kids = await listSubagents(from, s.launchedAt).catch(() => null)
    if (!kids || this.sessions.get(s.info.id) !== s || s.transcriptPath !== from) return
    s.agentKids = kids
    this.publishKids(s)
  }

  private async refreshShells(s: Session): Promise<void> {
    const { readShells } = this.deps
    if (!readShells || !s.transcriptPath || s.shellsReading) return
    const from = s.transcriptPath
    s.shellsReading = true
    try {
      const tail = await readShells(from, s.shellTail, s.launchedAt)
      if (this.sessions.get(s.info.id) !== s || s.transcriptPath !== from) return
      s.shellTail = tail
      s.seenShells ??= new Map()
      for (const [shellId, shell] of tail.scan.shells) s.seenShells.set(shellId, shell)
      this.publishKids(s)
    } catch {
      // nothing new is known
    } finally {
      s.shellsReading = false
    }
  }

  /** A session's children are its subagents and its background shells, oldest first. */
  private publishKids(s: Session): void {
    if (s.info.ended) return
    const scan = s.shellTail?.scan
    const kids = [
      ...runningSubagents(s.agentKids ?? [], scan?.waiting),
      ...(scan ? shellKids(scan) : [])
    ].sort((a, b) => a.startedAt - b.startedAt)
    if (sameSubagents(s.info.subagents, kids)) return
    s.info = { ...s.info, subagents: kids }
    this.deps.emitUpdated({ ...s.info })
  }

  /**
   * The read-only transcript of one of a session's children, finished or not, also of a child of
   * a conversation it was in before, with its model and context; empty if unknown. A shell has
   * no model.
   */
  async subagentTranscript(id: SessionId, agentId: string): Promise<SubagentView> {
    const s = this.sessions.get(id)
    const { readSubagentTranscript, readShellOutput } = this.deps
    if (!s) return NO_VIEW
    const shell = s.seenShells?.get(agentId) ?? s.pastShells?.get(agentId)
    if (shell) {
      if (!readShellOutput) return NO_VIEW
      const entries = await readShellOutput(shell).catch(() => [])
      return { entries, context: null }
    }
    const from = s.agentKids?.some((k) => k.id === agentId)
      ? s.transcriptPath
      : s.pastAgents?.get(agentId)
    if (!from || !readSubagentTranscript) return NO_VIEW
    return readSubagentTranscript(from, agentId).catch(() => NO_VIEW)
  }

  private async refreshContext(s: Session): Promise<void> {
    const { readContext } = this.deps
    if (!readContext || !s.transcriptPath) return
    const from = s.transcriptPath
    const usage = await readContext(from, s.adapter).catch(() => null)
    if (!usage || this.sessions.get(s.info.id) !== s || s.info.ended) return
    // a different conversation since (/clear, /resume): these figures are the old one's
    if (s.transcriptPath !== from) return
    this.setContext(s, usage.window || !s.window ? usage : { ...usage, window: s.window })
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
    for (const s of this.sessions.values()) {
      if (s.info.ended) continue
      this.apply(s, { type: 'tick', at })
      const running = s.info.subagents?.some((k) => k.status === 'working')
      if (running && at - s.subagentsReadAt >= SUBAGENT_POLL_MS) {
        void this.refreshSubagents(s)
        void this.refreshShells(s)
      }
      if (at - s.gitReadAt >= GIT_POLL_MS) void this.refreshGit(s)
    }
  }

  /**
   * Removes the session at once, then ends it: the agent is asked to quit, given a moment, and
   * whatever is left of its process tree is killed. Resolves when that is done. If killTree
   * rejects, the pty is killed directly (best effort) and the error is rethrown.
   */
  async close(id: SessionId): Promise<void> {
    const s = this.sessions.get(id)
    if (!s) return
    clearTimeout(s.refreshTimer)
    s.pastAgents = undefined
    s.pastShells = undefined
    const wasLive = !s.info.ended
    s.info = { ...s.info, ended: true }
    this.sessions.delete(id)
    this.deps.emitRemoved(id)
    this.savedChanged()
    const done = wasLive ? this.end(s) : Promise.resolve()
    if (!this.closingAll) this.lastClosed = { id, saved: savedOf(s), ended: done, session: s }
    if (!wasLive) return
    this.ending.add(done)
    try {
      await done
    } finally {
      this.ending.delete(done)
    }
  }

  private async end(s: Session): Promise<void> {
    await this.askToExit(s)
    // One at a time, each after the one before it has exited: see `killing`.
    const kill = this.killing.then(() => this.kill(s))
    this.killing = kill.catch(() => undefined)
    await kill
  }

  /** Kills what is left of the session's processes, then waits a moment for its pty to exit. */
  private async kill(s: Session): Promise<void> {
    // Its terminal has exited (while it was asked to quit, or while waiting its turn here): the
    // process id is free to be given to another program, which must not be killed in its place.
    if (s.gone) return
    try {
      await this.deps.killTree(s.pty.pid)
    } catch (err) {
      try {
        s.pty.kill()
      } catch {
        // best effort: the killTree error is the one that matters
      }
      throw err
    } finally {
      if (!s.gone) await Promise.race([this.whenGone(s), this.wait(EXIT_SETTLE_MS)])
    }
  }

  private wait(ms: number): Promise<void> {
    return this.deps.wait?.(ms) ?? new Promise<void>((resolve) => setTimeout(resolve, ms))
  }

  /** Resolves once the session's pty has exited. */
  private whenGone(s: Session): Promise<void> {
    return new Promise<void>((resolve) => {
      s.onGone = resolve
      if (s.gone) resolve()
    })
  }

  /** Sends the exit keys, then waits out the grace period; returns early once the pty has exited. */
  private async askToExit(s: Session): Promise<void> {
    const wait = (ms: number): Promise<void> => this.wait(ms)
    const gone = this.whenGone(s)
    const ask = async (): Promise<void> => {
      for (const key of EXIT_KEYS) {
        if (s.gone) return
        try {
          s.pty.write(key)
        } catch {
          return // the pty is already closed
        }
        await wait(EXIT_KEY_GAP_MS)
      }
      await wait(EXIT_GRACE_MS)
    }
    await Promise.race([ask(), gone])
  }

  /**
   * Ends every session, and those closed a moment ago that are still ending. `onProgress` hears
   * how many of them have closed: first 0, before any is removed, then once as each one is done.
   * With none to end it is not called.
   */
  async closeAll(onProgress?: (closed: number, total: number) => void): Promise<void> {
    this.closingAll = true
    this.lastClosed = undefined
    // taken first: closing a session below adds it to `ending`
    const earlier = [...this.ending]
    const ids = [...this.sessions.keys()]
    const total = earlier.length + ids.length
    if (total > 0) onProgress?.(0, total)
    let closed = 0
    const counted = (p: Promise<void>): Promise<void> => {
      const tick = (): void => onProgress?.(++closed, total)
      p.then(tick, tick)
      return p
    }
    const results = await Promise.allSettled([
      ...earlier.map(counted),
      ...ids.map((id) => counted(this.close(id)))
    ])
    const failed = results.filter((r) => r.status === 'rejected')
    if (failed.length > 0)
      console.error(`closeAll: ${failed.length} session(s) failed to close cleanly`, failed[0])
  }

  list(): SessionInfo[] {
    return [...this.sessions.values()].map((s) => ({ ...s.info }))
  }

  isBusy(id: SessionId): boolean {
    const s = this.sessions.get(id)
    return !!s && isBusyStatus(s.info)
  }

  hasBusy(): boolean {
    return [...this.sessions.keys()].some((id) => this.isBusy(id))
  }

  /** Whether this is a session of the given agent that has not ended. */
  runs(id: SessionId, agent: AgentKind): boolean {
    return this.live(id)?.adapter.id === agent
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
