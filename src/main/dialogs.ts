import { BrowserWindow, dialog } from 'electron'

/**
 * Asks before ending busy sessions: a warning with `confirmLabel` and Cancel, Cancel the default.
 * Resolves true when the user picked `confirmLabel`.
 */
export async function confirmBusy(
  win: BrowserWindow | null,
  message: string,
  confirmLabel: string
): Promise<boolean> {
  const opts = {
    type: 'warning' as const,
    message,
    buttons: [confirmLabel, 'Cancel'],
    defaultId: 1,
    cancelId: 1
  }
  const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
  return r.response === 0
}
