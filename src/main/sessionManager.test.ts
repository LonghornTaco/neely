import type { ShellRecord } from '@shared/shells'
import type { ShellTail } from './shells'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  CONTEXT_READ_DELAY_MS,
  EXIT_GRACE_MS,
  EXIT_KEY_GAP_MS,
  EXIT_SETTLE_MS,
  GIT_POLL_MS,
  SUBAGENT_POLL_MS,
  SessionManager,
  type PtyLike
} from './sessionManager'
import { HOOK_GRACE_MS, QUIET_MS } from '@shared/status'
import { SESSION_ENV, SECRET_ENV, type AgentAdapter } from './adapters/types'
import { sessionSecret } from './sessionSecret'
import type { SessionInfo } from '@shared/types'
import type { SubagentInfo } from '@shared/subagents'

class FakePty implements PtyLike {
  pid = 4242
  dataCb: (d: string) => void = () => {}
  exitCb: (exitCode?: number) => void = () => {}
  written: string[] = []
  resized: [number, number][] = []
  killed = false
  onData(cb: (d: string) => void) {
    this.dataCb = cb
  }
  onExit(cb: (exitCode?: number) => void) {
    this.exitCb = cb
  }
  write(d: string) {
    this.written.push(d)
  }
  resize(c: number, r: number) {
    this.resized.push([c, r])
  }
  kill() {
    this.killed = true
  }
}

const dir = { id: 'd1', name: 'proj', path: 'C:\\code\\proj' }

function setup(opts: { reportsStatus?: boolean; baseEnv?: Record<string, string> } = {}) {
  let t = 1000
  const ptys: FakePty[] = []
  const calls: { file: string; args: string[]; opts: any }[] = []
  const events: string[] = []
  const updates: SessionInfo[] = []
  const adapter: AgentAdapter = {
    id: 'claude',
    label: 'Claude Code',
    reportsStatus: opts.reportsStatus ?? false,
    prepare() {},
    command: (m, conversation) => (conversation ? `claude-${m}-${conversation}` : `claude-${m}`),
    transcriptRoots: () => [],
    latestContext: () => null
  }
  const deps = {
    ptyFactory: vi.fn((file: string, args: string[], o: any) => {
      calls.push({ file, args, opts: o })
      const p = new FakePty()
      ptys.push(p)
      return p
    }),
    shell: { file: 'pwsh.exe', args: (command: string) => ['-NoLogo', '-Command', command] },
    adapters: [adapter],
    secret: 'sek',
    baseEnv: opts.baseEnv ?? { PATH: 'x' },
    now: () => t,
    dirExists: vi.fn(() => true),
    fileExists: vi.fn((_path: string) => true),
    wait: vi.fn(async (_ms: number) => {}),
    killTree: vi.fn(async (_pid: number) => {
      events.push('kill')
    }),
    emitData: vi.fn(),
    emitUpdated: vi.fn((i: SessionInfo) => {
      updates.push(i)
    }),
    emitRemoved: vi.fn(() => {
      events.push('removed')
    })
  }
  const m = new SessionManager(deps)
  return {
    m,
    deps,
    ptys,
    calls,
    events,
    updates,
    advance: (ms: number) => {
      t += ms
    }
  }
}

describe('SessionManager', () => {
  let c: ReturnType<typeof setup>
  beforeEach(() => {
    c = setup()
  })

  it('launch spawns the shell with the adapter command, cwd and both env vars', () => {
    const info = c.m.launch(dir, 'continue', 100, 30)
    expect(c.calls[0].file).toBe('pwsh.exe')
    expect(c.calls[0].args).toEqual(['-NoLogo', '-Command', 'claude-continue'])
    expect(c.calls[0].opts.cwd).toBe(dir.path)
    expect(c.calls[0].opts.cols).toBe(100)
    expect(c.calls[0].opts.rows).toBe(30)
    expect(c.calls[0].opts.env).toEqual({
      PATH: 'x',
      [SESSION_ENV]: info.id,
      [SECRET_ENV]: sessionSecret('sek', info.id)
    })
    expect(info).toMatchObject({
      dirName: 'proj',
      dirPath: dir.path,
      agentId: 'claude',
      agentLabel: 'Claude Code',
      status: 'idle',
      statusSince: 1000,
      ended: false
    })
  })

  it('launch does not include CLAUDE_CONFIG_DIR unless baseEnv already had it', () => {
    c.m.launch(dir, 'new', 80, 24)
    expect('CLAUDE_CONFIG_DIR' in c.calls[0].opts.env).toBe(false)
    const c2 = setup({ baseEnv: { CLAUDE_CONFIG_DIR: 'Z' } })
    c2.m.launch(dir, 'new', 80, 24)
    expect(c2.calls[0].opts.env.CLAUDE_CONFIG_DIR).toBe('Z')
  })

  it('launch throws "Directory not found: <path>" and creates nothing when dirExists is false', () => {
    c.deps.dirExists.mockReturnValue(false)
    expect(() => c.m.launch(dir, 'new', 80, 24)).toThrow(`Directory not found: ${dir.path}`)
    expect(c.ptys).toHaveLength(0)
    expect(c.m.list()).toEqual([])
  })

  it('pty data is forwarded through emitData and feeds an output event', () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.ptys[0].dataCb('hello')
    expect(c.deps.emitData).toHaveBeenCalledWith(id, 'hello')
    expect(c.m.list()[0].status).toBe('working')
    expect(c.updates).toHaveLength(1)
  })

  it('startup output does not change status for an adapter that reports status', () => {
    const r = setup({ reportsStatus: true })
    r.m.launch(dir, 'new', 80, 24)
    r.ptys[0].dataCb('banner')
    expect(r.m.list()[0].status).toBe('idle')
    expect(r.updates).toHaveLength(0)
  })

  it('handleHook Stop moves the session to finished and emits one update', () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.advance(10)
    c.m.handleHook({ sessionId: id, name: 'Stop' })
    expect(c.m.list()[0]).toMatchObject({ status: 'finished', statusSince: 1010 })
    expect(c.updates).toHaveLength(1)
    expect(c.updates[0].status).toBe('finished')
  })

  it('handleHook for an unknown session id is ignored', () => {
    c.m.handleHook({ sessionId: 'nope', name: 'Stop' })
    expect(c.updates).toHaveLength(0)
  })

  it('focused() turns finished into idle', () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.m.handleHook({ sessionId: id, name: 'Stop' })
    c.m.focused(id)
    expect(c.m.list()[0].status).toBe('idle')
  })

  it('tick() turns a silent working session into waiting after QUIET_MS', () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.m.handleHook({ sessionId: id, name: 'UserPromptSubmit' })
    c.advance(QUIET_MS)
    c.m.tick()
    expect(c.m.list()[0].status).toBe('waiting')
  })

  it('no emitUpdated when a tick changes nothing', () => {
    c.m.launch(dir, 'new', 80, 24)
    c.m.tick()
    expect(c.updates).toHaveLength(0)
  })

  it('an agent that quits normally closes its session, which can then be reopened', async () => {
    const info = c.m.launch(dir, 'new', 80, 24)
    c.ptys[0].exitCb(0)
    expect(c.m.list()).toHaveLength(0)
    expect(c.deps.emitRemoved).toHaveBeenCalledWith(info.id)
    expect(c.deps.killTree).not.toHaveBeenCalled()
    expect(c.ptys[0].written).toEqual([])
    expect(await c.m.reopen(info.id, 80, 24)).toMatchObject({ dirPath: dir.path })
  })

  it('pty exit with an error marks ended: true and keeps the session in list()', () => {
    c.m.launch(dir, 'new', 80, 24)
    c.ptys[0].exitCb(1)
    expect(c.m.list()).toHaveLength(1)
    expect(c.m.list()[0]).toMatchObject({ ended: true, status: 'idle' })
    expect(c.updates.at(-1)).toMatchObject({ ended: true, status: 'idle' })
  })

  it('hooks and ticks after exit are ignored', () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.ptys[0].exitCb()
    const n = c.updates.length
    c.m.handleHook({ sessionId: id, name: 'UserPromptSubmit' })
    c.advance(QUIET_MS)
    c.m.tick()
    expect(c.updates).toHaveLength(n)
    expect(c.m.list()[0].status).toBe('idle')
  })

  it('close() removes a live session at once, then asks the agent to quit before killing the tree', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.deps.wait.mockImplementation(async (ms: number) => {
      c.events.push(`wait ${ms}`)
    })
    const closing = c.m.close(id)
    expect(c.m.list()).toEqual([])
    expect(c.events).toEqual(['removed', `wait ${EXIT_KEY_GAP_MS}`])
    await closing
    expect(c.ptys[0].written).toEqual(['\x03', '\x03', '\x03'])
    expect(c.deps.killTree).toHaveBeenCalledWith(4242)
    expect(c.events).toEqual([
      'removed',
      `wait ${EXIT_KEY_GAP_MS}`,
      `wait ${EXIT_KEY_GAP_MS}`,
      `wait ${EXIT_KEY_GAP_MS}`,
      `wait ${EXIT_GRACE_MS}`,
      'kill',
      `wait ${EXIT_SETTLE_MS}`
    ])
  })

  // node-pty 1.1.0 crashes the whole app when two terminals exit in the same instant (its list
  // of open terminals is changed from several threads at once), and quitting used to end every
  // session together.
  it('closeAll() ends the sessions one at a time: each has exited before the next is killed', async () => {
    for (let i = 0; i < 3; i++) c.m.launch(dir, 'new', 80, 24)
    c.ptys.forEach((p, i) => (p.pid = 100 + i))
    // the exit is noticed a moment after the kill returns
    c.deps.killTree.mockImplementation(async (pid: number) => {
      c.events.push(`kill ${pid}`)
      setTimeout(() => {
        c.events.push(`exit ${pid}`)
        c.ptys[pid - 100].exitCb()
      }, 5)
    })
    c.deps.wait.mockImplementation(
      (ms: number) =>
        new Promise<void>((resolve) => (ms === EXIT_SETTLE_MS ? undefined : resolve()))
    )
    await c.m.closeAll()
    expect(c.events.filter((e) => e !== 'removed')).toEqual([
      'kill 100',
      'exit 100',
      'kill 101',
      'exit 101',
      'kill 102',
      'exit 102'
    ])
  })

  it('closeAll() reports how many sessions have closed, starting before any is removed', async () => {
    const first = c.m.launch(dir, 'new', 80, 24)
    c.m.launch(dir, 'new', 80, 24)
    c.m.launch(dir, 'new', 80, 24)
    // closed a moment before quitting, and still ending: it counts too
    c.deps.wait.mockImplementation(() => new Promise<void>((resolve) => setTimeout(resolve, 1)))
    void c.m.close(first.id)
    const progress: string[] = []
    const removed = c.deps.emitRemoved.mock.calls.length
    await c.m.closeAll((closed, total) =>
      progress.push(`${closed}/${total} removed ${c.deps.emitRemoved.mock.calls.length - removed}`)
    )
    expect(progress.map((p) => p.split(' ')[0])).toEqual(['0/3', '1/3', '2/3', '3/3'])
    expect(progress[0]).toBe('0/3 removed 0')
  })

  it('closeAll() with nothing open reports nothing', async () => {
    const progress = vi.fn()
    await c.m.closeAll(progress)
    expect(progress).not.toHaveBeenCalled()
  })

  it('a session that does not exit after its kill holds up the next one only for a moment', async () => {
    c.m.launch(dir, 'new', 80, 24)
    c.m.launch(dir, 'new', 80, 24)
    await c.m.closeAll() // no pty ever reports its exit; the settle wait runs out
    expect(c.deps.killTree).toHaveBeenCalledTimes(2)
    expect(c.deps.wait).toHaveBeenCalledWith(EXIT_SETTLE_MS)
  })

  it('a kill that fails does not stop the sessions behind it from being ended', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    c.m.launch(dir, 'new', 80, 24)
    c.m.launch(dir, 'new', 80, 24)
    c.deps.killTree.mockRejectedValueOnce(new Error('boom'))
    await c.m.closeAll()
    expect(c.deps.killTree).toHaveBeenCalledTimes(2)
    err.mockRestore()
  })

  it('close() stops waiting as soon as the pty exits', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    let release: () => void = () => {}
    c.deps.wait.mockImplementation(
      (ms: number) =>
        new Promise<void>((resolve) => {
          if (ms === EXIT_GRACE_MS) release = resolve
          else resolve()
        })
    )
    const closing = c.m.close(id)
    await vi.waitFor(() => expect(c.ptys[0].written).toHaveLength(3))
    expect(c.deps.killTree).not.toHaveBeenCalled()
    c.ptys[0].exitCb() // the shell went away on its own: no need to sit out the grace period
    await closing
    // and nothing to kill: its process id may belong to another program by now
    expect(c.deps.killTree).not.toHaveBeenCalled()
    release()
  })

  it('a session that exits while it waits behind another kill is not killed', async () => {
    c.m.launch(dir, 'new', 80, 24)
    c.m.launch(dir, 'new', 80, 24)
    c.ptys.forEach((p, i) => (p.pid = 100 + i))
    c.deps.killTree.mockImplementation(async (pid: number) => {
      c.events.push(`kill ${pid}`)
      c.ptys[1].exitCb() // the second one goes away on its own during the first kill
    })
    await c.m.closeAll()
    expect(c.events.filter((e) => e.startsWith('kill'))).toEqual(['kill 100'])
  })

  it('close() of an ended session sends nothing and kills nothing', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.ptys[0].exitCb()
    await c.m.close(id)
    expect(c.ptys[0].written).toEqual([])
    expect(c.deps.killTree).not.toHaveBeenCalled()
    expect(c.m.list()).toEqual([])
  })

  it('closeAll() also waits for a session that was closed a moment before', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    let release: () => void = () => {}
    c.deps.wait.mockImplementation(
      (ms: number) =>
        new Promise<void>((resolve) => {
          if (ms === EXIT_GRACE_MS) release = resolve
          else resolve()
        })
    )
    const closing = c.m.close(id)
    await vi.waitFor(() => expect(c.ptys[0].written).toHaveLength(3))
    let allDone = false
    const all = c.m.closeAll().then(() => {
      allDone = true
    })
    await new Promise((r) => setTimeout(r, 10))
    expect(allDone).toBe(false)
    release()
    await Promise.all([closing, all])
    expect(c.deps.killTree).toHaveBeenCalledTimes(1)
  })

  it('close() still removes the session when killTree rejects', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.deps.killTree.mockRejectedValueOnce(new Error('boom'))
    await expect(c.m.close(id)).rejects.toThrow('boom')
    expect(c.events).toEqual(['removed'])
    expect(c.m.list()).toEqual([])
  })

  it('close() kills the pty directly when killTree rejects', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.deps.killTree.mockRejectedValueOnce(new Error('boom'))
    await expect(c.m.close(id)).rejects.toThrow('boom')
    expect(c.ptys[0].killed).toBe(true)
    expect(c.events).toEqual(['removed'])
  })

  it('close() keeps the killTree error when the fallback pty.kill also throws', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.deps.killTree.mockRejectedValueOnce(new Error('boom'))
    c.ptys[0].kill = () => {
      throw new Error('kill failed')
    }
    await expect(c.m.close(id)).rejects.toThrow('boom')
    expect(c.m.list()).toEqual([])
  })

  it('close() does not call pty.kill when killTree succeeds', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    await c.m.close(id)
    expect(c.ptys[0].killed).toBe(false)
  })

  it('close() on an ended session only removes it', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.ptys[0].exitCb()
    c.updates.length = 0
    await c.m.close(id)
    expect(c.deps.killTree).not.toHaveBeenCalled()
    expect(c.events).toEqual(['removed'])
  })

  it('pty exit during close does not emit an update for the removed session', async () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.deps.killTree.mockImplementationOnce(async () => {
      c.ptys[0].exitCb()
    })
    await c.m.close(id)
    expect(c.updates).toHaveLength(0)
  })

  it('closeAll closes every session even when one killTree rejects, with one console.error', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    c.m.launch(dir, 'new', 80, 24)
    c.m.launch(dir, 'new', 80, 24)
    c.m.launch(dir, 'new', 80, 24)
    c.deps.killTree.mockRejectedValueOnce(new Error('boom'))
    await expect(c.m.closeAll()).resolves.toBeUndefined()
    expect(c.m.list()).toEqual([])
    expect(c.deps.emitRemoved).toHaveBeenCalledTimes(3)
    expect(err).toHaveBeenCalledTimes(1)
    err.mockRestore()
  })

  it('hasBusy() is true for working or waiting, false when all idle/finished/ended', () => {
    const a = c.m.launch(dir, 'new', 80, 24)
    const b = c.m.launch(dir, 'new', 80, 24)
    expect(c.m.hasBusy()).toBe(false)
    c.m.handleHook({ sessionId: a.id, name: 'UserPromptSubmit' })
    expect(c.m.isBusy(a.id)).toBe(true)
    expect(c.m.hasBusy()).toBe(true)
    c.m.handleHook({ sessionId: a.id, name: 'PermissionRequest' })
    expect(c.m.hasBusy()).toBe(true)
    c.m.handleHook({ sessionId: a.id, name: 'Stop' })
    expect(c.m.hasBusy()).toBe(false)
    c.m.handleHook({ sessionId: b.id, name: 'UserPromptSubmit' })
    c.ptys[1].exitCb()
    expect(c.m.isBusy(b.id)).toBe(false)
    expect(c.m.hasBusy()).toBe(false)
  })

  it('write feeds an input event: answering a permission prompt turns the session working', () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.m.handleHook({ sessionId: id, name: 'PermissionRequest' })
    expect(c.m.list()[0].status).toBe('waiting')
    c.advance(50)
    c.m.write(id, '1')
    expect(c.ptys[0].written).toEqual(['1'])
    expect(c.m.list()[0]).toMatchObject({ status: 'working', statusSince: 1050 })
    expect(c.updates.at(-1)?.status).toBe('working')
  })

  it('write of Enter with no hook ever seen falls back to output-only status after HOOK_GRACE_MS', () => {
    const h = setup({ reportsStatus: true })
    const { id } = h.m.launch(dir, 'new', 80, 24)
    h.m.write(id, 'hi\r')
    h.advance(HOOK_GRACE_MS - 1)
    h.m.tick()
    expect(h.m.list()[0].status).toBe('idle')
    h.advance(1)
    h.m.tick()
    expect(h.m.list()[0].status).toBe('working')
    h.advance(QUIET_MS)
    h.m.tick()
    expect(h.m.list()[0].status).toBe('waiting')
  })

  it('write and resize on an ended or unknown session are no-ops', () => {
    const { id } = c.m.launch(dir, 'new', 80, 24)
    c.m.write(id, 'a')
    c.m.resize(id, 90, 20)
    expect(c.ptys[0].written).toEqual(['a'])
    expect(c.ptys[0].resized).toEqual([[90, 20]])
    c.ptys[0].exitCb()
    c.m.write(id, 'b')
    c.m.resize(id, 1, 1)
    c.m.write('nope', 'c')
    c.m.resize('nope', 1, 1)
    expect(c.ptys[0].written).toEqual(['a'])
    expect(c.ptys[0].resized).toHaveLength(1)
  })
  describe('context usage', () => {
    const usage = { tokens: 12345, model: 'claude-fable-5-2' }
    function withContext(read: (p: string) => Promise<typeof usage | null>) {
      const c2 = setup()
      const readContext = vi.fn(read)
      const m = new SessionManager({ ...c2.deps, readContext })
      return { ...c2, m, readContext }
    }

    it('reads the transcript once after a burst of hooks and emits the usage', async () => {
      vi.useFakeTimers()
      try {
        const x = withContext(async () => usage)
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'PreToolUse', transcriptPath: 'T.jsonl' })
        x.m.handleHook({ sessionId: id, name: 'PostToolUse' })
        x.m.handleHook({ sessionId: id, name: 'Stop' })
        expect(x.readContext).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.readContext).toHaveBeenCalledTimes(1)
        expect(x.readContext).toHaveBeenCalledWith('T.jsonl', expect.anything())
        expect(x.m.list()[0].context).toEqual(usage)
        expect(x.updates.at(-1)?.context).toEqual(usage)
      } finally {
        vi.useRealTimers()
      }
    })

    it('takes the window size and usage from the status line', () => {
      const { id } = c.m.launch(dir, 'new', 80, 24)
      c.m.handleStatus(id, { window: 1_000_000, tokens: 0, model: 'm' })
      expect(c.m.list()[0].context).toBeUndefined()
      const before = c.updates.length
      c.m.handleStatus(id, { window: 1_000_000, tokens: 189_145, model: 'm' })
      c.m.handleStatus(id, { window: 1_000_000, tokens: 189_145, model: 'm' })
      expect(c.m.list()[0].context).toEqual({ tokens: 189_145, model: 'm', window: 1_000_000 })
      expect(c.updates.length).toBe(before + 1)
      c.m.handleStatus('nope', { window: 1, tokens: 1, model: 'm' })
    })

    it('measures transcript usage against the window the status line reported', async () => {
      vi.useFakeTimers()
      try {
        const x = withContext(async () => usage)
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'Stop', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.m.list()[0].context).toEqual(usage)
        // the window arrives before any new usage: what is shown is re-measured
        x.m.handleStatus(id, { window: 1_000_000, tokens: 0, model: '' })
        expect(x.m.list()[0].context).toEqual({ ...usage, window: 1_000_000 })
        x.m.handleHook({ sessionId: id, name: 'Stop' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.m.list()[0].context).toEqual({ ...usage, window: 1_000_000 })
      } finally {
        vi.useRealTimers()
      }
    })

    it('does not emit again when unchanged, and keeps the usage through status changes', async () => {
      vi.useFakeTimers()
      try {
        const x = withContext(async () => usage)
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'Stop', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        const n = x.updates.length
        x.m.handleHook({ sessionId: id, name: 'Stop' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.updates).toHaveLength(n)
        x.m.handleHook({ sessionId: id, name: 'UserPromptSubmit' })
        expect(x.m.list()[0]).toMatchObject({ status: 'working', context: usage })
      } finally {
        vi.useRealTimers()
      }
    })

    it('reads at SessionStart, and drops the figure when the transcript changes', async () => {
      vi.useFakeTimers()
      try {
        const x = withContext(async (p) => (p === 'old.jsonl' ? usage : null))
        const { id } = x.m.launch(dir, 'resume', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'SessionStart', transcriptPath: 'old.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.m.list()[0]).toMatchObject({ status: 'idle', context: usage })
        x.m.handleHook({ sessionId: id, name: 'SessionStart', transcriptPath: 'new.jsonl' })
        expect(x.m.list()[0].context).toBeUndefined()
        expect(x.updates.at(-1)?.context).toBeUndefined()
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.m.list()[0].context).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    })

    it('does nothing without a transcript path, on a failed read, or after close', async () => {
      vi.useFakeTimers()
      try {
        const x = withContext(async () => {
          throw new Error('unreadable')
        })
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'Stop' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.readContext).not.toHaveBeenCalled()
        x.m.handleHook({ sessionId: id, name: 'Stop', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.readContext).toHaveBeenCalledTimes(1)
        expect(x.m.list()[0].context).toBeUndefined()
        x.m.handleHook({ sessionId: id, name: 'Stop' })
        await x.m.close(id)
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.readContext).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })
  })
  describe('subagents', () => {
    const kid = () => ({
      id: 'k1',
      type: 'Explore',
      description: 'Find lookups',
      status: 'working' as const,
      startedAt: 1000
    })
    /** As Claude Code reports it once it stops: for good, or to wait on its own background work. */
    const stopped = () => ({ ...kid(), status: 'finished' as const, endedAt: 2000 })
    function withKids(list: () => SubagentInfo[]) {
      const c2 = setup()
      const listSubagents = vi.fn(async (_p: string, _since: number) => list())
      const readSubagentTranscript = vi.fn(async (_p: string, _id: string) => ({
        entries: [{ kind: 'task' as const, text: 'Find lookups' }],
        context: null
      }))
      const m = new SessionManager({ ...c2.deps, listSubagents, readSubagentTranscript })
      return { ...c2, m, listSubagents, readSubagentTranscript }
    }

    it('lists them after a subagent hook, with the launch time as the cutoff', async () => {
      vi.useFakeTimers()
      try {
        const x = withKids(() => [kid()])
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'SubagentStart', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.listSubagents).toHaveBeenCalledWith('T.jsonl', 1000)
        expect(x.m.list()[0].subagents).toEqual([kid()])
        expect(x.updates.at(-1)?.subagents).toEqual([kid()])
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps looking while one is running, and drops it and stops once it has finished', async () => {
      vi.useFakeTimers()
      try {
        let running = true
        const x = withKids(() => [running ? kid() : stopped()])
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'SubagentStart', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.listSubagents).toHaveBeenCalledTimes(1)
        x.m.tick()
        expect(x.listSubagents).toHaveBeenCalledTimes(1) // read a moment ago
        running = false
        x.advance(SUBAGENT_POLL_MS)
        x.m.tick()
        await vi.advanceTimersByTimeAsync(0)
        expect(x.listSubagents).toHaveBeenCalledTimes(2)
        expect(x.m.list()[0].subagents).toEqual([])
        const n = x.updates.length
        x.advance(SUBAGENT_POLL_MS)
        x.m.tick()
        await vi.advanceTimersByTimeAsync(0)
        expect(x.listSubagents).toHaveBeenCalledTimes(2)
        expect(x.updates).toHaveLength(n)
      } finally {
        vi.useRealTimers()
      }
    })

    it('a subagent that stopped to wait on its own background work is still a working child', async () => {
      vi.useFakeTimers()
      try {
        const c2 = setup()
        let waiting = true
        const m = new SessionManager({
          ...c2.deps,
          listSubagents: async () => [stopped()],
          readShells: async (file, prev) => ({
            file,
            offset: (prev?.offset ?? 0) + 1,
            carry: Buffer.alloc(0),
            scan: {
              pending: new Map(),
              stopping: new Map(),
              shells: new Map(),
              waiting: new Set(waiting ? ['k1'] : [])
            }
          })
        })
        const { id } = m.launch(dir, 'new', 80, 24)
        m.handleHook({ sessionId: id, name: 'SubagentStop', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(m.list()[0].subagents).toEqual([kid()])
        expect(m.isBusy(id)).toBe(true)

        // it reported again: now it has finished, and nothing keeps the session busy
        waiting = false
        c2.advance(SUBAGENT_POLL_MS)
        m.tick()
        await vi.advanceTimersByTimeAsync(0)
        expect(m.list()[0].subagents).toEqual([])
        expect(m.isBusy(id)).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    it('serves a transcript only for a subagent it has listed', async () => {
      vi.useFakeTimers()
      try {
        const x = withKids(() => [kid()])
        const { id } = x.m.launch(dir, 'new', 80, 24)
        expect(await x.m.subagentTranscript(id, 'k1')).toEqual({ entries: [], context: null })
        x.m.handleHook({ sessionId: id, name: 'SubagentStart', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(await x.m.subagentTranscript(id, 'other')).toEqual({ entries: [], context: null })
        expect(await x.m.subagentTranscript(id, 'k1')).toEqual({
          entries: [{ kind: 'task', text: 'Find lookups' }],
          context: null
        })
        expect(x.readSubagentTranscript).toHaveBeenCalledTimes(1)
        expect(x.readSubagentTranscript).toHaveBeenCalledWith('T.jsonl', 'k1')
      } finally {
        vi.useRealTimers()
      }
    })

    it('still reads a subagent that has finished', async () => {
      vi.useFakeTimers()
      try {
        let running = true
        const x = withKids(() => [running ? kid() : stopped()])
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'SubagentStart', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        running = false
        x.advance(SUBAGENT_POLL_MS)
        x.m.tick()
        await vi.advanceTimersByTimeAsync(0)
        expect(x.m.list()[0].subagents).toEqual([])
        expect(await x.m.subagentTranscript(id, 'k1')).toEqual({
          entries: [{ kind: 'task', text: 'Find lookups' }],
          context: null
        })
        expect(x.readSubagentTranscript).toHaveBeenCalledWith('T.jsonl', 'k1')
      } finally {
        vi.useRealTimers()
      }
    })

    it('still reads a child of the previous conversation after /clear', async () => {
      vi.useFakeTimers()
      try {
        const x = withKids(() => [])
        x.listSubagents.mockImplementation(async (p: string) => (p === 'T.jsonl' ? [kid()] : []))
        const { id } = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: id, name: 'SubagentStart', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        x.m.handleHook({ sessionId: id, name: 'SessionStart', transcriptPath: 'new.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.listSubagents).toHaveBeenLastCalledWith('new.jsonl', 1000)
        expect(await x.m.subagentTranscript(id, 'k1')).toEqual({
          entries: [{ kind: 'task', text: 'Find lookups' }],
          context: null
        })
        expect(x.readSubagentTranscript).toHaveBeenLastCalledWith('T.jsonl', 'k1')
        expect(await x.m.subagentTranscript(id, 'other')).toEqual({ entries: [], context: null })
      } finally {
        vi.useRealTimers()
      }
    })

    it('drops its subagents when the session ends, and on /clear', async () => {
      vi.useFakeTimers()
      try {
        const x = withKids(() => [kid()])
        const a = x.m.launch(dir, 'new', 80, 24)
        x.m.handleHook({ sessionId: a.id, name: 'SubagentStart', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        x.m.handleHook({ sessionId: a.id, name: 'SessionStart', transcriptPath: 'new.jsonl' })
        expect(x.m.list()[0].subagents).toBeUndefined()
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.m.list()[0].subagents).toEqual([kid()])
        x.ptys[0].exitCb()
        expect(x.m.list()[0].subagents).toEqual([])
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('background shells', () => {
    const record: ShellRecord = {
      id: 'bshell001',
      command: 'npm test',
      description: 'Run the tests',
      startedAt: 1500
    }
    const agent = {
      id: 'k1',
      type: 'Explore',
      description: 'Find',
      status: 'working' as const,
      startedAt: 1000
    }

    it('still reads a background shell that has finished', async () => {
      vi.useFakeTimers()
      try {
        const c2 = setup()
        let running = true
        const readShells = async (
          file: string,
          prev: ShellTail | undefined
        ): Promise<ShellTail> => ({
          file,
          offset: (prev?.offset ?? 0) + 1,
          carry: Buffer.alloc(0),
          scan: {
            pending: new Map(),
            stopping: new Map(),
            shells: new Map(running ? [['bshell001', record]] : []),
            waiting: new Set()
          }
        })
        const readShellOutput = vi.fn<(s: ShellRecord) => Promise<{ kind: 'out'; text: string }[]>>(
          async () => [{ kind: 'out', text: 'ok' }]
        )
        const m = new SessionManager({
          ...c2.deps,
          listSubagents: async () => [],
          readShells,
          readShellOutput
        })
        const { id } = m.launch(dir, 'new', 80, 24)
        m.handleHook({ sessionId: id, name: 'PostToolUse', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(m.list()[0].subagents).toHaveLength(1)
        running = false
        m.handleHook({ sessionId: id, name: 'Stop' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(m.list()[0].subagents).toEqual([])
        expect(await m.subagentTranscript(id, 'bshell001')).toEqual({
          entries: [{ kind: 'out', text: 'ok' }],
          context: null
        })
        expect(readShellOutput).toHaveBeenCalledWith(record)
        expect(await m.subagentTranscript(id, 'nope')).toEqual({ entries: [], context: null })
      } finally {
        vi.useRealTimers()
      }
    })

    it('lists shells with the subagents, reads on from where it was, and shows their output', async () => {
      vi.useFakeTimers()
      try {
        const c2 = setup()
        let running = true
        const readShells = vi.fn(
          async (
            file: string,
            prev: ShellTail | undefined,
            _since: number
          ): Promise<ShellTail> => ({
            file,
            offset: (prev?.offset ?? 0) + 1,
            carry: Buffer.alloc(0),
            scan: {
              pending: new Map(),
              stopping: new Map(),
              shells: new Map(running ? [['bshell001', record]] : []),
              waiting: new Set()
            }
          })
        )
        const readShellOutput = vi.fn(async (_s: ShellRecord) => [
          { kind: 'out' as const, text: 'ok' }
        ])
        const m = new SessionManager({
          ...c2.deps,
          listSubagents: async () => [agent],
          readSubagentTranscript: async () => ({
            entries: [{ kind: 'task' as const, text: 'Find' }],
            context: { tokens: 5000, model: 'claude-opus-5-5' }
          }),
          readShells,
          readShellOutput
        })
        const { id } = m.launch(dir, 'new', 80, 24)
        m.handleHook({ sessionId: id, name: 'PostToolUse', transcriptPath: 'T.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(readShells).toHaveBeenCalledWith('T.jsonl', undefined, 1000)
        expect(m.list()[0].subagents).toEqual([
          agent,
          {
            id: 'bshell001',
            kind: 'shell',
            type: 'shell',
            description: 'Run the tests',
            status: 'working',
            startedAt: 1500
          }
        ])
        expect(await m.subagentTranscript(id, 'bshell001')).toEqual({
          entries: [{ kind: 'out', text: 'ok' }],
          context: null
        })
        expect(readShellOutput).toHaveBeenCalledWith(record)
        expect(await m.subagentTranscript(id, 'k1')).toEqual({
          entries: [{ kind: 'task', text: 'Find' }],
          context: { tokens: 5000, model: 'claude-opus-5-5' }
        })

        // a shell that has ended is no longer a child
        running = false
        m.handleHook({ sessionId: id, name: 'Stop' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(readShells.mock.calls[1][1]?.offset).toBe(1)
        expect(m.list()[0].subagents).toEqual([agent])
        // it stays readable: the pane keeps showing it
        expect(await m.subagentTranscript(id, 'bshell001')).toEqual({
          entries: [{ kind: 'out', text: 'ok' }],
          context: null
        })

        // another conversation: what was found no longer applies
        m.handleHook({ sessionId: id, name: 'SessionStart', transcriptPath: 'new.jsonl' })
        expect(m.list()[0].subagents).toBeUndefined()
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(readShells).toHaveBeenLastCalledWith('new.jsonl', undefined, 1000)
        // but its children stay readable: a finished pane keeps showing them
        expect(await m.subagentTranscript(id, 'bshell001')).toEqual({
          entries: [{ kind: 'out', text: 'ok' }],
          context: null
        })
        expect(readShellOutput).toHaveBeenLastCalledWith(record)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('saved sessions', () => {
    const conv = '5c991203-bf36-446f-8051-5245bb9d2662'
    const transcript = `C:\\Users\\x\\.claude\\projects\\p\\${conv}.jsonl`
    function withSaved() {
      const c2 = setup()
      const saves: unknown[][] = []
      const m = new SessionManager({ ...c2.deps, onSavedChanged: (list) => saves.push(list) })
      return { ...c2, m, saves }
    }

    it('lists open sessions in order, with the conversation once it is known', () => {
      const x = withSaved()
      const a = x.m.launch(dir, 'new', 80, 24)
      x.m.launch({ ...dir, name: 'Other', path: 'C:\\other' }, 'new', 80, 24)
      expect(x.saves.at(-1)).toEqual([
        { dirName: dir.name, dirPath: dir.path, agent: 'claude' },
        { dirName: 'Other', dirPath: 'C:\\other', agent: 'claude' }
      ])
      const n = x.saves.length
      x.m.handleHook({ sessionId: a.id, name: 'SessionStart', transcriptPath: transcript })
      expect(x.saves).toHaveLength(n + 1)
      expect(x.m.saved()[0]).toEqual({
        dirName: dir.name,
        dirPath: dir.path,
        agent: 'claude',
        conversationId: conv,
        transcriptPath: transcript
      })
      x.m.handleHook({ sessionId: a.id, name: 'Stop', transcriptPath: transcript })
      expect(x.saves).toHaveLength(n + 1)
    })

    it('drops a session that is closed or has ended', async () => {
      const x = withSaved()
      const a = x.m.launch(dir, 'new', 80, 24)
      x.m.launch(dir, 'new', 80, 24)
      await x.m.close(a.id)
      expect(x.saves.at(-1)).toHaveLength(1)
      x.ptys[1].exitCb()
      expect(x.saves.at(-1)).toEqual([])
    })

    it('keeps the list when the app shuts down', async () => {
      const x = withSaved()
      x.m.launch(dir, 'new', 80, 24)
      x.m.launch(dir, 'new', 80, 24)
      const n = x.saves.length
      await x.m.closeAll()
      expect(x.saves).toHaveLength(n)
      expect(x.saves.at(-1)).toHaveLength(2)
    })

    it('a restore reopens the given conversation and remembers it at once', () => {
      const x = withSaved()
      x.m.launch({ name: 'Alpha', path: 'C:\\alpha' }, 'resume', 80, 24, conv)
      expect(x.saves.at(-1)).toEqual([
        { dirName: 'Alpha', dirPath: 'C:\\alpha', agent: 'claude', conversationId: conv }
      ])
    })

    it('reopens the session closed last: same folder, agent and conversation, once', async () => {
      const x = withSaved()
      const a = x.m.launch({ name: 'Alpha', path: 'C:\\alpha' }, 'new', 80, 24)
      x.m.handleHook({ sessionId: a.id, name: 'SessionStart', transcriptPath: transcript })
      await x.m.close(a.id)
      const back = await x.m.reopen(a.id, 100, 30)
      expect(back).toMatchObject({ dirName: 'Alpha', dirPath: 'C:\\alpha', agentId: 'claude' })
      expect(back?.id).not.toBe(a.id)
      expect(x.calls[1].args.at(-1)).toBe(`claude-resume-${conv}`)
      expect(x.calls[1].opts).toMatchObject({ cwd: 'C:\\alpha', cols: 100, rows: 30 })
      expect(x.m.saved()).toEqual([
        { dirName: 'Alpha', dirPath: 'C:\\alpha', agent: 'claude', conversationId: conv }
      ])
      expect(await x.m.reopen(a.id, 100, 30)).toBeNull()
      expect(x.calls).toHaveLength(2)
    })

    it('opens a saved session as a new one when nothing was said in it (no transcript yet)', () => {
      const x = withSaved()
      x.deps.fileExists.mockImplementation((p: string) => p !== transcript)
      x.m.launchSaved(
        {
          dirName: 'Alpha',
          dirPath: 'C:\\alpha',
          conversationId: conv,
          transcriptPath: transcript
        },
        80,
        24
      )
      expect(x.calls[0].args.at(-1)).toBe('claude-new')
      expect(x.deps.fileExists).toHaveBeenCalledWith(transcript)
    })

    it('resumes a saved session whose transcript is there, or that was saved without its path', () => {
      const x = withSaved()
      x.m.launchSaved(
        {
          dirName: 'Alpha',
          dirPath: 'C:\\alpha',
          conversationId: conv,
          transcriptPath: transcript
        },
        80,
        24
      )
      x.m.launchSaved({ dirName: 'Alpha', dirPath: 'C:\\alpha', conversationId: conv }, 80, 24)
      expect(x.calls.map((call) => call.args.at(-1))).toEqual([
        `claude-resume-${conv}`,
        `claude-resume-${conv}`
      ])
    })

    it('undoing the close of a session nothing was said in opens a new one', async () => {
      const x = withSaved()
      const a = x.m.launch({ name: 'Alpha', path: 'C:\\alpha' }, 'new', 80, 24)
      x.m.handleHook({ sessionId: a.id, name: 'SessionStart', transcriptPath: transcript })
      await x.m.close(a.id)
      x.deps.fileExists.mockReturnValue(false)
      await x.m.reopen(a.id, 80, 24)
      expect(x.calls[1].args.at(-1)).toBe('claude-new')
    })

    it('reopens a session without a known conversation as a new one, and only the last closed', async () => {
      const x = withSaved()
      const a = x.m.launch(dir, 'new', 80, 24)
      const b = x.m.launch(dir, 'new', 80, 24)
      await x.m.close(a.id)
      await x.m.close(b.id)
      expect(await x.m.reopen(a.id, 80, 24)).toBeNull()
      expect(await x.m.reopen(b.id, 80, 24)).toMatchObject({ dirPath: dir.path })
      expect(x.calls[2].args.at(-1)).toBe('claude-new')
    })

    it('a reopen waits until the closed session has ended', async () => {
      const x = withSaved()
      const a = x.m.launch(dir, 'new', 80, 24)
      let release: () => void = () => {}
      x.deps.killTree.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve
          })
      )
      const closing = x.m.close(a.id)
      const reopening = x.m.reopen(a.id, 80, 24)
      await vi.waitFor(() => expect(x.deps.killTree).toHaveBeenCalled())
      expect(x.calls).toHaveLength(1)
      release()
      await closing
      expect(await reopening).not.toBeNull()
      expect(x.calls).toHaveLength(2)
    })

    it('a session that could not be ended is not reopened: its agent may still be running', async () => {
      const x = withSaved()
      const a = x.m.launch(dir, 'new', 80, 24)
      x.deps.killTree.mockRejectedValueOnce(new Error('boom'))
      await expect(x.m.close(a.id)).rejects.toThrow('boom')
      await expect(x.m.reopen(a.id, 80, 24)).rejects.toThrow('may still be running')
      expect(x.calls).toHaveLength(1)
    })

    it('a session whose kill failed is reopened once its terminal has exited', async () => {
      const x = withSaved()
      const a = x.m.launch(dir, 'new', 80, 24)
      x.deps.killTree.mockImplementationOnce(async () => {
        x.ptys[0].exitCb()
        throw new Error('boom')
      })
      await expect(x.m.close(a.id)).rejects.toThrow('boom')
      expect(await x.m.reopen(a.id, 80, 24)).not.toBeNull()
      expect(x.calls).toHaveLength(2)
    })

    it('nothing can be reopened after the app has shut down', async () => {
      const x = withSaved()
      const a = x.m.launch(dir, 'new', 80, 24)
      await x.m.closeAll()
      expect(await x.m.reopen(a.id, 80, 24)).toBeNull()
    })

    it('a failing save does not break launching', () => {
      const c2 = setup()
      const m = new SessionManager({
        ...c2.deps,
        onSavedChanged: () => {
          throw new Error('disk full')
        }
      })
      const err = vi.spyOn(console, 'error').mockImplementation(() => {})
      expect(() => m.launch(dir, 'new', 80, 24)).not.toThrow()
      err.mockRestore()
    })
  })

  describe('context usage across a change of conversation', () => {
    it('a read of the old transcript that ends after the change is dropped', async () => {
      vi.useFakeTimers()
      try {
        const c2 = setup()
        let finishOld: (u: { tokens: number; model: string }) => void = () => {}
        const readContext = vi.fn(
          (p: string) =>
            new Promise<{ tokens: number; model: string } | null>((resolve) => {
              if (p === 'OLD.jsonl') finishOld = resolve
              else resolve(null)
            })
        )
        const m = new SessionManager({ ...c2.deps, readContext })
        const { id } = m.launch(dir, 'new', 80, 24)
        m.handleHook({ sessionId: id, name: 'Stop', transcriptPath: 'OLD.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        m.handleHook({ sessionId: id, name: 'SessionStart', transcriptPath: 'NEW.jsonl' })
        finishOld({ tokens: 999, model: 'claude-fable-5-2' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(m.list()[0].context).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('git state', () => {
    const main = { branch: 'main', detached: false, changes: 0, ahead: 0, behind: 0 }
    function withGit(read: () => typeof main | null) {
      const c2 = setup()
      const readGit = vi.fn(async (_dir: string) => read())
      const m = new SessionManager({ ...c2.deps, readGit })
      return { ...c2, m, readGit }
    }

    it('is read at launch, after a turn and on a timer, and emitted only when it changes', async () => {
      vi.useFakeTimers()
      try {
        let state: typeof main | null = main
        const x = withGit(() => state)
        const { id } = x.m.launch(dir, 'new', 80, 24)
        await vi.advanceTimersByTimeAsync(0)
        expect(x.readGit).toHaveBeenCalledWith(dir.path)
        expect(x.m.list()[0].git).toEqual(main)
        const n = x.updates.length

        x.m.handleHook({ sessionId: id, name: 'Stop' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(x.readGit).toHaveBeenCalledTimes(2)
        expect(x.updates.filter((u) => u.git !== undefined)).toHaveLength(
          x.updates.length - (n - 1)
        )

        state = { ...main, branch: 'feat/x', changes: 2 }
        x.m.tick()
        expect(x.readGit).toHaveBeenCalledTimes(2) // read a moment ago
        x.advance(GIT_POLL_MS)
        x.m.tick()
        await vi.advanceTimersByTimeAsync(0)
        expect(x.readGit).toHaveBeenCalledTimes(3)
        expect(x.m.list()[0].git).toMatchObject({ branch: 'feat/x', changes: 2 })
      } finally {
        vi.useRealTimers()
      }
    })

    it('reads one at a time: hooks during a read lead to one more read, not one each', async () => {
      vi.useFakeTimers()
      try {
        const c2 = setup()
        const done: ((g: typeof main) => void)[] = []
        const readGit = vi.fn((_dir: string) => new Promise<typeof main>((r) => done.push(r)))
        const m = new SessionManager({ ...c2.deps, readGit })
        const { id } = m.launch(dir, 'new', 80, 24)
        for (let i = 0; i < 3; i++) {
          m.handleHook({ sessionId: id, name: 'PostToolUse' })
          await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        }
        expect(readGit).toHaveBeenCalledTimes(1)
        done[0](main)
        await vi.advanceTimersByTimeAsync(0)
        expect(readGit).toHaveBeenCalledTimes(2)
        done[1]({ ...main, changes: 4 })
        await vi.advanceTimersByTimeAsync(0)
        expect(readGit).toHaveBeenCalledTimes(2)
        expect(m.list()[0].git).toMatchObject({ changes: 4 })
      } finally {
        vi.useRealTimers()
      }
    })

    it('a read that fails keeps what was shown', async () => {
      vi.useFakeTimers()
      try {
        let fail = false
        const c2 = setup()
        const readGit = vi.fn(async (_dir: string) => {
          if (fail) throw new Error('timed out')
          return main
        })
        const m = new SessionManager({ ...c2.deps, readGit })
        const { id } = m.launch(dir, 'new', 80, 24)
        await vi.advanceTimersByTimeAsync(0)
        fail = true
        m.handleHook({ sessionId: id, name: 'Stop' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(readGit).toHaveBeenCalledTimes(2)
        expect(m.list()[0].git).toEqual(main)
      } finally {
        vi.useRealTimers()
      }
    })

    it('a folder that is not a repository is remembered as null', async () => {
      const x = withGit(() => null)
      x.m.launch(dir, 'new', 80, 24)
      await new Promise((r) => setTimeout(r, 0))
      expect(x.m.list()[0].git).toBeNull()
    })
  })

  describe('reorder', () => {
    it('lists and saves the sessions in the given order', () => {
      const x = setup()
      const saved: string[][] = []
      const m = new SessionManager({
        ...x.deps,
        onSavedChanged: (list) => saved.push(list.map((s) => s.dirName))
      })
      const a = m.launch({ name: 'a', path: 'C:\\a' }, 'new', 80, 24).id
      const b = m.launch({ name: 'b', path: 'C:\\b' }, 'new', 80, 24).id
      const c = m.launch({ name: 'c', path: 'C:\\c' }, 'new', 80, 24).id

      m.reorder([c, 'unknown', a])
      expect(m.list().map((s) => s.id)).toEqual([c, a, b])
      expect(saved.at(-1)).toEqual(['c', 'a', 'b'])
    })
  })

  describe('agents', () => {
    const codex: AgentAdapter = {
      id: 'codex',
      label: 'Codex',
      reportsStatus: true,
      prepare() {},
      command: (m, conversationId) => `codex-${conversationId ?? m}`,
      transcriptRoots: () => [],
      latestContext: () => null
    }

    it('says whether a session of a given agent is running', async () => {
      const x = setup()
      const m = new SessionManager({ ...x.deps, adapters: [...x.deps.adapters, codex] })
      const first = m.launch(dir, 'new', 80, 24)
      const second = m.launch(dir, 'new', 80, 24, undefined, 'codex')
      expect(m.runs(first.id, 'claude')).toBe(true)
      expect(m.runs(first.id, 'codex')).toBe(false)
      expect(m.runs(second.id, 'claude')).toBe(false)
      expect(m.runs('nope', 'claude')).toBe(false)
      await m.close(first.id)
      expect(m.runs(first.id, 'claude')).toBe(false)
    })

    it('launches the named agent, the first one by default, and saves which it was', () => {
      const x = setup()
      const m = new SessionManager({ ...x.deps, adapters: [...x.deps.adapters, codex] })
      const first = m.launch(dir, 'new', 80, 24)
      const second = m.launch(dir, 'new', 80, 24, undefined, 'codex')
      expect(first).toMatchObject({ agentId: 'claude', agentLabel: 'Claude Code' })
      expect(second).toMatchObject({ agentId: 'codex', agentLabel: 'Codex' })
      expect(x.calls.map((c) => c.args.at(-1))).toEqual(['claude-new', 'codex-new'])
      expect(m.saved().map((s) => s.agent)).toEqual(['claude', 'codex'])
    })

    it('refuses an agent it does not know', () => {
      const x = setup()
      const m = new SessionManager(x.deps)
      expect(() => m.launch(dir, 'new', 80, 24, undefined, 'other')).toThrow(/Unknown agent/)
      expect(x.calls).toHaveLength(0)
    })

    it("reads context with the session's own agent", async () => {
      vi.useFakeTimers()
      try {
        const x = setup()
        const readContext = vi.fn(async (_p: string, _a: AgentAdapter) => ({
          tokens: 5,
          model: '',
          window: 100
        }))
        const m = new SessionManager({
          ...x.deps,
          adapters: [...x.deps.adapters, codex],
          readContext
        })
        const { id } = m.launch(dir, 'new', 80, 24, undefined, 'codex')
        m.handleHook({ sessionId: id, name: 'Stop', transcriptPath: 'C:\\t\\rollout.jsonl' })
        await vi.advanceTimersByTimeAsync(CONTEXT_READ_DELAY_MS)
        expect(readContext).toHaveBeenCalledWith('C:\\t\\rollout.jsonl', codex)
        expect(m.list()[0].context).toEqual({ tokens: 5, model: '', window: 100 })
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
