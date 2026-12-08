import type { AgentKind } from '@shared/agents'
import type { ContextUsage } from '@shared/context'
import type { LaunchMode } from '@shared/types'

/** Every session gets its id and a secret of its own in these variables; its hooks send them back. */
export const SESSION_ENV = 'AGENT_MANAGER_SESSION'
export const SECRET_ENV = 'AGENT_MANAGER_SECRET'
export const SESSION_HEADER = 'X-AM-Session'
export const SECRET_HEADER = 'X-AM-Secret'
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
