import { execFileSync } from 'child_process'
import { describe, expect, it } from 'vitest'
import { createPtyFactory, killProcessTree } from './pty'
import { SessionManager } from './sessionManager'
import { resolveShell } from './shell'
import { existsOnPath } from './ipcValidation'
import { definedEnv } from './sessionEnv'
import type { AgentAdapter } from './adapters/types'

function pidAlive(pid: number): boolean {
  if (process.platform !== 'win32') {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
    encoding: 'utf8'
  })
  return out.includes(`"${pid}"`)
}

/** An agent that prints a line, then runs for `seconds` (none: quits at once). */
const adapter = (seconds?: number): AgentAdapter => ({
  id: 'claude',
  label: 'Fake',
  reportsStatus: false,
  prepare: () => {},
  // echo means the same in PowerShell and in a POSIX shell
  command: () =>
    seconds === undefined
      ? 'echo am-ok'
      : `echo am-ok; ${process.platform === 'win32' ? 'Start-Sleep' : 'sleep'} ${seconds}`,
  transcriptRoots: () => [],
  latestContext: () => null
})

function managerWith(
  agent: AgentAdapter,
  pids: number[],
  removed: string[],
  onData: (d: string) => void
): SessionManager {
  const realFactory = createPtyFactory()
  return new SessionManager({
    ptyFactory: (...a) => {
      const p = realFactory(...a)
      pids.push(p.pid)
      return p
    },
    shell: resolveShell((exe) => existsOnPath(exe, process.env.PATH)),
    adapters: [agent],
    wait: async () => {},
    secret: 's',
    baseEnv: definedEnv(process.env),
    now: () => Date.now(),
    dirExists: () => true,
    fileExists: () => true,
    killTree: killProcessTree,
    emitData: (_id, d) => onData(d),
    emitUpdated: () => {},
    emitRemoved: (id) => removed.push(id)
  })
}

describe('SessionManager with real node-pty', () => {
  it('streams shell output, then kills the shell process on close', async () => {
    let data = ''
    const removed: string[] = []
    const pids: number[] = []
    const manager = managerWith(adapter(30), pids, removed, (d) => (data += d))

    const info = manager.launch({ id: 'd', name: 'tmp', path: process.cwd() }, 'new', 100, 30)
    const deadline = Date.now() + 20000
    while (!data.includes('am-ok') && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 100))
    expect(data).toContain('am-ok')

    // The agent is still running, so the shell is too.
    const pid = pids[0]
    expect(pidAlive(pid)).toBe(true)

    await manager.close(info.id)
    expect(removed).toEqual([info.id])
    expect(manager.list()).toEqual([])
    await new Promise((r) => setTimeout(r, 500))
    expect(pidAlive(pid)).toBe(false)
  }, 40000)

  it('closes the session when the agent quits by itself', async () => {
    const removed: string[] = []
    const manager = managerWith(adapter(), [], removed, () => {})
    const info = manager.launch({ id: 'd', name: 'tmp', path: process.cwd() }, 'new', 100, 30)
    const deadline = Date.now() + 20000
    while (removed.length === 0 && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 100))
    expect(removed).toEqual([info.id])
    expect(manager.list()).toEqual([])
  }, 40000)
})
