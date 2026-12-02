import fs from 'fs'
import path from 'path'
import { agentLabel } from '@shared/agents'
import { latestContext } from '@shared/context'
import type { LaunchMode } from '@shared/types'
import { psQuote } from '@shared/quoting'
import { SECRET_ENV, SECRET_HEADER, SESSION_ENV, SESSION_HEADER, type AgentAdapter } from './types'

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
 * (stdin) to the hook server with curl.exe, which ships with Windows. PowerShell is named
 * explicitly because the default shell depends on whether Git Bash is installed. It prints
 * nothing, so nothing is added to the session's context. Compaction is left out: it can happen
 * mid-turn, and SessionStart means Idle.
 */
function sessionStartGroup(port: number): unknown {
  const headers = [
    `${SESSION_HEADER}: $env:${SESSION_ENV}`,
    `${SECRET_HEADER}: $env:${SECRET_ENV}`,
    'Content-Type: application/json'
  ]
    .map((h) => `-H "${h}"`)
    .join(' ')
  return {
    matcher: 'startup|resume|clear',
    hooks: [
      {
        type: 'command',
        shell: 'powershell',
        timeout: 5,
        command: `$input | curl.exe -s -m 3 -o NUL -X POST ${headers} --data-binary '@-' http://127.0.0.1:${port}/hook/SessionStart`
      }
    ]
  }
}

export function buildHookSettings(
  port: number,
  userHooks: Record<string, unknown[]> = {}
): { hooks: Record<string, unknown[]> } {
  const app: Record<string, unknown[]> = {}
  for (const e of PLAIN_EVENTS) app[e] = [{ hooks: [handler(port, e)] }]
  for (const e of TOOL_EVENTS) app[e] = [{ matcher: '*', hooks: [handler(port, e)] }]
  app.Notification = NOTIFICATION_TYPES.map((t) => ({
    matcher: t,
    hooks: [handler(port, `Notification/${t}`)]
  }))
  app.SessionStart = [sessionStartGroup(port)]

  const hooks: Record<string, unknown[]> = {}
  for (const [event, groups] of Object.entries(userHooks)) hooks[event] = [...groups]
  for (const [event, groups] of Object.entries(app))
    hooks[event] = [...(hooks[event] ?? []), ...groups]
  return { hooks }
}

export function createClaudeAdapter(): AgentAdapter {
  let settingsPath: string | null = null
  return {
    id: 'claude',
    label: agentLabel('claude'),
    reportsStatus: true,
    prepare({ dataDir, port }) {
      fs.mkdirSync(dataDir, { recursive: true })
      const file = path.join(dataDir, SETTINGS_FILE)
      fs.writeFileSync(file, JSON.stringify(buildHookSettings(port), null, 2))
      settingsPath = file
    },
    command(mode: LaunchMode, conversationId?: string) {
      if (!settingsPath) throw new Error('ClaudeAdapter.command() called before prepare()')
      const base = `claude --settings ${psQuote(settingsPath)}`
      if (conversationId) return `${base} --resume ${psQuote(conversationId)}`
      if (mode === 'continue') return `${base} --continue`
      if (mode === 'resume') return `${base} --resume`
      return base
    },
    transcriptRoots: (home, env) =>
      [path.join(home, '.claude'), env.CLAUDE_CONFIG_DIR].filter((r): r is string => !!r),
    latestContext
  }
}
