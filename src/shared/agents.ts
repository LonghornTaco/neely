import type { LaunchMode } from './types'

interface AgentDef {
  id: string
  label: string
  /** The program that starts it; looked up on PATH to tell whether the agent is installed. */
  command: string
  /** How a session can be started. Not every agent has a picker of past sessions ("resume"). */
  modes: readonly LaunchMode[]
}

/** The coding agents a session can run. The first is the default. */
export const AGENTS = [
  { id: 'claude', label: 'Claude Code', command: 'claude', modes: ['new', 'continue', 'resume'] },
  { id: 'codex', label: 'Codex', command: 'codex', modes: ['new', 'continue', 'resume'] },
  { id: 'copilot', label: 'Copilot', command: 'copilot', modes: ['new', 'continue', 'resume'] },
  // `agent` is Cursor's own name for it, but Grok installs an agent.exe too.
  {
    id: 'cursor',
    label: 'Cursor',
    command: 'cursor-agent',
    modes: ['new', 'continue', 'resume']
  },
  { id: 'grok', label: 'Grok', command: 'grok', modes: ['new', 'continue'] },
  { id: 'hermes', label: 'Hermes', command: 'hermes', modes: ['new', 'continue'] }
] as const satisfies readonly AgentDef[]

export type AgentKind = (typeof AGENTS)[number]['id']

export const DEFAULT_AGENT: AgentKind = AGENTS[0].id

export function isAgentKind(v: unknown): v is AgentKind {
  return AGENTS.some((a) => a.id === v)
}

export function agentDef(kind: AgentKind): AgentDef {
  return AGENTS.find((a) => a.id === kind)!
}

export function agentLabel(kind: AgentKind): string {
  return agentDef(kind).label
}

/**
 * The agent to launch: the wanted one if it is installed, otherwise the first installed one, or
 * null when none is. `installed` null means "not known yet": the wanted one is used.
 */
export function pickAgent(wanted: AgentKind, installed: AgentKind[] | null): AgentKind | null {
  if (!installed || installed.includes(wanted)) return wanted
  return installed[0] ?? null
}
