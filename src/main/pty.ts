import { execFile } from 'child_process'
import * as nodePty from 'node-pty'
import type { PtyFactory } from './sessionManager'

/** The real node-pty backed factory for SessionManager. */
export const createPtyFactory = (): PtyFactory => (file, args, opts) => {
  const p = nodePty.spawn(file, args, {
    name: 'xterm-256color',
    cols: opts.cols,
    rows: opts.rows,
    cwd: opts.cwd,
    env: opts.env
  })
  return {
    pid: p.pid,
    onData: (cb) => {
      p.onData(cb)
    },
    onExit: (cb) => {
      p.onExit(({ exitCode }) => cb(exitCode))
    },
    write: (d) => p.write(d),
    resize: (c, r) => p.resize(c, r),
    kill: () => p.kill()
  }
}

/**
 * `pid` and every process below it, from the output of `ps -A -o pid=,ppid=` (one "pid ppid"
 * pair per line). The process itself comes first.
 */
export function processTree(psOutput: string, pid: number): number[] {
  const children = new Map<number, number[]>()
  for (const line of psOutput.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line)
    if (!m) continue
    const [child, parent] = [Number(m[1]), Number(m[2])]
    children.set(parent, [...(children.get(parent) ?? []), child])
  }
  const tree = [pid]
  const seen = new Set(tree)
  for (let i = 0; i < tree.length; i++)
    for (const child of children.get(tree[i]) ?? [])
      if (!seen.has(child)) {
        seen.add(child)
        tree.push(child)
      }
  return tree
}

/**
 * A shell puts each command it runs in a process group of its own, so killing the shell's group
 * would miss the agent: the tree is read from `ps` and each process is killed.
 */
function killPosixTree(pid: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('ps', ['-A', '-o', 'pid=,ppid='], (err, stdout) => {
      if (err) return reject(err)
      for (const p of processTree(stdout, pid)) {
        try {
          process.kill(p, 'SIGKILL')
        } catch {
          // already gone
        }
      }
      resolve()
    })
  })
}

const TASKKILL_NOT_FOUND = 128

/** Kill a process and all of its descendants. */
export function killProcessTree(
  pid: number,
  platform: NodeJS.Platform = process.platform
): Promise<void> {
  if (platform !== 'win32') return killPosixTree(pid)
  return new Promise((resolve, reject) => {
    // windowsHide: the packaged app has no console, so taskkill would flash one of its own
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (err) =>
      // 128: no such process. The shell exits with its agent, which may have quit a moment
      // before (asked to exit on close): nothing is left to kill.
      err && err.code !== TASKKILL_NOT_FOUND ? reject(err) : resolve()
    )
  })
}
