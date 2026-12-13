import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildHookSettings,
  buildStatusLine,
  createClaudeAdapter,
  curlCanRelay,
  readUserStatusLine,
  type StatusLine
} from './claude'
import { POWERSHELL } from '../dialect'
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

// Runs in the Windows release build: the hook's sign-in report, in the shell the hook names.
describe.skipIf(process.platform !== 'win32')('the sign-in report in a real PowerShell', () => {
  it('names an override that is set and a home folder that is not the given one', () => {
    const home = "C:\\Users\\O'Neil \u2019x"
    const text = `Write-Output "stored${POWERSHELL.whenSet('CLAUDE_CONFIG_DIR', 'd')}${POWERSHELL.whenNot('USERPROFILE', home, 'h')}"`
    const run = (env: Record<string, string>): string => {
      const all: NodeJS.ProcessEnv = { ...process.env, ...env }
      if (!('CLAUDE_CONFIG_DIR' in env)) delete all.CLAUDE_CONFIG_DIR
      // encoded, so that nothing between here and PowerShell reads the quotes its own way
      const encoded = Buffer.from(text, 'utf16le').toString('base64')
      return execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { env: all, encoding: 'utf8' }
      ).trim()
    }
    expect(run({ USERPROFILE: home })).toBe('stored')
    expect(run({ USERPROFILE: 'C:\\Users\\other' })).toBe('storedh')
    expect(run({ USERPROFILE: home, CLAUDE_CONFIG_DIR: 'C:\\c' })).toBe('storedd')
  })
})

describe('buildHookSettings', () => {
  const s = buildHookSettings(5123, {}, undefined, "C:\\Users\\O'Neil").hooks as Record<
    string,
    Group[]
  >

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
      `$input | curl.exe -s -m 3 -o NUL -X POST -H "${SESSION_HEADER}: $env:NEELY_SESSION" ` +
        `-H "${SECRET_HEADER}: $env:NEELY_SECRET" ` +
        `-H "X-Neely-Sign-In: stored$(if($env:CLAUDE_CONFIG_DIR){'d'})` +
        `$(if($env:CLAUDE_CODE_OAUTH_TOKEN){'o'})` +
        `$(if($env:CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR){'f'})` +
        `$(if($env:ANTHROPIC_AUTH_TOKEN){'a'})$(if($env:ANTHROPIC_API_KEY){'k'})` +
        `$(if($env:CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR){'p'})$(if($env:ANTHROPIC_BASE_URL){'u'})` +
        `$(if($env:CLAUDE_CODE_USE_BEDROCK){'b'})$(if($env:CLAUDE_CODE_USE_VERTEX){'v'})` +
        `$(if($env:CLAUDE_CODE_USE_FOUNDRY){'y'})$(if($env:CLAUDE_CODE_SUBPROCESS_ENV_SCRUB){'s'})` +
        `$(if($env:USERPROFILE -ne 'C:\\Users\\O''Neil'){'h'})" ` +
        `-H "Content-Type: application/json" ` +
        `--data-binary '@-' http://127.0.0.1:5123/hook/SessionStart`
    )
  })
  it('lets no session vouch for the stored sign-in when the home folder is not given', () => {
    const h = buildHookSettings(5123).hooks.SessionStart[0] as Group
    expect((h.hooks[0] as unknown as { command: string }).command).toContain(
      `$(if($env:CLAUDE_CODE_SUBPROCESS_ENV_SCRUB){'s'})h" `
    )
  })
  it('every http handler has type, headers and allowedEnvVars', () => {
    for (const [event, groups] of Object.entries(s))
      if (event !== 'SessionStart')
        for (const g of groups)
          for (const h of g.hooks) {
            expect(h.type).toBe('http')
            expect(h.headers).toEqual({
              [SESSION_HEADER]: '$NEELY_SESSION',
              [SECRET_HEADER]: '$NEELY_SECRET'
            })
            expect(h.allowedEnvVars).toEqual(['NEELY_SESSION', 'NEELY_SECRET'])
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

describe('status line relay', () => {
  const relay =
    'curl.exe -s -m 2 -X POST' +
    ' --variable %NEELY_SESSION --expand-header "X-Neely-Session: {{NEELY_SESSION}}"' +
    ' --variable %NEELY_SECRET --expand-header "X-Neely-Secret: {{NEELY_SECRET}}"' +
    ' -H "Content-Type: application/json" -T - http://127.0.0.1:77/status'

  it('pipes the input through the app into the user command, keeping their options', () => {
    const user: StatusLine = { type: 'command', command: 'npx -y ccstatusline@latest', padding: 0 }
    expect(buildStatusLine(77, user)).toEqual({
      type: 'command',
      command: `${relay} | npx -y ccstatusline@latest`,
      padding: 0
    })
  })

  it('prints nothing when the user has no status line', () => {
    expect(buildStatusLine(77, null)).toEqual({ type: 'command', command: `${relay} -o NUL` })
  })

  it('reads the user status line from their settings, if it is a command', () => {
    const dir = mkTmp('am-claude-')
    expect(readUserStatusLine(dir)).toBeNull()
    const file = path.join(dir, 'settings.json')
    fs.writeFileSync(file, '{ not json')
    expect(readUserStatusLine(dir)).toBeNull()
    fs.writeFileSync(file, JSON.stringify({ statusLine: { type: 'command', command: ' ' } }))
    expect(readUserStatusLine(dir)).toBeNull()
    const line = { type: 'command', command: 'mine', padding: 1 }
    fs.writeFileSync(file, JSON.stringify({ statusLine: line }))
    expect(readUserStatusLine(dir)).toEqual(line)
  })

  it('needs curl 8.3 or later', () => {
    expect(curlCanRelay('curl 8.22.0 (Windows) libcurl/8.22.0')).toBe(true)
    expect(curlCanRelay('curl 8.3.0 (x86_64)')).toBe(true)
    expect(curlCanRelay('curl 9.0.0')).toBe(true)
    expect(curlCanRelay('curl 8.2.1 (Windows)')).toBe(false)
    expect(curlCanRelay('curl 7.83.1 (Windows)')).toBe(false)
    expect(curlCanRelay('')).toBe(false)
  })

  it('is left out of the settings file unless asked for, and follows the user setting', () => {
    const dir = mkTmp('am-claude-')
    const file = path.join(dir, 'claude-hooks.json')
    const read = (): { statusLine?: StatusLine } => JSON.parse(fs.readFileSync(file, 'utf8'))
    createClaudeAdapter().prepare({ dataDir: dir, port: 77 })
    expect(read().statusLine).toBeUndefined()

    let user: StatusLine | null = null
    const a = createClaudeAdapter({ userStatusLine: () => user })
    a.prepare({ dataDir: dir, port: 77 })
    expect(read().statusLine?.command).toBe(`${relay} -o NUL`)
    user = { type: 'command', command: 'mine' }
    a.command('new')
    expect(read().statusLine?.command).toBe(`${relay} | mine`)
  })
})
