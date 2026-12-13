import { psQuote, shQuote } from '@shared/quoting'

/**
 * How command text is written for the shell that sessions and hook commands run in: PowerShell
 * on Windows, a POSIX shell (sh, zsh, bash) everywhere else. Everything that differs between
 * the two when building a command is here.
 */
export interface ShellDialect {
  /** Quotes one argument so the shell passes it on unchanged. */
  quote(s: string): string
  /** How the value of an environment variable is written. */
  envVar(name: string): string
  /** Text that, inside a double-quoted string, becomes `flag` when the variable has a value. */
  whenSet(name: string, flag: string): string
  /** The same, for when the variable's value is anything but `value`. */
  whenNot(name: string, value: string, flag: string): string
  /** The variable that names the user's home folder, which is where Claude Code looks for it. */
  homeVar: string
  /** The curl program. On Windows the `.exe` matters: PowerShell has its own `curl` alias. */
  curl: string
  /** Where output nobody reads is sent. */
  devNull: string
  /** Put before a command so it reads the hook's input (stdin). */
  stdinPipe: string
  /** The `shell` a Claude Code command hook names, where the default one varies by machine. */
  hookShell?: string
  /**
   * True when the agent runs every command in this one shell. On Windows Claude Code uses Git
   * Bash or PowerShell depending on the machine, so a command cannot rely on either's syntax.
   */
  oneShell: boolean
}

export const POWERSHELL: ShellDialect = {
  quote: psQuote,
  envVar: (name) => `$env:${name}`,
  whenSet: (name, flag) => `$(if($env:${name}){'${flag}'})`,
  whenNot: (name, value, flag) => `$(if($env:${name} -ne ${psQuote(value)}){'${flag}'})`,
  homeVar: 'USERPROFILE',
  curl: 'curl.exe',
  devNull: 'NUL',
  stdinPipe: '$input | ',
  hookShell: 'powershell',
  oneShell: false
}

export const POSIX: ShellDialect = {
  quote: shQuote,
  envVar: (name) => `$${name}`,
  whenSet: (name, flag) => `\${${name}:+${flag}}`,
  whenNot: (name, value, flag) => `$([ "$${name}" = ${shQuote(value)} ] || echo ${flag})`,
  homeVar: 'HOME',
  curl: 'curl',
  devNull: '/dev/null',
  stdinPipe: '',
  oneShell: true
}

export function dialectFor(platform: NodeJS.Platform): ShellDialect {
  return platform === 'win32' ? POWERSHELL : POSIX
}
