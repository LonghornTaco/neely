/** The git state of a session's folder, as shown on its tile. */
export interface GitInfo {
  /** Branch name, or the short commit id when no branch is checked out. */
  branch: string
  /** No branch is checked out (detached HEAD). */
  detached: boolean
  /** Files with uncommitted changes, untracked files included. */
  changes: number
  /** Commits not on the upstream branch, and upstream commits not here. 0 without an upstream. */
  ahead: number
  behind: number
}

/**
 * Parses `git status --porcelain=v2 --branch`. Header lines start with "#"; every other
 * non-empty line is one changed, unmerged or untracked path. Null if the output has no branch
 * header (not what git prints for a repository).
 */
export function parseGitStatus(output: string): GitInfo | null {
  let head: string | undefined
  let oid = ''
  let ahead = 0
  let behind = 0
  let changes = 0
  for (const line of output.split(/\r?\n/)) {
    if (line === '') continue
    if (!line.startsWith('#')) {
      if (/^[12u?] /.test(line)) changes++
      continue
    }
    const [, key, ...rest] = line.split(' ')
    if (key === 'branch.head') head = rest.join(' ')
    else if (key === 'branch.oid') oid = rest[0] ?? ''
    else if (key === 'branch.ab') {
      ahead = Math.abs(parseInt(rest[0] ?? '0', 10)) || 0
      behind = Math.abs(parseInt(rest[1] ?? '0', 10)) || 0
    }
  }
  if (head === undefined) return null
  const detached = head === '(detached)'
  // "(initial)" is the oid of a repository with no commits yet
  const branch = detached ? (/^[0-9a-f]{7,}$/i.test(oid) ? oid.slice(0, 7) : 'detached') : head
  return { branch, detached, changes, ahead, behind }
}

/** Same state, as far as the tile can tell. null means "not a repository". */
export function sameGit(a: GitInfo | null | undefined, b: GitInfo | null): boolean {
  if (a === undefined) return false
  if (a === null || b === null) return a === b
  return (
    a.branch === b.branch &&
    a.detached === b.detached &&
    a.changes === b.changes &&
    a.ahead === b.ahead &&
    a.behind === b.behind
  )
}

/** "↑2 ↓1", "↑2", "↓1" or "" when in step with the upstream. */
export function syncText(g: Pick<GitInfo, 'ahead' | 'behind'>): string {
  return [g.ahead > 0 ? `↑${g.ahead}` : '', g.behind > 0 ? `↓${g.behind}` : '']
    .filter(Boolean)
    .join(' ')
}
