import { agentDef, type AgentKind } from '@shared/agents'
import type { LaunchMode } from '@shared/types'
import type { AgentAdapter } from './types'

/**
 * Agents that are only started, with nothing attached: no hooks, so status comes from terminal
 * output alone (output flowing is Working, quiet is Needs input, never Finished), and there is
 * no context meter and no conversation to reopen on restore. The commands are from each tool's
 * `--help`; a mode an agent has no command for is not offered in the launcher.
 */
const COMMANDS = {
  copilot: { new: 'copilot', continue: 'copilot --continue', resume: 'copilot --resume' },
  cursor: {
    new: 'cursor-agent',
    continue: 'cursor-agent --continue',
    resume: 'cursor-agent --resume'
  },
  // `grok --resume` without an id reopens the latest session; the picker is /resume inside it.
  grok: { new: 'grok', continue: 'grok --continue' },
  hermes: { new: 'hermes', continue: 'hermes --continue' }
} satisfies Partial<Record<AgentKind, Partial<Record<LaunchMode, string>>>>

export type PlainAgent = keyof typeof COMMANDS

export function createPlainAdapter(id: PlainAgent): AgentAdapter {
  const { label } = agentDef(id)
  const commands: Partial<Record<LaunchMode, string>> = COMMANDS[id]
  return {
    id,
    label,
    reportsStatus: false,
    prepare: () => undefined, // nothing to write: no hooks
    command(mode: LaunchMode) {
      const command = commands[mode]
      if (!command) throw new Error(`${label} has no "${mode}" start`)
      return command
    },
    transcriptRoots: () => [],
    latestContext: () => null
  }
}

export function createPlainAdapters(): AgentAdapter[] {
  return (Object.keys(COMMANDS) as PlainAgent[]).map(createPlainAdapter)
}
