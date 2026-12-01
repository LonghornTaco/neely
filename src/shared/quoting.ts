/** Quote a string as a PowerShell single-quoted literal. */
export function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`
}

/** Space-join dropped paths, wrapping any that contain whitespace in double quotes. */
export function quoteDroppedPaths(paths: string[]): string {
  return paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ')
}
