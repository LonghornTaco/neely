import type { AgentKind } from '@shared/agents'
import type { ContextUsage } from '@shared/context'
import type { LaunchMode } from '@shared/types'

/** Every session gets its id and a secret of its own in these variables; its hooks send them back. */
export const SESSION_ENV = 'NEELY_SESSION'
export const SECRET_ENV = 'NEELY_SECRET'
export const SESSION_HEADER = 'X-Neely-Session'
export const SECRET_HEADER = 'X-Neely-Secret'
/**
 * A session's SessionStart hook says in this header how the session signs in: STORED_SIGN_IN
 * alone when nothing in its environment replaces the sign-in Claude Code stored where the app
 * looks for it, with a letter after it for each variable that does, and one more when its home
 * folder is not the app's. Only that much is sent, never a variable's value.
 */
export const SIGN_IN_HEADER = 'X-Neely-Sign-In'
export const STORED_SIGN_IN = 'stored'
/** Path on the hook server that takes a session's status line input and replies with it. */
export const STATUS_ROUTE = 'status'

export interface AgentAdapter {
  id: AgentKind
  label: string
  /** true if the agent reports status through hooks (a fresh session starts idle) */
  readonly reportsStatus: boolean
  /** Write any files the adapter needs. */
  prepare(ctx: { dataDir: string; port: number }): void
  /**
   * Command text for the session's shell that starts the agent. With a conversation id it reopens that
   * conversation, whatever the mode.
   */
  command(mode: LaunchMode, conversationId?: string): string
  /** The folders the agent keeps its transcripts in; transcripts are only read from these. */
  transcriptRoots(home: string, env: Record<string, string | undefined>): string[]
  /** Finds the latest context usage in the lines of one of its transcripts (oldest first). */
  latestContext(lines: string[]): ContextUsage | null
}
