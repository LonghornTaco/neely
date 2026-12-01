import type { ConfirmRequest } from '@shared/types'

export type ConfirmPrompt = Omit<ConfirmRequest, 'id'>

/**
 * Tracks confirmations that the renderer is showing. Main asks, the renderer answers by id.
 * Anything that cannot be answered (unknown id, cancelled) resolves false, never true.
 */
export class ConfirmBroker {
  private pending = new Map<string, (ok: boolean) => void>()

  constructor(private newId: () => string) {}

  /** Hands the request to `send` and resolves with the renderer's answer. */
  ask(prompt: ConfirmPrompt, send: (req: ConfirmRequest) => void): Promise<boolean> {
    const id = this.newId()
    return new Promise<boolean>((resolve) => {
      this.pending.set(id, resolve)
      send({ id, ...prompt })
    })
  }

  /** Settles one request. Unknown ids and non-boolean answers are ignored. */
  reply(id: unknown, ok: unknown): void {
    if (typeof id !== 'string' || typeof ok !== 'boolean') return
    const resolve = this.pending.get(id)
    if (!resolve) return
    this.pending.delete(id)
    resolve(ok)
  }

  /** Resolves every open request as "no", for example when the window goes away. */
  cancelAll(): void {
    const open = [...this.pending.values()]
    this.pending.clear()
    open.forEach((resolve) => resolve(false))
  }

  get size(): number {
    return this.pending.size
  }
}
