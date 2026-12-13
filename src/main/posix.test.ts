import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { shQuote } from '@shared/quoting'
import { buildHookSettings, buildStatusLine, createClaudeAdapter } from './adapters/claude'
import { codexHookOverrides, createCodexAdapter } from './adapters/codex'
import { dialectFor, POSIX, POWERSHELL } from './dialect'
import { pathFromEnvOutput } from './loginEnv'
import { processTree } from './pty'
import { shellOutputRoots } from './shells'

describe('shQuote', () => {
  it('single-quotes, and closes the quotes around an embedded one', () => {
    expect(shQuote('/Users/a b/x.json')).toBe("'/Users/a b/x.json'")
    expect(shQuote("O'Brien")).toBe("'O'\\''Brien'")
  })
})

describe('dialectFor', () => {
  it('is PowerShell on Windows and POSIX everywhere else', () => {
    expect(dialectFor('win32')).toBe(POWERSHELL)
    expect(dialectFor('darwin')).toBe(POSIX)
    expect(dialectFor('linux')).toBe(POSIX)
  })
})

describe.skipIf(process.platform === 'win32')('the sign-in report in a real sh', () => {
  it('names an override that is set and a home folder that is not the given one', () => {
    const home = '/Users/o\'neil "x"'
    const text = `printf %s "stored${POSIX.whenSet('CLAUDE_CONFIG_DIR', 'd')}${POSIX.whenNot('HOME', home, 'h')}"`
    const run = (env: Record<string, string>): string =>
      execFileSync('/bin/sh', ['-c', text], { env, encoding: 'utf8' })
    expect(run({ HOME: home })).toBe('stored')
    expect(run({ HOME: '/elsewhere' })).toBe('storedh')
    expect(run({})).toBe('storedh')
    expect(run({ HOME: home, CLAUDE_CONFIG_DIR: '/c' })).toBe('storedd')
    expect(run({ HOME: home, CLAUDE_CONFIG_DIR: '' })).toBe('stored')
  })
})

describe('Claude adapter in a POSIX shell', () => {
  it('writes the SessionStart hook for sh, with no shell named', () => {
    const group = buildHookSettings(4321, {}, POSIX, "/Users/o'neil").hooks.SessionStart[0] as {
      hooks: Record<string, unknown>[]
    }
    expect(group.hooks[0]).toEqual({
      type: 'command',
      timeout: 5,
      command:
        'curl -s -m 3 -o /dev/null -X POST -H "X-Neely-Session: $NEELY_SESSION" -H "X-Neely-Secret: $NEELY_SECRET" -H "X-Neely-Sign-In: stored${CLAUDE_CONFIG_DIR:+d}${CLAUDE_CODE_OAUTH_TOKEN:+o}${CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR:+f}${ANTHROPIC_AUTH_TOKEN:+a}${ANTHROPIC_API_KEY:+k}${CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR:+p}${ANTHROPIC_BASE_URL:+u}${CLAUDE_CODE_USE_BEDROCK:+b}${CLAUDE_CODE_USE_VERTEX:+v}${CLAUDE_CODE_USE_FOUNDRY:+y}${CLAUDE_CODE_SUBPROCESS_ENV_SCRUB:+s}$([ "$HOME" = \'/Users/o\'\\\'\'neil\' ] || echo h)" -H "Content-Type: application/json" --data-binary \'@-\' http://127.0.0.1:4321/hook/SessionStart'
    })
  })

  it('lets the shell fill in the status line relay, so any curl will do', () => {
    const relay =
      'curl -s -m 2 -X POST -H "X-Neely-Session: $NEELY_SESSION" -H "X-Neely-Secret: $NEELY_SECRET" -H "Content-Type: application/json" -T - http://127.0.0.1:4321/status'
    expect(buildStatusLine(4321, null, POSIX)).toEqual({
      type: 'command',
      command: `${relay} -o /dev/null`
    })
    expect(
      buildStatusLine(4321, { type: 'command', command: 'my-line', padding: 0 }, POSIX)
    ).toEqual({ type: 'command', command: `${relay} | my-line`, padding: 0 })
  })

  it('quotes the settings path and the conversation id for sh', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "am-o'brien-"))
    try {
      const adapter = createClaudeAdapter({ dialect: POSIX })
      adapter.prepare({ dataDir, port: 4321 })
      const settings = shQuote(path.join(dataDir, 'claude-hooks.json'))
      expect(settings).toContain("'\\''")
      expect(adapter.command('new')).toBe(`claude --settings ${settings}`)
      expect(adapter.command('new', 'abc')).toBe(`claude --settings ${settings} --resume 'abc'`)
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true })
    }
  })
})

describe('Codex adapter in a POSIX shell', () => {
  it('writes the hook commands for sh', () => {
    expect(codexHookOverrides(4321, POSIX)[1]).toBe(
      "hooks.UserPromptSubmit=[{hooks=[{type='command',command='curl -s -m 2 -o /dev/null -X POST -H X-Neely-Session:$NEELY_SESSION -H X-Neely-Secret:$NEELY_SECRET -H Content-Type:application/json -T - http://127.0.0.1:4321/hook/UserPromptSubmit',timeout=3}]}]"
    )
  })

  it('quotes each override for sh, so its own quotes and variables arrive untouched', () => {
    const adapter = createCodexAdapter({ dialect: POSIX })
    adapter.prepare({ dataDir: '', port: 4321 })
    const command = adapter.command('new')
    expect(
      command.startsWith("codex --dangerously-bypass-hook-trust -c 'hooks.SessionStart=")
    ).toBe(true)
    expect(command).toContain("type='\\''command'\\''")
    expect(command).toContain('X-Neely-Session:$NEELY_SESSION')
    expect(adapter.command('new', 'abc')).toContain("codex resume 'abc' ")
  })
})

describe('processTree', () => {
  it('lists a process and everything below it, and nothing beside it', () => {
    const ps = [
      '    1     0',
      '  100     1',
      '  200   100',
      '  201   100',
      '  300   200',
      '  400     1',
      ''
    ].join('\n')
    expect(processTree(ps, 100)).toEqual([100, 200, 201, 300])
    expect(processTree(ps, 400)).toEqual([400])
    expect(processTree('garbage\n', 7)).toEqual([7])
  })
})

describe('pathFromEnvOutput', () => {
  it('reads PATH from between the marks, whatever the profile printed around them', () => {
    const out =
      'Welcome!\nPATH=/wrong\n__AM_ENV__\nHOME=/Users/me\nPATH=/opt/homebrew/bin:/usr/bin\n__AM_ENV__\nbye\n'
    expect(pathFromEnvOutput(out)).toBe('/opt/homebrew/bin:/usr/bin')
  })
  it('is null without the marks or without a PATH', () => {
    expect(pathFromEnvOutput('PATH=/usr/bin\n')).toBeNull()
    expect(pathFromEnvOutput('__AM_ENV__\nHOME=/x\n__AM_ENV__\n')).toBeNull()
  })
})

describe('shellOutputRoots', () => {
  it("is Claude Code's folder in the temp folder on Windows", () => {
    expect(shellOutputRoots('C:\\Temp', 'win32', -1)).toEqual([path.join('C:\\Temp', 'claude')])
  })
  it('adds the per-user folder under /tmp elsewhere', () => {
    expect(shellOutputRoots('/var/t', 'darwin', 501)).toEqual([
      path.join('/var/t', 'claude'),
      '/tmp/claude-501',
      '/tmp/claude'
    ])
  })
})
