import { describe, expect, it } from 'vitest'
import { resolveShell } from './shell'

describe('resolveShell', () => {
  it('prefers pwsh.exe when on PATH', () => {
    const r = resolveShell(() => true)
    expect(r.file).toBe('pwsh.exe')
    expect(r.baseArgs).toEqual(['-NoLogo', '-NoExit', '-Command'])
  })
  it('falls back to powershell.exe', () => {
    expect(resolveShell(() => false).file).toBe('powershell.exe')
  })
})
