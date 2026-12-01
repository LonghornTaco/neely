import http from 'http'
import net from 'net'
import os from 'os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startHookServer, type HookEvent } from './hookServer'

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

const good = { 'X-AM-Secret': SECRET, 'X-AM-Session': 's1' }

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
    const r = await req(port, 'POST', '/hook/Stop', { ...good, 'X-AM-Secret': 'nope' })
    expect(r.status).toBe(403)
    expect(onEvent).not.toHaveBeenCalled()
  })
  it('rejects a missing secret with 403', async () => {
    const { port, onEvent } = await setup()
    const r = await req(port, 'POST', '/hook/Stop', { 'X-AM-Session': 's1' })
    expect(r.status).toBe(403)
    expect(onEvent).not.toHaveBeenCalled()
  })
  it('rejects a missing session header with 400', async () => {
    const { port, onEvent } = await setup()
    const r = await req(port, 'POST', '/hook/Stop', { 'X-AM-Secret': SECRET })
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
  it('is bound to 127.0.0.1, not other interfaces', async () => {
    const { port } = await setup()
    const external = Object.values(os.networkInterfaces())
      .flat()
      .find((i) => i && i.family === 'IPv4' && !i.internal)
    if (!external) return
    const reachable = await new Promise<boolean>((resolve) => {
      const sock = net.connect({ host: external.address, port })
      sock.once('connect', () => {
        sock.destroy()
        resolve(true)
      })
      sock.once('error', () => resolve(false))
    })
    expect(reachable).toBe(false)
  })
})
