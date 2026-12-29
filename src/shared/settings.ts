import { isAgentKind, type AgentKind } from './agents'

/** User options, edited in the settings dialog and stored in config.json. */
export interface Settings {
  /** Reopen the sessions that were open when the app last closed, resuming their conversations. */
  restoreSessions: boolean
  /** Desktop notification when a session turns to Needs input while the app is not focused. */
  notifyNeedsInput: boolean
  /** Desktop notification when a session finishes while the app is not focused. */
  notifyFinished: boolean
  /** Notifications play the system sound. */
  notifySound: boolean
  /** Closing the window keeps the app (and its sessions) running in the system tray. */
  closeToTray: boolean
  /** Quitting while sessions are open asks first: quitting ends them. */
  warnBeforeClose: boolean
  /** New versions are downloaded in the background and installed when the app quits. */
  autoUpdate: boolean
  /** Font size of the terminals, in px. */
  terminalFontSize: number
}

/** The settings that are on or off: the switches of the settings dialog. */
export type SwitchSetting = {
  [K in keyof Settings]: Settings[K] extends boolean ? K : never
}[keyof Settings]

export const MIN_TERMINAL_FONT_SIZE = 10
export const MAX_TERMINAL_FONT_SIZE = 24

/** A terminal font size in whole pixels, within the range the settings offer. */
export function clampTerminalFontSize(px: number): number {
  return Math.min(MAX_TERMINAL_FONT_SIZE, Math.max(MIN_TERMINAL_FONT_SIZE, Math.round(px)))
}

export const DEFAULT_SETTINGS: Settings = {
  restoreSessions: false,
  notifyNeedsInput: true,
  notifyFinished: true,
  notifySound: true,
  closeToTray: true,
  warnBeforeClose: true,
  autoUpdate: true,
  terminalFontSize: 13
}

/** Settings from untrusted input (the config file, the renderer): unknown or bad fields get defaults. */
export function normalizeSettings(v: unknown): Settings {
  const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}
  const out = { ...DEFAULT_SETTINGS }
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const given = o[key]
    if (key === 'terminalFontSize') {
      if (typeof given === 'number' && Number.isFinite(given))
        out[key] = clampTerminalFontSize(given)
    } else if (typeof given === 'boolean') out[key] = given
  }
  return out
}

/** What is remembered about an open session so it can be reopened on the next start. */
export interface SavedSession {
  dirName: string
  dirPath: string
  /** The agent's id for the conversation; absent until the session has reported one. */
  conversationId?: string
  /**
   * Where the agent keeps that conversation. The agent names it when the session starts but only
   * writes it once something has been said: until then there is nothing to resume.
   */
  transcriptPath?: string
  /** Which agent the session runs; absent in lists saved before there was a choice (Claude Code). */
  agent?: AgentKind
}

const CONVERSATION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Conversation ids go on a command line, so only the UUID form the agents use is accepted. */
export function isConversationId(v: unknown): v is string {
  return typeof v === 'string' && CONVERSATION_ID.test(v)
}

/**
 * The conversation id a transcript is named after: "<id>.jsonl" (Claude Code) or
 * "rollout-<time>-<id>.jsonl" (Codex).
 */
export function conversationIdOf(transcriptPath: string): string | undefined {
  const name = transcriptPath.split(/[\\/]/).pop() ?? ''
  if (!/\.jsonl$/i.test(name)) return undefined
  const base = name.replace(/\.jsonl$/i, '')
  const id = base.startsWith('rollout-') ? base.slice(-36) : base
  return isConversationId(id) ? id : undefined
}

/** Keeps the well-formed entries of a saved list; anything else is dropped. */
export function normalizeSavedSessions(v: unknown): SavedSession[] {
  if (!Array.isArray(v)) return []
  const out: SavedSession[] = []
  for (const item of v) {
    if (typeof item !== 'object' || item === null) continue
    const o = item as Record<string, unknown>
    if (typeof o.dirName !== 'string' || !o.dirName) continue
    if (typeof o.dirPath !== 'string' || !o.dirPath) continue
    out.push({
      dirName: o.dirName,
      dirPath: o.dirPath,
      ...(isConversationId(o.conversationId) ? { conversationId: o.conversationId } : {}),
      ...(isConversationId(o.conversationId) &&
      typeof o.transcriptPath === 'string' &&
      o.transcriptPath
        ? { transcriptPath: o.transcriptPath }
        : {}),
      ...(isAgentKind(o.agent) ? { agent: o.agent } : {})
    })
  }
  return out
}
