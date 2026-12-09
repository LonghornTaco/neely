import { AGENTS, isAgentKind, type AgentKind } from '@shared/agents'
import { APP_NAME } from '@shared/appName'
import type { LaunchMode } from '@shared/types'

/** What one run of the `neely` command is asked to do. */
export type Command =
  | { kind: 'help' }
  | { kind: 'version' }
  /** Start the app, or bring it forward; with a folder, start a session there too. */
  | { kind: 'open'; folder?: string; mode: LaunchMode; agent?: AgentKind }
  | { kind: 'status'; json: boolean }
  | { kind: 'focus'; which: string }
  | { kind: 'error'; message: string }

export const USAGE = `Usage:
  ${APP_NAME} [folder]               Open ${APP_NAME}; with a folder, start a session in it
  ${APP_NAME} <folder> --continue    ... continuing the folder's last conversation
  ${APP_NAME} <folder> --resume      ... choosing from its past conversations
  ${APP_NAME} <folder> --agent <a>   ... with agent <a> instead of the one selected in ${APP_NAME}
  ${APP_NAME} status [--json]        List the open sessions and what they are doing
  ${APP_NAME} focus <which>          Bring ${APP_NAME} forward on a session: its number in
                               status, its folder name or its path
  ${APP_NAME} --version              Print the version

Agents: ${AGENTS.map((a) => a.id).join(', ')}.
A folder called "status" or "focus" is opened as ./status or ./focus.`

const AGENT_LIST = AGENTS.map((a) => a.id).join(', ')

export function parseArgs(argv: readonly string[]): Command {
  const [first, ...rest] = argv
  if (first === 'status') {
    const json = rest.includes('--json')
    const other = rest.find((a) => a !== '--json')
    return other
      ? { kind: 'error', message: `status takes no "${other}".` }
      : { kind: 'status', json }
  }
  if (first === 'focus') {
    if (rest.length !== 1 || !rest[0].trim())
      return { kind: 'error', message: 'focus takes one session: its number, name or path.' }
    return { kind: 'focus', which: rest[0] }
  }

  let folder: string | undefined
  let mode: LaunchMode = 'new'
  let agent: AgentKind | undefined
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-h' || a === '--help') return { kind: 'help' }
    if (a === '-v' || a === '--version') return { kind: 'version' }
    if (a === '-c' || a === '--continue' || a === '-r' || a === '--resume') {
      const next: LaunchMode = a === '-c' || a === '--continue' ? 'continue' : 'resume'
      if (mode !== 'new' && mode !== next)
        return { kind: 'error', message: 'Use --continue or --resume, not both.' }
      mode = next
    } else if (a === '-a' || a === '--agent' || a.startsWith('--agent=')) {
      const value = a.startsWith('--agent=') ? a.slice('--agent='.length) : argv[++i]
      if (!value) return { kind: 'error', message: `--agent needs one of: ${AGENT_LIST}.` }
      const id = value.toLowerCase()
      if (!isAgentKind(id))
        return { kind: 'error', message: `Unknown agent "${value}". Use one of: ${AGENT_LIST}.` }
      agent = id
    } else if (a.startsWith('-') && a !== '-') {
      return { kind: 'error', message: `Unknown option "${a}".` }
    } else if (folder !== undefined) {
      return { kind: 'error', message: 'Give one folder at a time.' }
    } else folder = a
  }
  if (folder === undefined && (mode !== 'new' || agent))
    return { kind: 'error', message: 'Name the folder to start the session in, for example "."' }
  return {
    kind: 'open',
    mode,
    ...(folder !== undefined ? { folder } : {}),
    ...(agent ? { agent } : {})
  }
}
