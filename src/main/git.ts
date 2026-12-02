import { execFile } from 'node:child_process'
import { parseGitStatus, type GitInfo } from '@shared/git'

const TIMEOUT_MS = 5000

/**
 * The git state of a folder, or null if it is not in a repository (or git is missing, or the
 * command fails). Read-only: `--no-optional-locks` keeps `git status` from refreshing the index,
 * so it never holds the lock an agent's own git command needs.
 */
export function readGitInfo(dir: string): Promise<GitInfo | null> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['--no-optional-locks', 'status', '--porcelain=v2', '--branch'],
      { cwd: dir, timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => resolve(err ? null : parseGitStatus(stdout))
    )
  })
}
