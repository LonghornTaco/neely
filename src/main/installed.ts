import { AGENTS, type AgentKind } from '@shared/agents'
import { existsOnPath } from './ipcValidation'

/** How a command-line tool can be installed on Windows: a program, or an npm-style shim. */
const WINDOWS_EXTENSIONS = ['.exe', '.cmd', '.bat', '.ps1']
/** Elsewhere a program has no extension. */
const NO_EXTENSION = ['']

/**
 * The agents whose program is on PATH, in the order of AGENTS. PATH is the app's own, read when
 * the app started, which is also what its sessions run with.
 */
export function installedAgents(
  pathVar: string | undefined,
  onPath: (exe: string, pathVar: string | undefined) => boolean = existsOnPath,
  platform: NodeJS.Platform = process.platform
): AgentKind[] {
  const extensions = platform === 'win32' ? WINDOWS_EXTENSIONS : NO_EXTENSION
  return AGENTS.filter((a) => extensions.some((ext) => onPath(a.command + ext, pathVar))).map(
    (a) => a.id
  )
}
