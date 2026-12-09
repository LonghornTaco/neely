import fs from 'fs'
import http from 'http'
import path from 'path'
import type { AddressInfo } from 'net'
import {
  CLI_ROUTES,
  CLI_TOKEN_HEADER,
  findSession,
  type CliSession,
  type CliState
} from './cliProtocol'
import { secretMatches } from './sessionSecret'

/** A focus request names its session in a few characters; anything much longer is refused. */
const BODY_MAX = 4096

export interface CliServerOpts {
  /** What the command must send in CLI_TOKEN_HEADER. */
  token: string
  /** Where the port and token are written for the command (the app's data folder); removed on close. */
  stateFile: string
  platform: NodeJS.Platform
  sessions(): CliSession[]
  /** Brings the window forward on that session. */
  focus(number: number): void
}

/**
 * The local server `neely status` and `neely focus` talk to. It listens on 127.0.0.1 only and
 * answers only requests that carry the token, which is in a file only this user can read. It
 * can list the sessions and bring one forward; it cannot start, type into or close one.
 */
export function startCliServer(
  opts: CliServerOpts
): Promise<{ port: number; close(): Promise<void> }> {
  if (!opts.token) return Promise.reject(new Error('startCliServer requires a non-empty token'))
  const server = http.createServer((req, res) => {
    const reply = (status: number, value: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    let body = ''
    let tooLong = false
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      if (body.length + chunk.length > BODY_MAX) tooLong = true
      else body += chunk
    })
    req.on('end', () => {
      if (req.method !== 'POST') return reply(405, { error: 'POST only' })
      const given = req.headers[CLI_TOKEN_HEADER.toLowerCase()]
      if (!secretMatches(opts.token, Array.isArray(given) ? given[0] : given))
        return reply(403, { error: 'bad token' })
      if (tooLong) return reply(413, { error: 'request too large' })
      const route = (req.url ?? '').split('?')[0]
      if (route === CLI_ROUTES.status) return reply(200, { sessions: opts.sessions() })
      if (route === CLI_ROUTES.focus) {
        let which: unknown
        try {
          which = (JSON.parse(body) as { which?: unknown } | null)?.which
        } catch {
          return reply(400, { error: 'bad request' })
        }
        if (typeof which !== 'string' || !which.trim()) return reply(400, { error: 'bad request' })
        const found = findSession(opts.sessions(), which, opts.platform)
        if (!found.ok) return reply(404, { error: found.error })
        opts.focus(found.session.number)
        return reply(200, { session: found.session })
      }
      return reply(404, { error: 'not found' })
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port
      try {
        writeState(opts.stateFile, { port, token: opts.token })
      } catch (err) {
        server.close()
        reject(err)
        return
      }
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            removeState(opts.stateFile, port)
            server.close(() => done())
            server.closeAllConnections()
          })
      })
    })
  })
}

/** Readable by this user only: the token lets a program list the sessions and switch between them. */
function writeState(file: string, state: CliState): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

/** Removes the file if it is still this run's (a second copy of the app may have written its own). */
function removeState(file: string, port: number): void {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<CliState>
    if (state.port === port) fs.rmSync(file, { force: true })
  } catch {
    // already gone, or not ours to remove
  }
}
