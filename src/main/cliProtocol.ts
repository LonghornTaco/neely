import path from 'path'
import { isAgentKind } from '@shared/agents'
import { APP_NAME } from '@shared/appName'
import type { LaunchMode, OpenRequest, SessionInfo, Status } from '@shared/types'

/**
 * What the `neely` command (src/cli) and the app agree on. Opening a folder starts the app with
 * one argument of this form (the app already running gets it through 'second-instance'): the
 * request as hex-encoded JSON, so that no shell or Chromium switch parsing can change it on the
 * way. `status` and `focus` ask the running app over a local HTTP server instead (cliServer.ts),
 * since they need an answer.
 */
export const OPEN_SWITCH = '--neely-open='

const LAUNCH_MODES: readonly LaunchMode[] = ['new', 'continue', 'resume']

export function isOpenRequest(v: unknown): v is OpenRequest {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o.path === 'string' &&
    path.isAbsolute(o.path) &&
    LAUNCH_MODES.includes(o.mode as LaunchMode) &&
    (o.agent === undefined || isAgentKind(o.agent))
  )
}

export function openArg(req: OpenRequest): string {
  return OPEN_SWITCH + Buffer.from(JSON.stringify(req), 'utf8').toString('hex')
}

/** The open request among a command line's arguments, or null when there is none (or it is bad). */
export function openRequestOf(argv: readonly string[]): OpenRequest | null {
  const arg = argv.find((a) => a.toLowerCase().startsWith(OPEN_SWITCH))
  if (!arg) return null
  const hex = arg.slice(OPEN_SWITCH.length)
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) return null
  try {
    const req: unknown = JSON.parse(Buffer.from(hex, 'hex').toString('utf8'))
    return isOpenRequest(req)
      ? { path: req.path, mode: req.mode, ...(req.agent ? { agent: req.agent } : {}) }
      : null
  } catch {
    return null
  }
}

/** The header the command sends the running app's token in. */
export const CLI_TOKEN_HEADER = 'X-Neely-Cli'
export const CLI_ROUTES = { status: '/status', focus: '/focus' } as const

/** Where the running app leaves its port and token for the command: in its own data folder. */
export function cliStateFile(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  home: string
): string {
  const base =
    platform === 'win32'
      ? (env.APPDATA ?? path.join(home, 'AppData', 'Roaming'))
      : platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : (env.XDG_CONFIG_HOME ?? path.join(home, '.config'))
  return path.join(base, APP_NAME, 'cli.json')
}

export interface CliState {
  port: number
  token: string
}

export function isCliState(v: unknown): v is CliState {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o.port === 'number' &&
    Number.isInteger(o.port) &&
    o.port > 0 &&
    o.port < 65536 &&
    typeof o.token === 'string' &&
    o.token.length > 0
  )
}

/** One open session as `neely status` reports it. `number` is what `neely focus` takes. */
export interface CliSession {
  number: number
  name: string
  path: string
  agent: string
  status: Status
  /** Milliseconds since the status last changed. */
  for: number
}

export function cliSessions(list: SessionInfo[], now: number): CliSession[] {
  return list.map((s, i) => ({
    number: i + 1,
    name: s.dirName,
    path: s.dirPath,
    agent: s.agentLabel,
    status: s.status,
    for: Math.max(0, now - s.statusSince)
  }))
}

/** Path comparison as the file system does it: case-insensitive on Windows and macOS. */
function samePath(a: string, b: string, platform: NodeJS.Platform): boolean {
  const norm = (p: string): string => {
    const r = path.resolve(p).replace(/[\\/]+$/, '')
    return platform === 'linux' ? r : r.toLowerCase()
  }
  return norm(a) === norm(b)
}

/**
 * The session `neely focus <which>` means: its number in `neely status`, its folder's name
 * (any case), or its folder's path. A name or path that fits several sessions is an error that
 * lists them, so the user can pick one by number.
 */
export function findSession(
  sessions: CliSession[],
  which: string,
  platform: NodeJS.Platform
): { ok: true; session: CliSession } | { ok: false; error: string } {
  const q = which.trim()
  if (/^\d+$/.test(q)) {
    const s = sessions.find((x) => x.number === Number(q))
    return s ? { ok: true, session: s } : { ok: false, error: `There is no session ${q}.` }
  }
  const byName = sessions.filter((s) => s.name.toLowerCase() === q.toLowerCase())
  const matches = byName.length > 0 ? byName : sessions.filter((s) => samePath(s.path, q, platform))
  if (matches.length === 1) return { ok: true, session: matches[0] }
  if (matches.length === 0) return { ok: false, error: `No open session is called "${q}".` }
  return {
    ok: false,
    error: `${matches.length} sessions match "${q}"; pick one by number:\n${matches
      .map((s) => `  ${s.number}  ${s.path}`)
      .join('\n')}`
  }
}

/** "45s", "12m", "3h", "2d": how long a session has had its status. */
export function shortDuration(ms: number): string {
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86_400)}d`
}

/** The table `neely status` prints. */
export function formatStatus(sessions: CliSession[]): string {
  if (sessions.length === 0) return 'No sessions are open.'
  const rows = [
    ['#', 'STATUS', 'FOR', 'AGENT', 'FOLDER', 'PATH'],
    ...sessions.map((s) => [
      String(s.number),
      s.status,
      shortDuration(s.for),
      s.agent,
      s.name,
      s.path
    ])
  ]
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)))
  return rows
    .map((r) =>
      r
        .map((cell, c) => (c === r.length - 1 ? cell : cell.padEnd(widths[c])))
        .join('  ')
        .trimEnd()
    )
    .join('\n')
}
