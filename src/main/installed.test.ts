import { describe, expect, it } from 'vitest'
import { installedAgents } from './installed'

describe('installedAgents', () => {
  const have =
    (...files: string[]) =>
    (exe: string): boolean =>
      files.includes(exe)

  it('lists the agents whose program is on PATH, as a program or a shim', () => {
    expect(
      installedAgents('x', have('claude.exe', 'codex.cmd', 'hermes.ps1', 'other.exe'))
    ).toEqual(['claude', 'codex', 'hermes'])
  })

  it('is empty when none is', () => {
    expect(installedAgents('x', have())).toEqual([])
    expect(installedAgents(undefined)).toEqual([])
  })

  it('finds the agents of this machine through the real PATH', () => {
    // No assertion on which: only that the lookup runs against the real file system.
    expect(Array.isArray(installedAgents(process.env.PATH))).toBe(true)
  })
})
