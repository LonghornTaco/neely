import http from 'http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startHookServer, type HookEvent } from './hookServer'
import { sessionSecret } from './sessionSecret'

const SECRET = 'topsecret'
let closer: (() => Promise<void>) | null = null
afterEach(async () => {
  await closer?.()
  closer = null
})

async function setup(): Promise<{
  port: number
  events: HookEvent[]
  onEvent: ReturnType<typeof vi.fn>
}> {
  const events: HookEvent[] = []
  const onEvent = vi.fn((e: HookEvent) => events.push(e))
  const s = await startHookServer({ secret: SECRET, onEvent })
  closer = s.close
  return { port: s.port, events, onEvent }
}

function req(
  port: number,
  method: string,
  p: string,
  headers: Record<string, string> = {},
  body?: Buffer
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      let data = ''
      res.on('data', (c) => (data += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }))
    })
    r.on('error', reject)
    if (body) r.write(body)
    r.end()
  })
}

const good = { 'X-Neely-Secret': sessionSecret(SECRET, 's1'), 'X-Neely-Session': 's1' }

describe('hook server', () => {
  it('accepts a valid Stop event', async () => {
    const { port, events } = await setup()
    const r = await req(port, 'POST', '/hook/Stop', good, Buffer.from('{}'))
    expect(r.status).toBe(200)
    expect(r.body).toBe('{}')
    expect(events).toEqual([{ sessionId: 's1', name: 'Stop' }])
  })
  it('parses notification type from the path', async () => {
    const { port, events } = await setup()
    await req(port, 'POST', '/hook/Notification/idle_prompt', good)
    expect(events).toEqual([
      { sessionId: 's1', name: 'Notification', notificationType: 'idle_prompt' }
    ])
  })
  it('rejects a wrong secret with 403', async () => {
    const { port, onEvent } = await setup()
    const r = await req(port, 'POST', '/hook/Stop', { ...good, 'X-Neely-Secret': 'nope' })
    expect(r.status).toBe(403)
    expect(onEvent).not.toHaveBeenCalled()
  })
  it("rejects the run's own secret, and one session's secret used for another", async () => {
    const { port, onEvent } = await setup()
    const run = await req(port, 'POST', '/hook/Stop', { ...good, 'X-Neely-Secret': SECRET })
    expect(run.status).toBe(403)
    const other = await req(port, 'POST', '/hook/Stop', { ...good, 'X-Neely-Session': 's2' })
    expect(other.status).toBe(403)
    expect(onEvent).not.toHaveBeenCalled()
  })
  it('rejects a missing secret with 403', async () => {
    const { port, onEvent } = await setup()
    const r = await req(port, 'POST', '/hook/Stop', { 'X-Neely-Session': 's1' })
    expect(r.status).toBe(403)
    expect(onEvent).not.toHaveBeenCalled()
  })
  it('rejects a missing session header with 400', async () => {
    const { port, onEvent } = await setup()
    const r = await req(port, 'POST', '/hook/Stop', { 'X-Neely-Secret': SECRET })
    expect(r.status).toBe(400)
    expect(onEvent).not.toHaveBeenCalled()
  })
  it('rejects GET with 405', async () => {
    const { port } = await setup()
    expect((await req(port, 'GET', '/hook/Stop', good)).status).toBe(405)
  })
  it('rejects other paths with 404', async () => {
    const { port } = await setup()
    expect((await req(port, 'POST', '/other', good)).status).toBe(404)
  })
  it('drains a 1 MB body and still answers 200', async () => {
    const { port, events } = await setup()
    const r = await req(port, 'POST', '/hook/Stop', good, Buffer.alloc(1024 * 1024, 'a'))
    expect(r.status).toBe(200)
    expect(events).toHaveLength(1)
  })
  it('passes on transcript_path from the body, even when the body is cut off', async () => {
    const { port, events } = await setup()
    const body = JSON.stringify({
      transcript_path: 'C:/t/a.jsonl',
      tool_input: 'x'.repeat(200 * 1024)
    })
    const r = await req(port, 'POST', '/hook/PostToolUse', good, Buffer.from(body))
    expect(r.status).toBe(200)
    expect(events[0]).toMatchObject({ name: 'PostToolUse', transcriptPath: 'C:/t/a.jsonl' })
  })
  it('is bound to 127.0.0.1', async () => {
    const s = await startHookServer({ secret: SECRET, onEvent: () => {} })
    closer = s.close
    expect(s.address).toBe('127.0.0.1')
  })
  it('refuses to start with an empty secret', async () => {
    await expect(startHookServer({ secret: '', onEvent: () => {} })).rejects.toThrow(/secret/)
  })
  it('logs a server error after startup instead of crashing, and keeps serving', async () => {
    const created = vi.spyOn(http, 'createServer')
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { port, events } = await setup()
    const server = created.mock.results[0].value as http.Server
    created.mockRestore()
    expect(server.listenerCount('error')).toBe(1)
    const e1 = new Error('late failure 1')
    const e2 = new Error('late failure 2')
    server.emit('error', e1)
    server.emit('error', e2) // a once() listener would be gone: this would throw
    expect(err).toHaveBeenCalledWith('hook server error', e1)
    expect(err).toHaveBeenCalledWith('hook server error', e2)
    expect((await req(port, 'POST', '/hook/Stop', good)).status).toBe(200)
    expect(events).toHaveLength(1)
    err.mockRestore()
  })
  it('rejects when the server cannot listen', async () => {
    const created = vi.spyOn(http, 'createServer')
    const p = startHookServer({ secret: SECRET, onEvent: () => {} })
    const server = created.mock.results[0].value as http.Server
    created.mockRestore()
    server.emit('error', new Error('EACCES'))
    await expect(p).rejects.toThrow('EACCES')
    await new Promise<void>((r) => server.close(() => r()))
  })
  it('still answers 200 when onEvent throws', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = await startHookServer({
      secret: SECRET,
      onEvent: () => {
        throw new Error('boom')
      }
    })
    closer = s.close
    const r = await req(s.port, 'POST', '/hook/Stop', good)
    expect(r.status).toBe(200)
    expect(err).toHaveBeenCalled()
    err.mockRestore()
  })
})

describe('status line relay', () => {
  const input = {
    cwd: 'C:\\caf\u00e9',
    model: { id: 'claude-opus-5-5' },
    context_window: { context_window_size: 1_000_000, current_usage: { input_tokens: 5 } }
  }

  async function setupStatus(): Promise<{ port: number; onStatus: ReturnType<typeof vi.fn> }> {
    const onStatus = vi.fn()
    const s = await startHookServer({ secret: SECRET, onEvent: vi.fn(), onStatus })
    closer = s.close
    return { port: s.port, onStatus }
  }

  it('reports the figures and replies with the same input, non-ASCII escaped', async () => {
    const { port, onStatus } = await setupStatus()
    const r = await req(port, 'POST', '/status', good, Buffer.from(JSON.stringify(input)))
    expect(r.status).toBe(200)
    expect(onStatus).toHaveBeenCalledWith('s1', {
      window: 1_000_000,
      tokens: 5,
      model: 'claude-opus-5-5'
    })
    expect(JSON.parse(r.body)).toEqual(input)
    expect(r.body).toContain('caf\\u00e9')
    expect(/^[\x20-\x7e]*$/.test(r.body)).toBe(true)
  })

  it('hands on input it cannot read, and reports nothing', async () => {
    const { port, onStatus } = await setupStatus()
    const r = await req(port, 'POST', '/status', good, Buffer.from('not json'))
    expect(r).toEqual({ status: 200, body: 'not json' })
    await req(port, 'POST', '/status', good, Buffer.from('{"cwd":"x"}'))
    expect(onStatus).not.toHaveBeenCalled()
  })

  it('reports the account rate limits when the input carries them', async () => {
    const onUsage = vi.fn()
    const s = await startHookServer({ secret: SECRET, onEvent: vi.fn(), onUsage })
    closer = s.close
    const post = (body: object): Promise<unknown> =>
      req(s.port, 'POST', '/status', good, Buffer.from(JSON.stringify(body)))
    await post(input)
    expect(onUsage).not.toHaveBeenCalled()
    // the limits are read even when the context figures are missing
    await post({ rate_limits: { seven_day: { used_percentage: 5, resets_at: 1738857600 } } })
    expect(onUsage).toHaveBeenCalledWith(
      { sevenDay: { percent: 5, resetsAt: 1738857600000 } },
      false,
      's1'
    )
  })

  it('says whether the reporting session started with the stored sign-in', async () => {
    const onUsage = vi.fn()
    const s = await startHookServer({ secret: SECRET, onEvent: vi.fn(), onUsage })
    closer = s.close
    const limits = { rate_limits: { seven_day: { used_percentage: 5, resets_at: 1738857600 } } }
    const start = (signIn?: string, session = good): Promise<unknown> =>
      req(s.port, 'POST', '/hook/SessionStart', {
        ...session,
        ...(signIn === undefined ? {} : { 'X-Neely-Sign-In': signIn })
      })
    const stored = async (session = good): Promise<boolean> => {
      onUsage.mockClear()
      await req(s.port, 'POST', '/status', session, Buffer.from(JSON.stringify(limits)))
      return onUsage.mock.calls[0][1]
    }
    const other = { 'X-Neely-Secret': sessionSecret(SECRET, 's2'), 'X-Neely-Session': 's2' }

    await start('stored')
    expect(await stored()).toBe(true)
    // one session does not speak for another
    expect(await stored(other)).toBe(false)
    // a restart that names an override, or names nothing, takes it back
    await start('storedo')
    expect(await stored()).toBe(false)
    await start('stored')
    await start()
    expect(await stored()).toBe(false)
    // and so does the end of the session
    await start('stored')
    await req(s.port, 'POST', '/hook/SessionEnd', good)
    expect(await stored()).toBe(false)
    // only a session that proves itself is heard
    await req(s.port, 'POST', '/hook/SessionStart', {
      'X-Neely-Session': 's1',
      'X-Neely-Secret': 'wrong',
      'X-Neely-Sign-In': 'stored'
    })
    expect(await stored()).toBe(false)
  })

  it('needs the secret', async () => {
    const { port, onStatus } = await setupStatus()
    const bad = { ...good, 'X-Neely-Secret': 'no' }
    const r = await req(port, 'POST', '/status', bad, Buffer.from('{}'))
    expect(r.status).toBe(403)
    expect(onStatus).not.toHaveBeenCalled()
  })
})
