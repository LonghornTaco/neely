import { shQuote } from '@shared/quoting'

/** The shell a session runs in, and how it is told to run the agent and then stay open. */
export interface SessionShell {
  file: string
  /** The arguments that run `command` and leave an interactive shell behind when it ends. */
  args(command: string): string[]
}

/** Used when the SHELL variable is not set; the default shell of macOS. */
const FALLBACK_SHELL = '/bin/zsh'

/**
 * Windows: PowerShell 7 when installed, otherwise Windows PowerShell, kept open by -NoExit.
 * Elsewhere: the user's own shell, started as a login and interactive shell so their profile
 * (and with it PATH) applies. A POSIX shell has no "stay open" switch, so the command ends by
 * replacing itself with a fresh interactive shell.
 */
export function resolveShell(
  onPath: (exe: string) => boolean,
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env
): SessionShell {
  if (platform === 'win32')
    return {
      file: onPath('pwsh.exe') ? 'pwsh.exe' : 'powershell.exe',
      args: (command) => ['-NoLogo', '-NoExit', '-Command', command]
    }
  const file = env.SHELL || FALLBACK_SHELL
  return {
    file,
    args: (command) => ['-l', '-i', '-c', `${command}; exec ${shQuote(file)} -i`]
  }
}
