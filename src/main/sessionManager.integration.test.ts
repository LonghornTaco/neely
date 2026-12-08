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

const adapter: AgentAdapter = {
  id: 'claude',
  label: 'Fake',
  reportsStatus: false,
  prepare: () => {},
  // means the same in PowerShell and in a POSIX shell
  command: () => 'echo am-ok',
  transcriptRoots: () => [],
  latestContext: () => null
}

describe('SessionManager with real node-pty', () => {
  it('streams shell output, then kills the shell process on close', async () => {
    let data = ''
    const removed: string[] = []
    const realFactory = createPtyFactory()
    const pids: number[] = []
    const manager = new SessionManager({
      ptyFactory: (...a) => {
        const p = realFactory(...a)
        pids.push(p.pid)
        return p
      },
      shell: resolveShell((exe) => existsOnPath(exe, process.env.PATH)),
      adapters: [adapter],
      wait: async () => {},
      secret: 's',
      baseEnv: definedEnv(process.env),
      now: () => Date.now(),
      dirExists: () => true,
      fileExists: () => true,
      killTree: killProcessTree,
      emitData: (_id, d) => {
        data += d
      },
      emitUpdated: () => {},
      emitRemoved: (id) => removed.push(id)
    })

    const info = manager.launch({ id: 'd', name: 'tmp', path: process.cwd() }, 'new', 100, 30)
    const deadline = Date.now() + 20000
    while (!data.includes('am-ok') && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 100))
    expect(data).toContain('am-ok')

    // The shell stays open after the command, so the pid is still running.
    const pid = pids[0]
    expect(pidAlive(pid)).toBe(true)

    await manager.close(info.id)
    expect(removed).toEqual([info.id])
    expect(manager.list()).toEqual([])
    await new Promise((r) => setTimeout(r, 500))
    expect(pidAlive(pid)).toBe(false)
  }, 40000)
})
