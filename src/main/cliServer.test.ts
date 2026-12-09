import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLI_TOKEN_HEADER, type CliSession } from './cliProtocol'
import { startCliServer } from './cliServer'

const TOKEN = 'tok'
const SESSIONS: CliSession[] = [
  { number: 1, name: 'api', path: '/work/api', agent: 'Claude Code', status: 'idle', for: 0 },
  { number: 2, name: 'web', path: '/work/web', agent: 'Codex', status: 'working', for: 5 }
]
let dir = ''
let closer: (() => Promise<void>) | null = null
afterEach(async () => {
  await closer?.()
  closer = null
  if (dir) fs.rmSync(dir, { recursive: true, force: true })
  dir = ''
})

async function setup(): Promise<{
  port: number
  stateFile: string
  focus: ReturnType<typeof vi.fn>
}> {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neely-cli-'))
  const stateFile = path.join(dir, 'neely', 'cli.json')
  const focus = vi.fn()
  const s = await startCliServer({
    token: TOKEN,
    stateFile,
    platform: 'linux',
    sessions: () => SESSIONS,
    focus
  })
  closer = s.close
  return { port: s.port, stateFile, focus }
}

function post(
  port: number,
  p: string,
  body: string,
  token: string | null = TOKEN,
  method = 'POST'
): Promise<{ status: number; value: unknown }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = token ? { [CLI_TOKEN_HEADER]: token } : {}
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      let data = ''
      res.on('data', (c) => (data += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, value: JSON.parse(data) }))
    })
    r.on('error', reject)
    r.end(body)
  })
}

describe('startCliServer', () => {
  it('leaves its port and token for the command, and removes them on close', async () => {
    const { port, stateFile } = await setup()
    expect(JSON.parse(fs.readFileSync(stateFile, 'utf8'))).toEqual({ port, token: TOKEN })
    if (process.platform !== 'win32') expect(fs.statSync(stateFile).mode & 0o777).toBe(0o600)
    await closer?.()
    closer = null
    expect(fs.existsSync(stateFile)).toBe(false)
  })

  it('lists the sessions', async () => {
    const { port } = await setup()
    expect(await post(port, '/status', '{}')).toEqual({
      status: 200,
      value: { sessions: SESSIONS }
    })
  })

  it('brings a session forward by name', async () => {
    const { port, focus } = await setup()
    const r = await post(port, '/focus', JSON.stringify({ which: 'web' }))
    expect(r.status).toBe(200)
    expect(focus).toHaveBeenCalledWith(2)
  })

  it('says which session it cannot find', async () => {
    const { port, focus } = await setup()
    const r = await post(port, '/focus', JSON.stringify({ which: 'nope' }))
    expect(r).toEqual({ status: 404, value: { error: 'No open session is called "nope".' } })
    expect(focus).not.toHaveBeenCalled()
  })

  it('answers nobody without the token', async () => {
    const { port, focus } = await setup()
    expect((await post(port, '/status', '{}', null)).status).toBe(403)
    expect((await post(port, '/status', '{}', 'wrong')).status).toBe(403)
    expect((await post(port, '/focus', '{"which":"1"}', 'wrong')).status).toBe(403)
    expect(focus).not.toHaveBeenCalled()
  })

  it('refuses other methods, routes and bad bodies', async () => {
    const { port } = await setup()
    expect((await post(port, '/status', '', TOKEN, 'GET')).status).toBe(405)
    expect((await post(port, '/close', '{}')).status).toBe(404)
    expect((await post(port, '/focus', 'not json')).status).toBe(400)
    expect((await post(port, '/focus', '{"which":3}')).status).toBe(400)
    expect((await post(port, '/focus', 'x'.repeat(10_000))).status).toBe(413)
  })

  it('needs a token', async () => {
    await expect(
      startCliServer({
        token: '',
        stateFile: 'x',
        platform: 'linux',
        sessions: () => [],
        focus: () => {}
      })
    ).rejects.toThrow()
  })
})
