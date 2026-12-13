import fs from 'fs'
import path from 'path'
import { agentLabel } from '@shared/agents'
import { latestContext } from '@shared/context'
import type { LaunchMode } from '@shared/types'
import { POWERSHELL, type ShellDialect } from '../dialect'
import {
  SECRET_ENV,
  SECRET_HEADER,
  SESSION_ENV,
  SESSION_HEADER,
  SIGN_IN_HEADER,
  STATUS_ROUTE,
  STORED_SIGN_IN,
  type AgentAdapter
} from './types'

const SETTINGS_FILE = 'claude-hooks.json'
const PLAIN_EVENTS = [
  'SessionEnd',
  'UserPromptSubmit',
  'Stop',
  'StopFailure',
  'SubagentStart',
  'SubagentStop'
]
const TOOL_EVENTS = ['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest']
const NOTIFICATION_TYPES = [
  'permission_prompt',
  'idle_prompt',
  'elicitation_dialog',
  'agent_needs_input'
]

/**
 * The variables that make Claude Code sign in with something other than the sign-in it stored
 * in the default place, each with the letter that reports it (see SIGN_IN_HEADER).
 */
const SIGN_IN_OVERRIDES: [name: string, flag: string][] = [
  ['CLAUDE_CONFIG_DIR', 'd'],
  ['CLAUDE_CODE_OAUTH_TOKEN', 'o'],
  ['CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR', 'f'],
  ['ANTHROPIC_AUTH_TOKEN', 'a'],
  ['ANTHROPIC_API_KEY', 'k'],
  ['CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR', 'p'],
  ['ANTHROPIC_BASE_URL', 'u'],
  ['CLAUDE_CODE_USE_BEDROCK', 'b'],
  ['CLAUDE_CODE_USE_VERTEX', 'v'],
  ['CLAUDE_CODE_USE_FOUNDRY', 'y'],
  // With this set Claude Code hides the variables above from the commands it runs, the hook
  // included: that none of them shows then says nothing.
  ['CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', 's']
]

/** The letter that reports a home folder other than the app's. */
const HOME_FLAG = 'h'

function handler(port: number, suffix: string): unknown {
  return {
    type: 'http',
    url: `http://127.0.0.1:${port}/hook/${suffix}`,
    headers: { [SESSION_HEADER]: `$${SESSION_ENV}`, [SECRET_HEADER]: `$${SECRET_ENV}` },
    allowedEnvVars: [SESSION_ENV, SECRET_ENV],
    timeout: 5
  }
}

/**
 * Claude Code runs only command hooks for SessionStart, so this one forwards the hook's JSON
 * (stdin) to the hook server with curl, which ships with Windows and macOS. On Windows
 * PowerShell is named explicitly because the default shell depends on whether Git Bash is
 * installed. It prints nothing, so nothing is added to the session's context. Compaction is
 * left out: it can happen mid-turn, and SessionStart means Idle.
 *
 * The hook runs in the session's own environment and in a known shell, so it is also where the
 * session says how it signs in (see SIGN_IN_HEADER).
 */
function sessionStartGroup(port: number, d: ShellDialect, home: string | undefined): unknown {
  const signIn = [
    STORED_SIGN_IN,
    ...SIGN_IN_OVERRIDES.map(([name, flag]) => d.whenSet(name, flag)),
    // The stored sign-in is looked for under the app's home folder. A session with another one
    // has another sign-in; when the app's is not given, no session can vouch for it.
    home === undefined ? HOME_FLAG : d.whenNot(d.homeVar, home, HOME_FLAG)
  ].join('')
  const headers = [
    `${SESSION_HEADER}: ${d.envVar(SESSION_ENV)}`,
    `${SECRET_HEADER}: ${d.envVar(SECRET_ENV)}`,
    `${SIGN_IN_HEADER}: ${signIn}`,
    'Content-Type: application/json'
  ]
    .map((h) => `-H "${h}"`)
    .join(' ')
  return {
    matcher: 'startup|resume|clear',
    hooks: [
      {
        type: 'command',
        ...(d.hookShell ? { shell: d.hookShell } : {}),
        timeout: 5,
        command: `${d.stdinPipe}${d.curl} -s -m 3 -o ${d.devNull} -X POST ${headers} --data-binary '@-' http://127.0.0.1:${port}/hook/SessionStart`
      }
    ]
  }
}

export function buildHookSettings(
  port: number,
  userHooks: Record<string, unknown[]> = {},
  dialect: ShellDialect = POWERSHELL,
  home?: string
): { hooks: Record<string, unknown[]> } {
  const app: Record<string, unknown[]> = {}
  for (const e of PLAIN_EVENTS) app[e] = [{ hooks: [handler(port, e)] }]
  for (const e of TOOL_EVENTS) app[e] = [{ matcher: '*', hooks: [handler(port, e)] }]
  app.Notification = NOTIFICATION_TYPES.map((t) => ({
    matcher: t,
    hooks: [handler(port, `Notification/${t}`)]
  }))
  app.SessionStart = [sessionStartGroup(port, dialect, home)]

  const hooks: Record<string, unknown[]> = {}
  for (const [event, groups] of Object.entries(userHooks)) hooks[event] = [...groups]
  for (const [event, groups] of Object.entries(app))
    hooks[event] = [...(hooks[event] ?? []), ...groups]
  return { hooks }
}

/** A status line as Claude Code settings describe it: a command, plus options such as padding. */
export type StatusLine = { type: 'command'; command: string } & Record<string, unknown>

/** The status line command the user configured in their own Claude Code settings, if any. */
export function readUserStatusLine(configDir: string): StatusLine | null {
  try {
    const settings: unknown = JSON.parse(
      fs.readFileSync(path.join(configDir, 'settings.json'), 'utf8')
    )
    const line = (settings as { statusLine?: Record<string, unknown> } | null)?.statusLine
    if (line?.type !== 'command' || typeof line.command !== 'string' || !line.command.trim())
      return null
    return line as StatusLine
  } catch {
    return null
  }
}

/** curl fills a header from an environment variable since 8.3; the relay below depends on it. */
export function curlCanRelay(versionOutput: string): boolean {
  const m = /^curl (\d+)\.(\d+)/.exec(versionOutput)
  return !!m && (Number(m[1]) > 8 || (Number(m[1]) === 8 && Number(m[2]) >= 3))
}

/**
 * Claude Code gives its status line command the session's real context figures, and nothing else
 * states the window size. So sessions get this status line: curl posts the input to the hook
 * server, which replies with the same input, and that is piped into the status line command the
 * user configured. Their bar looks the same; the app learns the figures. On Windows Claude Code
 * runs it in Git Bash or PowerShell depending on the machine, so the command is written to mean
 * the same in both: curl reads the two variables itself (which needs curl 8.3, see
 * curlCanRelay), and the user's command runs as they wrote it. Where there is one shell, the
 * shell fills the variables in and any curl will do.
 */
export function buildStatusLine(
  port: number,
  user: StatusLine | null,
  d: ShellDialect = POWERSHELL
): StatusLine {
  const headers = [
    [SESSION_HEADER, SESSION_ENV],
    [SECRET_HEADER, SECRET_ENV]
  ]
    .map(([header, env]) =>
      d.oneShell
        ? `-H "${header}: ${d.envVar(env)}"`
        : `--variable %${env} --expand-header "${header}: {{${env}}}"`
    )
    .join(' ')
  const relay = `${d.curl} -s -m 2 -X POST ${headers} -H "Content-Type: application/json" -T - http://127.0.0.1:${port}/${STATUS_ROUTE}`
  return user
    ? { ...user, command: `${relay} | ${user.command}` }
    : { type: 'command', command: `${relay} -o ${d.devNull}` }
}

/**
 * `userStatusLine` turns the status line relay on: it is asked for the user's own status line
 * each time a session starts, so a change to it applies to the next session. `dialect` is the
 * shell the sessions and their hook commands run in, `home` the app's home folder, which a
 * session must share for its sign-in to count as the stored one (see SIGN_IN_HEADER).
 */
export function createClaudeAdapter(
  opts: { userStatusLine?: () => StatusLine | null; dialect?: ShellDialect; home?: string } = {}
): AgentAdapter {
  const d = opts.dialect ?? POWERSHELL
  let settingsPath: string | null = null
  let port = 0
  let written = ''
  const write = (): void => {
    if (!settingsPath) return
    const settings = {
      ...buildHookSettings(port, {}, d, opts.home),
      ...(opts.userStatusLine
        ? { statusLine: buildStatusLine(port, opts.userStatusLine(), d) }
        : {})
    }
    const text = JSON.stringify(settings, null, 2)
    if (text === written) return
    fs.writeFileSync(settingsPath, text)
    written = text
  }
  return {
    id: 'claude',
    label: agentLabel('claude'),
    reportsStatus: true,
    prepare(ctx) {
      fs.mkdirSync(ctx.dataDir, { recursive: true })
      settingsPath = path.join(ctx.dataDir, SETTINGS_FILE)
      port = ctx.port
      write()
    },
    command(mode: LaunchMode, conversationId?: string) {
      if (!settingsPath) throw new Error('ClaudeAdapter.command() called before prepare()')
      write()
      const base = `claude --settings ${d.quote(settingsPath)}`
      if (conversationId) return `${base} --resume ${d.quote(conversationId)}`
      if (mode === 'continue') return `${base} --continue`
      if (mode === 'resume') return `${base} --resume`
      return base
    },
    transcriptRoots: (home, env) =>
      [path.join(home, '.claude'), env.CLAUDE_CONFIG_DIR].filter((r): r is string => !!r),
    latestContext
  }
}
