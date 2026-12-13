/**
 * Quote a string as a PowerShell single-quoted literal. PowerShell also takes the typographic
 * single quotes for string delimiters, so they are doubled like the plain one.
 */
export function psQuote(s: string): string {
  return `'${s.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`
}

// Target is Claude's prompt input, not a shell: only whitespace triggers double quotes.
/**
 * Space-join dropped paths, wrapping any that contain whitespace in double quotes. A path with
 * a control character in it (a file name can hold a line break on macOS and Linux) is left out:
 * typed into a prompt, the line break would send whatever came before it.
 */
export function quoteDroppedPaths(paths: string[]): string {
  return (
    paths
      // eslint-disable-next-line no-control-regex
      .filter((p) => !/[\x00-\x1f\x7f]/.test(p))
      .map((p) => (/\s/.test(p) ? `"${p}"` : p))
      .join(' ')
  )
}

/** Quote a string as a POSIX shell (sh, zsh, bash) single-quoted literal. */
export function shQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`
}
