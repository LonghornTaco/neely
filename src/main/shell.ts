/** The shell a session runs in, and how it is told to run the agent. */
export interface SessionShell {
  file: string
  /** The arguments that run `command`; the shell exits with it, with its exit code. */
  args(command: string): string[]
}

/** Used when the SHELL variable is not set; the default shell of macOS. */
const FALLBACK_SHELL = '/bin/zsh'

/**
 * Windows: PowerShell 7 when installed, otherwise Windows PowerShell. Elsewhere: the user's own
 * shell, started as a login and interactive shell so their profile (and with it PATH) applies.
 * No shell is left behind when the agent quits: the agent the shell starts is the one neely
 * gave its hooks to, and one typed in by hand afterwards would run without them.
 */
export function resolveShell(
  onPath: (exe: string) => boolean,
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env
): SessionShell {
  if (platform === 'win32')
    return {
      file: onPath('pwsh.exe') ? 'pwsh.exe' : 'powershell.exe',
      args: (command) => ['-NoLogo', '-Command', command]
    }
  const file = env.SHELL || FALLBACK_SHELL
  return {
    file,
    args: (command) => ['-l', '-i', '-c', command]
  }
}
