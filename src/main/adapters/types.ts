import type { LaunchMode } from '@shared/types'

export interface AgentAdapter {
  id: string
  label: string
  /** true if the agent reports status through hooks (a fresh session starts idle) */
  readonly reportsStatus: boolean
  /** Write any files the adapter needs. */
  prepare(ctx: { dataDir: string; port: number }): void
  /**
   * PowerShell command text that starts the agent. With a conversation id it reopens that
   * conversation, whatever the mode.
   */
  command(mode: LaunchMode, conversationId?: string): string
}
