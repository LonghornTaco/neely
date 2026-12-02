import { describe, expect, it } from 'vitest'
import { agentDef } from '@shared/agents'
import { createPlainAdapter, createPlainAdapters } from './plain'

describe('plain adapters', () => {
  it('cover Copilot, Cursor, Grok and Hermes, with status from output only', () => {
    const adapters = createPlainAdapters()
    expect(adapters.map((a) => a.id)).toEqual(['copilot', 'cursor', 'grok', 'hermes'])
    for (const a of adapters) {
      expect(a.reportsStatus).toBe(false)
      expect(a.label).toBe(agentDef(a.id).label)
      expect(a.transcriptRoots('C:\\Users\\me', {})).toEqual([])
      expect(a.latestContext(['{}'])).toBeNull()
    }
  })

  it('have a command for exactly the modes the launcher offers', () => {
    for (const a of createPlainAdapters()) {
      const { command, modes } = agentDef(a.id)
      for (const mode of ['new', 'continue', 'resume'] as const) {
        if (modes.includes(mode)) expect(a.command(mode).split(' ')[0]).toBe(command)
        else expect(() => a.command(mode)).toThrow(/has no/)
      }
    }
  })

  it('start, continue and resume with each tool own flags', () => {
    expect(createPlainAdapter('copilot').command('resume')).toBe('copilot --resume')
    expect(createPlainAdapter('grok').command('continue')).toBe('grok --continue')
    expect(createPlainAdapter('cursor').command('resume')).toBe('cursor-agent --resume')
    expect(createPlainAdapter('hermes').command('new')).toBe('hermes')
  })
})
