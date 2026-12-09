import path from 'path'
import { describe, expect, it } from 'vitest'
import type { SessionInfo } from '@shared/types'
import {
  cliSessions,
  cliStateFile,
  findSession,
  formatStatus,
  isCliState,
  openArg,
  openRequestOf,
  shortDuration,
  type CliSession
} from './cliProtocol'

const abs = path.resolve('some', 'folder')

describe('open requests on the command line', () => {
  it('survive the trip through one argument', () => {
    const req = { path: abs, mode: 'continue' as const, agent: 'codex' as const }
    expect(openRequestOf(['neely.exe', '--flag', openArg(req)])).toEqual(req)
  })

  it('keep paths with spaces, quotes and non-ASCII letters', () => {
    const req = { path: path.resolve('a "b" c', 'café'), mode: 'new' as const }
    expect(openRequestOf([openArg(req)])).toEqual(req)
  })

  it('survive a command line that was lowercased', () => {
    const req = { path: abs, mode: 'new' as const }
    expect(openRequestOf([openArg(req).toLowerCase()])).toEqual(req)
  })

  it('are null when absent or damaged', () => {
    expect(openRequestOf(['neely.exe'])).toBeNull()
    expect(openRequestOf(['--neely-open=zz'])).toBeNull()
    expect(openRequestOf(['--neely-open=' + Buffer.from('{').toString('hex')])).toBeNull()
  })

  it('refuse relative paths, unknown agents and modes', () => {
    const enc = (v: unknown): string =>
      '--neely-open=' + Buffer.from(JSON.stringify(v)).toString('hex')
    expect(openRequestOf([enc({ path: 'rel', mode: 'new' })])).toBeNull()
    expect(openRequestOf([enc({ path: abs, mode: 'new', agent: 'nope' })])).toBeNull()
    expect(openRequestOf([enc({ path: abs, mode: 'fork' })])).toBeNull()
  })

  it('drop fields that are not part of a request', () => {
    const enc =
      '--neely-open=' +
      Buffer.from(JSON.stringify({ path: abs, mode: 'new', x: 1 })).toString('hex')
    expect(openRequestOf([enc])).toEqual({ path: abs, mode: 'new' })
  })
})

describe('cliStateFile', () => {
  it('is in the app data folder of each platform', () => {
    expect(
      cliStateFile('win32', { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'C:\\Users\\me')
    ).toBe(path.join('C:\\Users\\me\\AppData\\Roaming', 'neely', 'cli.json'))
    expect(cliStateFile('darwin', {}, '/Users/me')).toBe(
      path.join('/Users/me', 'Library', 'Application Support', 'neely', 'cli.json')
    )
    expect(cliStateFile('linux', {}, '/home/me')).toBe(
      path.join('/home/me', '.config', 'neely', 'cli.json')
    )
  })
})

describe('isCliState', () => {
  it('wants a port and a token', () => {
    expect(isCliState({ port: 4000, token: 'x' })).toBe(true)
    expect(isCliState({ port: 0, token: 'x' })).toBe(false)
    expect(isCliState({ port: 4000, token: '' })).toBe(false)
    expect(isCliState(null)).toBe(false)
  })
})

const info = (dirName: string, dirPath: string, statusSince = 0): SessionInfo => ({
  id: dirName + dirPath,
  dirName,
  dirPath,
  agentId: 'claude',
  agentLabel: 'Claude Code',
  status: 'working',
  statusSince,
  ended: false
})

describe('cliSessions', () => {
  it('numbers the sessions from 1 and says how long each has had its status', () => {
    expect(cliSessions([info('a', '/a', 1000), info('b', '/b', 9000)], 4000)).toEqual([
      { number: 1, name: 'a', path: '/a', agent: 'Claude Code', status: 'working', for: 3000 },
      { number: 2, name: 'b', path: '/b', agent: 'Claude Code', status: 'working', for: 0 }
    ])
  })
})

describe('findSession', () => {
  const list: CliSession[] = cliSessions(
    [info('api', '/work/api'), info('web', '/work/web'), info('api', '/old/api')],
    0
  )

  it('finds a session by number', () => {
    expect(findSession(list, '2', 'linux')).toMatchObject({ ok: true, session: { name: 'web' } })
    expect(findSession(list, '9', 'linux')).toEqual({ ok: false, error: 'There is no session 9.' })
  })

  it('finds a session by folder name, in any case', () => {
    expect(findSession(list, 'WEB', 'linux')).toMatchObject({ ok: true, session: { number: 2 } })
  })

  it('finds a session by path', () => {
    expect(findSession(list, '/old/api/', 'linux')).toMatchObject({
      ok: true,
      session: { number: 3 }
    })
  })

  it('lists the sessions a name fits when it fits several', () => {
    const r = findSession(list, 'api', 'linux')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('1  /work/api')
    if (!r.ok) expect(r.error).toContain('3  /old/api')
  })

  it('says when nothing fits', () => {
    expect(findSession(list, 'nope', 'linux')).toEqual({
      ok: false,
      error: 'No open session is called "nope".'
    })
  })
})

describe('formatStatus', () => {
  it('says when nothing is open', () => {
    expect(formatStatus([])).toBe('No sessions are open.')
  })

  it('lines the columns up', () => {
    const out = formatStatus(
      cliSessions([info('api', '/work/api', 0), info('website', '/w', 0)], 75_000)
    )
    expect(out.split('\n')).toEqual([
      '#  STATUS   FOR  AGENT        FOLDER   PATH',
      '1  working  1m   Claude Code  api      /work/api',
      '2  working  1m   Claude Code  website  /w'
    ])
  })
})

describe('shortDuration', () => {
  it('uses the largest whole unit', () => {
    expect(shortDuration(45_000)).toBe('45s')
    expect(shortDuration(12 * 60_000)).toBe('12m')
    expect(shortDuration(3 * 3_600_000)).toBe('3h')
    expect(shortDuration(2 * 86_400_000)).toBe('2d')
  })
})
