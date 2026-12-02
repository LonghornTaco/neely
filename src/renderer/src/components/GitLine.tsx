import { syncText, type GitInfo } from '@shared/git'

/**
 * The branch of a session's folder, with a chip for uncommitted changes and the commits ahead of
 * and behind its upstream. `null` is a folder that is not a repository; `undefined` (not read
 * yet) keeps the line's height but shows nothing.
 */
export function GitLine({ git }: { git: GitInfo | null | undefined }): React.JSX.Element {
  if (git === undefined) return <div className="git-line" />
  if (git === null) return <div className="git-line none">Not a git repository</div>
  const sync = syncText(git)
  const changes = `${git.changes} ${git.changes === 1 ? 'change' : 'changes'}`
  const label = [
    git.detached ? `Detached at ${git.branch}` : `Branch ${git.branch}`,
    git.changes > 0 ? `${changes} not committed` : '',
    git.ahead > 0 ? `${git.ahead} ahead` : '',
    git.behind > 0 ? `${git.behind} behind` : ''
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <div className="git-line" title={label} aria-label={label}>
      <svg
        aria-hidden="true"
        width="12"
        height="12"
        viewBox="0 0 14 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      >
        <circle cx="4" cy="3" r="1.6" />
        <circle cx="4" cy="11" r="1.6" />
        <circle cx="10" cy="4.5" r="1.6" />
        <path d="M4 4.6v4.8M10 6.1c0 2.2-2 2.6-6 3.3" />
      </svg>
      <span className="git-branch" aria-hidden="true">
        {git.detached ? `${git.branch} (detached)` : git.branch}
      </span>
      {git.changes > 0 && (
        <span className="git-changes" aria-hidden="true">
          {changes}
        </span>
      )}
      {sync && (
        <span className="git-sync" aria-hidden="true">
          {sync}
        </span>
      )}
    </div>
  )
}
