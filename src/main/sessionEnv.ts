// The environment hosted sessions start with. No runtime imports: scripts/e2e.mjs imports this
// file directly (Node strips the types), so the marker list exists in one place only.

/**
 * Variables a running Claude Code session sets for its own children. When the app is started from
 * inside a Claude Code session (for example `npm run dev` run by Claude), hosted sessions would
 * inherit them and run as child sessions with transcript saving off, so `/resume` could not see
 * them. Only these exact names are removed: user settings such as CLAUDE_CODE_USE_BEDROCK,
 * CLAUDE_CODE_GIT_BASH_PATH, CLAUDE_EFFORT or CLAUDE_CONFIG_DIR are kept.
 */
export const SESSION_MARKER_VARS: readonly string[] = [
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_PID',
  'AI_AGENT'
]

const MARKERS = new Set(SESSION_MARKER_VARS.map((k) => k.toUpperCase()))

/** process.env with undefined values dropped. */
export function definedEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) if (v !== undefined) out[k] = v
  return out
}

/** A copy of `env` without the parent-session markers (names compared case-insensitively). */
export function stripSessionMarkers(env: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) if (!MARKERS.has(k.toUpperCase())) out[k] = v
  return out
}

/** The base environment for every hosted session: defined values, no parent-session markers. */
export function sessionBaseEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return stripSessionMarkers(definedEnv(env))
}
