import { execFileSync } from 'node:child_process'

const MARK = '__AM_ENV__'

/** PATH from the output of `env` printed between two marks; null when it is not there. */
export function pathFromEnvOutput(output: string): string | null {
  const parts = output.split(MARK)
  if (parts.length < 3) return null
  const line = parts[1].split('\n').find((l) => l.startsWith('PATH='))
  const value = line?.slice('PATH='.length).trim()
  return value ? value : null
}

/**
 * An app started from the Finder or the Dock does not get the PATH of the user's terminal, so
 * agents installed with npm or Homebrew would not be found. This asks the user's login shell
 * for its PATH. The marks keep whatever a profile prints out of the answer. Null on any failure:
 * the app then keeps the PATH it was started with.
 */
export function loginShellPath(shell: string): string | null {
  try {
    const output = execFileSync(shell, ['-l', '-i', '-c', `echo ${MARK}; env; echo ${MARK}`], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    return pathFromEnvOutput(output)
  } catch {
    return null
  }
}
