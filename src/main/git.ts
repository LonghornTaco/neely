import { execFile } from 'node:child_process'
import { parseGitStatus, type GitInfo } from '@shared/git'

const TIMEOUT_MS = 5000

/**
 * The arguments of the status call. `core.fsmonitor` is switched off because a repository's own
 * config can set it to a command, which `git status` would then run: looking at a folder must
 * not run what the folder says. `--no-optional-locks` keeps `git status` from refreshing the
 * index, so it never holds the lock an agent's own git command needs.
 */
export const GIT_STATUS_ARGS = [
  '-c',
  'core.fsmonitor=false',
  '--no-optional-locks',
  'status',
  '--porcelain=v2',
  '--branch'
]

/**
 * The git state of a folder, or null if it is not in a repository (or git is missing, or the
 * folder is). Read-only. Rejects when the answer is not known: git took too long or printed too
 * much, which says nothing about whether the folder is a repository.
 */
export function readGitInfo(dir: string, timeoutMs = TIMEOUT_MS): Promise<GitInfo | null> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      GIT_STATUS_ARGS,
      { cwd: dir, timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (!err) return resolve(parseGitStatus(stdout))
        if (err.killed || err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(err)
        resolve(null)
      }
    )
  })
}
