import http from 'http'
import type { AddressInfo } from 'net'
import { extractTranscriptPath, parseStatusLine, type StatusReport } from '@shared/context'
import { parseRateLimits, type AccountUsage } from '@shared/usage'
import {
  SECRET_HEADER,
  SESSION_HEADER,
  SIGN_IN_HEADER,
  STATUS_ROUTE,
  STORED_SIGN_IN
} from './adapters/types'
import { secretMatches, sessionSecret } from './sessionSecret'

/**
 * Only the start of a body is kept: enough to find a hook's transcript_path, never its tool
 * input, and many times the size of a status line input (about 1 KB).
 */
const BODY_KEEP = 64 * 1024

export interface HookEvent {
  sessionId: string
  name: string
  notificationType?: string
  /** Where the agent says this session's transcript is. Not validated here. */
  transcriptPath?: string
}

function header(req: http.IncomingMessage, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()]
  return Array.isArray(v) ? v[0] : v
}

/**
 * JSON with every non-ASCII character escaped, so the text survives being piped between programs
 * by a shell that re-encodes it (Windows PowerShell does).
 */
function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-￿]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  )
}

export function startHookServer(opts: {
  /** The run's secret; what a session must send is `sessionSecret(secret, its id)`. */
  secret: string
  onEvent(e: HookEvent): void
  /**
   * A session's status line input arrived (POST /status). The reply is that same input, so the
   * sender can pipe it on to the status line command the user configured.
   */
  onStatus?(sessionId: string, report: StatusReport): void
  /**
   * A status line input carried the account's rate limits. `storedSignIn` is true when the
   * session said at its start that it signs in with what Claude Code stored in the default
   * place (see SIGN_IN_HEADER), false when it said otherwise or has not said. The id is only
   * proven to be one the app gave out: whether that session still runs is for the caller to tell.
   */
  onUsage?(usage: AccountUsage, storedSignIn: boolean, sessionId: string): void
}): Promise<{ port: number; address: string; close(): Promise<void> }> {
  if (!opts.secret) return Promise.reject(new Error('startHookServer requires a non-empty secret'))
  /** The sessions whose latest start reported the stored sign-in. */
  const storedSignIn = new Set<string>()
  const server = http.createServer((req, res) => {
    const reply = (status: number, body = ''): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(body)
    }
    // Always drain the body so the client is never left blocked; keep only its start.
    let bodyStart = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      if (bodyStart.length < BODY_KEEP) bodyStart += chunk.slice(0, BODY_KEEP - bodyStart.length)
    })

    if (req.method !== 'POST') return reply(405)
    const parts = (req.url ?? '').split('?')[0].split('/').filter(Boolean)
    const isStatus = parts.length === 1 && parts[0] === STATUS_ROUTE
    if (!isStatus && (parts[0] !== 'hook' || parts.length < 2 || parts.length > 3))
      return reply(404)
    const sessionId = header(req, SESSION_HEADER)
    if (!sessionId) return reply(400)
    // Each session has a secret of its own: one session's secret does not speak for another.
    if (!secretMatches(sessionSecret(opts.secret, sessionId), header(req, SECRET_HEADER)))
      return reply(403)

    if (isStatus) {
      req.on('end', () => {
        let input: unknown
        try {
          input = JSON.parse(bodyStart)
        } catch {
          return reply(200, bodyStart) // not ours to judge: hand it on as it came
        }
        try {
          const report = parseStatusLine(input)
          if (report) opts.onStatus?.(sessionId, report)
          const usage = parseRateLimits(input)
          if (usage) opts.onUsage?.(usage, storedSignIn.has(sessionId), sessionId)
        } catch (err) {
          console.error('hook onStatus handler threw', err)
        }
        reply(200, asciiJson(input))
      })
      return
    }

    const event: HookEvent = { sessionId, name: parts[1] }
    if (event.name === 'SessionStart' && header(req, SIGN_IN_HEADER) === STORED_SIGN_IN)
      storedSignIn.add(sessionId)
    else if (event.name === 'SessionStart' || event.name === 'SessionEnd')
      storedSignIn.delete(sessionId)
    if (parts[2]) event.notificationType = parts[2]
    req.on('end', () => {
      const transcriptPath = extractTranscriptPath(bodyStart)
      if (transcriptPath) event.transcriptPath = transcriptPath
      try {
        opts.onEvent(event)
      } catch (err) {
        console.error('hook onEvent handler threw', err)
      } finally {
        reply(200, '{}')
      }
    })
  })

  return new Promise((resolve, reject) => {
    // One listener for the server's whole life: before listening an error fails the start;
    // after that it is logged (an unhandled 'error' event would crash the main process).
    let listening = false
    server.on('error', (err) => {
      if (listening) console.error('hook server error', err)
      else reject(err)
    })
    server.listen(0, '127.0.0.1', () => {
      listening = true
      resolve({
        port: (server.address() as AddressInfo).port,
        address: (server.address() as AddressInfo).address,
        close: () =>
          new Promise<void>((res) => {
            server.close(() => res())
            server.closeAllConnections()
          })
      })
    })
  })
}
