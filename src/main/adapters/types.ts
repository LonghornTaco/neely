import type { LaunchMode } from '@shared/types'

export interface AgentAdapter {
  id: string
  label: string
  /** true if the agent reports status through hooks (a fresh session starts idle) */
  readonly reportsStatus: boolean
  /** Write any files the adapter needs. */
  prepare(ctx: { dataDir: string; port: number }): void
  /** PowerShell command text that starts the agent. */
  command(mode: LaunchMode): string
}
