import type { LaunchMode } from '@shared/types'

export interface AgentAdapter {
  id: string
  label: string
  /** Write any files the adapter needs. */
  prepare(ctx: { dataDir: string; port: number }): void
  /** PowerShell command text that starts the agent. */
  command(mode: LaunchMode): string
}
