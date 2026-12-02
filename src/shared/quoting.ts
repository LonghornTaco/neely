/** Quote a string as a PowerShell single-quoted literal. */
export function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`
}

// Target is Claude's prompt input, not a shell: only whitespace triggers double quotes.
/** Space-join dropped paths, wrapping any that contain whitespace in double quotes. */
export function quoteDroppedPaths(paths: string[]): string {
  return paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ')
}

/** Quote a string as a POSIX shell (sh, zsh, bash) single-quoted literal. */
export function shQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`
}
