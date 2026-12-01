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
      p.onExit(() => cb())
    },
    write: (d) => p.write(d),
    resize: (c, r) => p.resize(c, r),
    kill: () => p.kill()
  }
}

/** Kill a process and all of its descendants (Windows taskkill). */
export function killProcessTree(pid: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], (err) =>
      err ? reject(err) : resolve()
    )
  })
}
