import { AGENTS, type AgentKind } from '@shared/agents'
import { existsOnPath } from './ipcValidation'

/** How a command-line tool can be installed on Windows: a program, or an npm-style shim. */
const EXTENSIONS = ['.exe', '.cmd', '.bat', '.ps1']

/**
 * The agents whose program is on PATH, in the order of AGENTS. PATH is the app's own, read when
 * the app started, which is also what its sessions run with.
 */
export function installedAgents(
  pathVar: string | undefined,
  onPath: (exe: string, pathVar: string | undefined) => boolean = existsOnPath
): AgentKind[] {
  return AGENTS.filter((a) => EXTENSIONS.some((ext) => onPath(a.command + ext, pathVar))).map(
    (a) => a.id
  )
}
