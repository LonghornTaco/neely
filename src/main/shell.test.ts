import { describe, expect, it } from 'vitest'
import { resolveShell } from './shell'

describe('resolveShell', () => {
  it('prefers pwsh.exe when on PATH', () => {
    const r = resolveShell(() => true, 'win32')
    expect(r.file).toBe('pwsh.exe')
    expect(r.args('claude')).toEqual(['-NoLogo', '-NoExit', '-Command', 'claude'])
  })
  it('falls back to powershell.exe', () => {
    expect(resolveShell(() => false, 'win32').file).toBe('powershell.exe')
  })
  it("uses the user's own shell elsewhere, and leaves an interactive one behind", () => {
    const r = resolveShell(() => false, 'darwin', { SHELL: '/opt/my shells/fish' })
    expect(r.file).toBe('/opt/my shells/fish')
    expect(r.args('claude --continue')).toEqual([
      '-l',
      '-i',
      '-c',
      "claude --continue; exec '/opt/my shells/fish' -i"
    ])
  })
  it('falls back to zsh when SHELL is not set', () => {
    expect(resolveShell(() => false, 'darwin', {}).file).toBe('/bin/zsh')
  })
})
