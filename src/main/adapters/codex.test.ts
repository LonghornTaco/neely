import { describe, expect, it } from 'vitest'
import { codexHookOverrides, createCodexAdapter } from './codex'

describe('codexHookOverrides', () => {
  const overrides = codexHookOverrides(4321)

  it('has one override per event, each posting to that event on the hook server', () => {
    const events = overrides.map((o) => /^hooks\.(\w+)=/.exec(o)?.[1])
    expect(events).toEqual([
      'SessionStart',
      'UserPromptSubmit',
      'PreToolUse',
      'PostToolUse',
      'PermissionRequest',
      'Stop',
      'Interrupt',
      'SessionEnd'
    ])
    for (const [i, o] of overrides.entries())
      expect(o).toContain(` http://127.0.0.1:4321/hook/${events[i]}',timeout=3}]}]`)
  })

  it('sends the session id and secret from the environment, and the hook JSON from stdin', () => {
    expect(overrides[1]).toContain('-H X-AM-Session:$env:AGENT_MANAGER_SESSION')
    expect(overrides[1]).toContain('-H X-AM-Secret:$env:AGENT_MANAGER_SECRET')
    expect(overrides[1]).toContain('-T - http://')
  })

  it('uses no double quotes or @, which would not survive the command line', () => {
    for (const o of overrides) expect(o).not.toMatch(/["@]/)
  })

  it('does not run SessionStart on compaction', () => {
    expect(overrides[0]).toContain("[{matcher='startup|resume|clear',hooks=")
    expect(overrides[1]).toContain('=[{hooks=')
  })
})

describe('createCodexAdapter', () => {
  const adapter = (): ReturnType<typeof createCodexAdapter> => {
    const a = createCodexAdapter()
    a.prepare({ dataDir: 'unused', port: 4321 })
    return a
  }

  it('command() before prepare() throws', () => {
    expect(() => createCodexAdapter().command('new')).toThrow(/prepare/)
  })

  it('starts, continues and resumes with the hooks on the command line', () => {
    const a = adapter()
    expect(a.command('new')).toMatch(
      /^codex --dangerously-bypass-hook-trust -c 'hooks\.SessionStart=/
    )
    expect(a.command('continue')).toMatch(
      /^codex resume --last --dangerously-bypass-hook-trust -c /
    )
    expect(a.command('resume')).toMatch(/^codex resume --dangerously-bypass-hook-trust -c /)
    expect(a.command('new', '01a234c6-f1c7-78d3-8e0b-f2fe235584a4')).toMatch(
      /^codex resume '01a234c6-f1c7-78d3-8e0b-f2fe235584a4' --dangerously-bypass-hook-trust -c /
    )
  })

  it('quotes each override for PowerShell, doubling the single quotes inside', () => {
    expect(adapter().command('new')).toContain(
      "-c 'hooks.Stop=[{hooks=[{type=''command'',command=''curl.exe"
    )
  })

  it('keeps transcripts under CODEX_HOME, or .codex in the home folder', () => {
    const a = adapter()
    expect(a.transcriptRoots('C:\\Users\\me', {})[0]).toMatch(/me[\\/]\.codex$/)
    expect(a.transcriptRoots('C:\\Users\\me', { CODEX_HOME: 'D:\\cx' })).toEqual(['D:\\cx'])
  })
})
