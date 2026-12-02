import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildHookSettings, createClaudeAdapter } from './claude'
import { SECRET_HEADER, SESSION_HEADER } from './types'

type Handler = {
  type: string
  url: string
  headers: Record<string, string>
  allowedEnvVars: string[]
  timeout: number
}
type Group = { matcher?: string; hooks: Handler[] }

const tmp: string[] = []
function mkTmp(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tmp.push(d)
  return d
}
afterEach(() => {
  while (tmp.length) fs.rmSync(tmp.pop()!, { recursive: true, force: true })
})

describe('buildHookSettings', () => {
  const s = buildHookSettings(5123).hooks as Record<string, Group[]>

  it('uses http handler url with event name', () => {
    expect(s.Stop[0].hooks[0].url).toBe('http://127.0.0.1:5123/hook/Stop')
  })
  it('registers one Notification group per type', () => {
    expect(s.Notification).toHaveLength(4)
    const g = s.Notification.find((x) => x.matcher === 'idle_prompt')!
    expect(g.hooks[0].url.endsWith('/hook/Notification/idle_prompt')).toBe(true)
  })
  it('registers the expected events, with matcher "*" for tool events', () => {
    for (const e of ['SessionEnd', 'UserPromptSubmit', 'Stop', 'StopFailure'])
      expect(s[e][0].matcher).toBeUndefined()
    for (const e of ['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest'])
      expect(s[e][0].matcher).toBe('*')
  })
  it('registers SessionStart as a PowerShell command hook that posts stdin to the server', () => {
    expect(s.SessionStart).toHaveLength(1)
    expect(s.SessionStart[0].matcher).toBe('startup|resume|clear')
    const h = s.SessionStart[0].hooks[0] as unknown as Record<string, unknown>
    expect(h).toMatchObject({ type: 'command', shell: 'powershell', timeout: 5 })
    expect(h.command).toBe(
      `$input | curl.exe -s -m 3 -o NUL -X POST -H "${SESSION_HEADER}: $env:AGENT_MANAGER_SESSION" ` +
        `-H "${SECRET_HEADER}: $env:AGENT_MANAGER_SECRET" -H "Content-Type: application/json" ` +
        `--data-binary '@-' http://127.0.0.1:5123/hook/SessionStart`
    )
  })
  it('every http handler has type, headers and allowedEnvVars', () => {
    for (const [event, groups] of Object.entries(s))
      if (event !== 'SessionStart')
        for (const g of groups)
          for (const h of g.hooks) {
            expect(h.type).toBe('http')
            expect(h.headers).toEqual({
              [SESSION_HEADER]: '$AGENT_MANAGER_SESSION',
              [SECRET_HEADER]: '$AGENT_MANAGER_SECRET'
            })
            expect(h.allowedEnvVars).toEqual(['AGENT_MANAGER_SESSION', 'AGENT_MANAGER_SECRET'])
            expect(h.timeout).toBe(5)
          }
  })
  it('appends app groups after user groups', () => {
    const userGroup = { hooks: [{ type: 'command', command: 'echo hi' }] }
    const appGroup = buildHookSettings(1).hooks.Stop[0]
    expect(buildHookSettings(1, { Stop: [userGroup] }).hooks.Stop).toEqual([userGroup, appGroup])
  })
})

describe('createClaudeAdapter', () => {
  it('has id and label', () => {
    const a = createClaudeAdapter()
    expect(a.id).toBe('claude')
    expect(a.label).toBe('Claude Code')
    expect(a.reportsStatus).toBe(true)
  })
  it('throws if command() is called before prepare()', () => {
    expect(() => createClaudeAdapter().command('new')).toThrow(/prepare/)
  })
  it('writes the settings file and builds commands', () => {
    const dir = mkTmp('am-claude-')
    const a = createClaudeAdapter()
    a.prepare({ dataDir: dir, port: 4242 })
    const file = path.join(dir, 'claude-hooks.json')
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).hooks.Stop[0].hooks[0].url).toBe(
      'http://127.0.0.1:4242/hook/Stop'
    )
    expect(a.command('new')).toBe(`claude --settings '${file}'`)
    expect(a.command('continue')).toBe(`claude --settings '${file}' --continue`)
    expect(a.command('resume')).toBe(`claude --settings '${file}' --resume`)
    expect(a.command('resume', '5c991203-bf36-446f-8051-5245bb9d2662')).toBe(
      `claude --settings '${file}' --resume '5c991203-bf36-446f-8051-5245bb9d2662'`
    )
  })
  it('doubles apostrophes in the data dir', () => {
    const dir = path.join(mkTmp('am-claude-'), "O'Brien")
    fs.mkdirSync(dir)
    const a = createClaudeAdapter()
    a.prepare({ dataDir: dir, port: 1 })
    expect(a.command('new')).toContain("O''Brien")
  })
})
