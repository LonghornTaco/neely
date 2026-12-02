import path from 'path'
import { agentLabel } from '@shared/agents'
import { latestCodexContext } from '@shared/context'
import { psQuote } from '@shared/quoting'
import type { LaunchMode } from '@shared/types'
import { SECRET_ENV, SECRET_HEADER, SESSION_ENV, SESSION_HEADER, type AgentAdapter } from './types'

/**
 * Codex hooks that are forwarded to the hook server under the same names Claude Code uses.
 * Interrupt (Escape during a turn) and SessionEnd exist since newer Codex versions.
 */
const EVENTS = [
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PermissionRequest',
  'Stop',
  'Interrupt',
  'SessionEnd'
]
/** Codex allows SessionEnd and Interrupt hooks 3 s at most. */
const HOOK_TIMEOUT_S = 3

/**
 * The command of one hook: it posts the hook's JSON (stdin) to the hook server with curl.exe,
 * which ships with Windows. Codex runs hook commands in PowerShell, which fills in the session
 * id and the secret from the session's environment. It prints nothing: Codex adds what a hook
 * prints to the conversation. It is written without quotes or `@` so that it survives being a
 * TOML string inside a PowerShell argument (`-T -` uploads stdin; `--data-binary @-` would not
 * parse in PowerShell).
 */
function hookCommand(port: number, event: string): string {
  return [
    'curl.exe -s -m 2 -o NUL -X POST',
    `-H ${SESSION_HEADER}:$env:${SESSION_ENV}`,
    `-H ${SECRET_HEADER}:$env:${SECRET_ENV}`,
    '-H Content-Type:application/json',
    `-T - http://127.0.0.1:${port}/hook/${event}`
  ].join(' ')
}

/**
 * The hooks as `-c` config overrides ("hooks.Stop=[...]" in TOML), one per event. Given on the
 * command line they apply to this session only and are added to the user's own hooks; nothing in
 * `~/.codex` is edited. Compaction is left out of SessionStart: it can happen mid-turn.
 */
export function codexHookOverrides(port: number): string[] {
  const group = (event: string, matcher = ''): string =>
    `hooks.${event}=[{${matcher}hooks=[{type='command',command='${hookCommand(port, event)}',timeout=${HOOK_TIMEOUT_S}}]}]`
  return [group('SessionStart', "matcher='startup|resume|clear',"), ...EVENTS.map((e) => group(e))]
}

export function createCodexAdapter(): AgentAdapter {
  let flags: string | null = null
  return {
    id: 'codex',
    label: agentLabel('codex'),
    reportsStatus: true,
    prepare({ port }) {
      // Codex only runs hooks it has been told to trust, and hooks given on the command line
      // cannot be trusted ahead of time, so trust is waived for the sessions the app starts.
      flags = [
        '--dangerously-bypass-hook-trust',
        ...codexHookOverrides(port).map((o) => `-c ${psQuote(o)}`)
      ].join(' ')
    },
    command(mode: LaunchMode, conversationId?: string) {
      if (!flags) throw new Error('CodexAdapter.command() called before prepare()')
      if (conversationId) return `codex resume ${psQuote(conversationId)} ${flags}`
      if (mode === 'continue') return `codex resume --last ${flags}`
      if (mode === 'resume') return `codex resume ${flags}`
      return `codex ${flags}`
    },
    transcriptRoots: (home, env) => [env.CODEX_HOME || path.join(home, '.codex')],
    latestContext: latestCodexContext
  }
}
