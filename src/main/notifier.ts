import type { Settings } from '@shared/settings'
import type { SessionId, SessionInfo, Status } from '@shared/types'

/** A status must hold this long before it is announced, so a brief flicker says nothing. */
export const NOTIFY_SETTLE_MS = 1000
/** The same session is not announced for the same status again within this time. */
export const NOTIFY_COOLDOWN_MS = 60_000

export interface Notice {
  sessionId: SessionId
  title: string
  body: string
  silent: boolean
}

export interface NotifierDeps {
  now(): number
  settings(): Settings
  /** True while the app window has the keyboard: the tiles already show what changed. */
  windowFocused(): boolean
  show(notice: Notice): void
}

type Announced = 'waiting' | 'finished'

const TEXT: Record<Announced, { setting: keyof Settings; title: string; body: string }> = {
  waiting: {
    setting: 'notifyNeedsInput',
    title: 'needs input',
    body: 'The agent is waiting for you.'
  },
  finished: { setting: 'notifyFinished', title: 'finished', body: 'The agent has finished.' }
}

function announced(status: Status): status is Announced {
  return status === 'waiting' || status === 'finished'
}

interface Tracked {
  status: Status
  timer?: ReturnType<typeof setTimeout>
  lastShown: Partial<Record<Announced, number>>
}

/**
 * Decides when a session's status change deserves a desktop notification: it turned to Needs
 * input or Finished, stayed there for a moment, the app window is not focused, the matching
 * setting is on, and the same thing was not announced for that session a moment ago.
 */
export class Notifier {
  private tracked = new Map<SessionId, Tracked>()

  constructor(private deps: NotifierDeps) {}

  update(info: SessionInfo): void {
    const t = this.tracked.get(info.id) ?? { status: 'idle' as Status, lastShown: {} }
    this.tracked.set(info.id, t)
    const status: Status = info.ended ? 'idle' : info.status
    if (status === t.status) return
    t.status = status
    clearTimeout(t.timer)
    t.timer = undefined
    if (!announced(status)) return
    t.timer = setTimeout(() => {
      t.timer = undefined
      this.announce(info, t, status)
    }, NOTIFY_SETTLE_MS)
  }

  remove(id: SessionId): void {
    clearTimeout(this.tracked.get(id)?.timer)
    this.tracked.delete(id)
  }

  private announce(info: SessionInfo, t: Tracked, status: Announced): void {
    const { deps } = this
    if (this.tracked.get(info.id) !== t || t.status !== status || deps.windowFocused()) return
    const text = TEXT[status]
    let settings: Settings
    try {
      settings = deps.settings()
    } catch {
      return
    }
    if (!settings[text.setting]) return
    const last = t.lastShown[status]
    if (last !== undefined && deps.now() - last < NOTIFY_COOLDOWN_MS) return
    t.lastShown[status] = deps.now()
    deps.show({
      sessionId: info.id,
      title: `${info.dirName} ${text.title}`,
      body: text.body,
      silent: !settings.notifySound
    })
  }
}
