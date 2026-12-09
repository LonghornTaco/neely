import type { UpdateView } from '@shared/types'

/** What the Updates tab of the settings shows about the updater, and the button it offers. */
export interface UpdateStatus {
  title: string
  message: string
  /** A spinner: work under way. */
  busy: boolean
  /** The download's progress, 0 to 100. */
  percent?: number
  /** The message is an error from the updater, which can be long. */
  error?: boolean
  action?: { kind: 'check' | 'restart'; label: string }
}

/**
 * The updater's state in words. `app`: the app's name and installed version; `sessions`: how
 * many are open and whether they are reopened on start, for what a restart does to them.
 */
export function updateStatus(
  view: UpdateView,
  app: { name: string; version: string },
  sessions: { open: number; reopened: boolean }
): UpdateStatus {
  if (!view.supported)
    return {
      title: 'Updates are not available',
      message: `This copy of ${app.name} does not update itself: it was built from source, or on macOS without a Developer ID signature.`,
      busy: false
    }
  const { state, result } = view
  switch (state.kind) {
    case 'checking':
      return {
        title: 'Checking for updates...',
        message: `${app.name} ${app.version} is installed.`,
        busy: true
      }
    case 'downloading':
      return {
        title: `Downloading ${app.name} ${state.version}`,
        message: `${state.percent}%`,
        busy: true,
        percent: state.percent
      }
    case 'ready': {
      const ending =
        sessions.open === 0
          ? ''
          : ` Open sessions end, ${sessions.reopened ? 'and are reopened after the restart' : 'and their conversations can be resumed later'}.`
      return {
        title: `${app.name} ${state.version} is ready`,
        message: `Restarting installs it and opens ${app.name} again.${ending} Otherwise it is installed the next time you quit.`,
        busy: false,
        action: { kind: 'restart', label: 'Restart to Update' }
      }
    }
    case 'idle':
      if (result?.kind === 'up-to-date')
        return {
          title: `${app.name} is up to date`,
          message: `Version ${app.version} is the latest.`,
          busy: false,
          action: { kind: 'check', label: 'Check Again' }
        }
      if (result?.kind === 'failed')
        return {
          title: 'Could not check for updates',
          message: result.message,
          busy: false,
          error: true,
          action: { kind: 'check', label: 'Try Again' }
        }
      return {
        title: `${app.name} ${app.version} is installed`,
        message:
          'With automatic updates on, new versions are looked for at the start and every six hours.',
        busy: false,
        action: { kind: 'check', label: 'Check for Updates' }
      }
  }
}
