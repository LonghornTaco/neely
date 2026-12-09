import { describe, expect, it } from 'vitest'
import { parseArgs } from './args'

describe('parseArgs', () => {
  it('opens the app with nothing given', () => {
    expect(parseArgs([])).toEqual({ kind: 'open', mode: 'new' })
  })

  it('opens a folder, with a mode and an agent', () => {
    expect(parseArgs(['.'])).toEqual({ kind: 'open', folder: '.', mode: 'new' })
    expect(parseArgs(['x', '--continue'])).toEqual({ kind: 'open', folder: 'x', mode: 'continue' })
    expect(parseArgs(['-r', 'x'])).toEqual({ kind: 'open', folder: 'x', mode: 'resume' })
    expect(parseArgs(['x', '--agent', 'Codex'])).toEqual({
      kind: 'open',
      folder: 'x',
      mode: 'new',
      agent: 'codex'
    })
    expect(parseArgs(['x', '--agent=claude', '-c'])).toEqual({
      kind: 'open',
      folder: 'x',
      mode: 'continue',
      agent: 'claude'
    })
  })

  it('refuses what it cannot do', () => {
    expect(parseArgs(['x', '--continue', '--resume']).kind).toBe('error')
    expect(parseArgs(['x', '--agent'])).toMatchObject({ kind: 'error' })
    expect(parseArgs(['x', '--agent', 'nope'])).toMatchObject({ kind: 'error' })
    expect(parseArgs(['x', 'y'])).toMatchObject({ kind: 'error' })
    expect(parseArgs(['--bogus'])).toMatchObject({ kind: 'error' })
    expect(parseArgs(['--continue'])).toMatchObject({ kind: 'error' })
  })

  it('reads the subcommands', () => {
    expect(parseArgs(['status'])).toEqual({ kind: 'status', json: false })
    expect(parseArgs(['status', '--json'])).toEqual({ kind: 'status', json: true })
    expect(parseArgs(['status', 'x'])).toMatchObject({ kind: 'error' })
    expect(parseArgs(['focus', '2'])).toEqual({ kind: 'focus', which: '2' })
    expect(parseArgs(['focus'])).toMatchObject({ kind: 'error' })
    expect(parseArgs(['focus', 'a', 'b'])).toMatchObject({ kind: 'error' })
  })

  it('treats a folder named like a subcommand as a folder when written as a path', () => {
    expect(parseArgs(['./status'])).toEqual({ kind: 'open', folder: './status', mode: 'new' })
  })

  it('answers help and version', () => {
    expect(parseArgs(['--help'])).toEqual({ kind: 'help' })
    expect(parseArgs(['x', '-v'])).toEqual({ kind: 'version' })
  })
})
