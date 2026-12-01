import crypto from 'crypto'
import http from 'http'
import type { AddressInfo } from 'net'
import { extractTranscriptPath } from '@shared/context'
import { SECRET_HEADER, SESSION_HEADER } from './adapters/claude'

/** Only the start of a hook body is kept: enough to find transcript_path, never the tool input. */
const BODY_KEEP = 64 * 1024

export interface HookEvent {
  sessionId: string
  name: string
  notificationType?: string
  /** Where Claude Code says this session's transcript is. Not validated here. */
  transcriptPath?: string
}

function secretMatches(expected: string, given: string | undefined): boolean {
  if (given === undefined) return false
  const a = crypto.createHash('sha256').update(expected).digest()
  const b = crypto.createHash('sha256').update(given).digest()
  return crypto.timingSafeEqual(a, b)
}

function header(req: http.IncomingMessage, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()]
  return Array.isArray(v) ? v[0] : v
}

export function startHookServer(opts: {
  secret: string
  onEvent(e: HookEvent): void
}): Promise<{ port: number; address: string; close(): Promise<void> }> {
  if (!opts.secret) return Promise.reject(new Error('startHookServer requires a non-empty secret'))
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
    if (parts[0] !== 'hook' || parts.length < 2 || parts.length > 3) return reply(404)
    if (!secretMatches(opts.secret, header(req, SECRET_HEADER))) return reply(403)
    const sessionId = header(req, SESSION_HEADER)
    if (!sessionId) return reply(400)

    const event: HookEvent = { sessionId, name: parts[1] }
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
