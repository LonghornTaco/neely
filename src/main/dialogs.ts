import { randomUUID } from 'node:crypto'
import { BrowserWindow, ipcMain } from 'electron'
import { IPC } from '@shared/types'
import { ConfirmBroker, type ConfirmPrompt } from './confirmBroker'

const broker = new ConfirmBroker(randomUUID)

/** Routes the renderer's answers back to the questions main asked. Call once at startup. */
export function registerConfirmReplies(): void {
  ipcMain.on(IPC.confirmReply, (_e, id: unknown, ok: unknown) => broker.reply(id, ok))
}

/**
 * Asks before ending busy sessions, in the app's own dialog (drawn by the renderer).
 * Resolves true only when the user picked the confirm button; no window means no.
 */
export function confirmBusy(win: BrowserWindow | null, prompt: ConfirmPrompt): Promise<boolean> {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return Promise.resolve(false)
  win.once('closed', () => broker.cancelAll())
  return broker.ask(prompt, (req) => win.webContents.send(IPC.confirmAsk, req))
}
