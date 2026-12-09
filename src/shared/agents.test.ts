import { describe, expect, it } from 'vitest'
import {
  AGENTS,
  DEFAULT_AGENT,
  NO_AGENT,
  agentLabel,
  agentToLaunch,
  isAgentKind,
  pickAgent
} from './agents'

describe('agents', () => {
  it('knows its agents, Claude Code first', () => {
    expect(DEFAULT_AGENT).toBe('claude')
    expect(AGENTS.map((a) => a.id)).toEqual([
      'claude',
      'codex',
      'copilot',
      'cursor',
      'grok',
      'hermes'
    ])
    expect(agentLabel('codex')).toBe('Codex')
    expect(isAgentKind('grok')).toBe(true)
    expect(isAgentKind('other')).toBe(false)
    expect(isAgentKind(null)).toBe(false)
  })

  it('every agent can at least start a new session', () => {
    for (const a of AGENTS) expect(a.modes).toContain('new')
  })
})

describe('pickAgent', () => {
  it('keeps the wanted agent when it is installed, or when that is not known yet', () => {
    expect(pickAgent('codex', ['claude', 'codex'])).toBe('codex')
    expect(pickAgent('grok', null)).toBe('grok')
  })
  it('falls back to the first installed agent', () => {
    expect(pickAgent('grok', ['codex', 'hermes'])).toBe('codex')
  })
  it('is null when nothing is installed', () => {
    expect(pickAgent('claude', [])).toBeNull()
  })
})

describe('agentToLaunch', () => {
  it('uses the agent asked for when it is installed', () => {
    expect(agentToLaunch('codex', 'claude', ['claude', 'codex'], 'new')).toEqual({
      ok: true,
      agent: 'codex'
    })
  })
  it('refuses an agent asked for that is not installed', () => {
    expect(agentToLaunch('codex', 'claude', ['claude'], 'new')).toEqual({
      ok: false,
      error: 'Codex is not installed (not found on PATH).'
    })
  })
  it('otherwise picks as the launcher does', () => {
    expect(agentToLaunch(undefined, 'codex', ['claude'], 'new')).toEqual({
      ok: true,
      agent: 'claude'
    })
    expect(agentToLaunch(undefined, 'claude', [], 'new')).toEqual({ ok: false, error: NO_AGENT })
  })
  it('refuses a mode the agent does not have', () => {
    expect(agentToLaunch('grok', 'claude', null, 'resume')).toEqual({
      ok: false,
      error: 'Grok cannot pick from past conversations.'
    })
  })
})
