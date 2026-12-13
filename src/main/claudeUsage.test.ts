import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import {
  accessTokenOf,
  readClaudeCredentials,
  storedCredentials,
  createModelUsagePoller,
  keychainOutcome,
  MAX_REPLY_BYTES,
  SIGN_IN_CHECK_MS,
  USAGE_POLL_MS,
  type UsageFetch
} from './claudeUsage'

const credentials = (expiresAt: number | undefined = 10_000_000): string =>
  JSON.stringify({ claudeAiOauth: { accessToken: 'tok', expiresAt } })

const reply = {
  limits: [
    {
      kind: 'weekly_scoped',
      percent: 78,
      resets_at: '2026-12-17T15:00:00Z',
      scope: { model: { display_name: 'Fable' } }
    }
  ]
}

function answering(body: unknown, status = 200): ReturnType<typeof vi.fn<UsageFetch>> {
  return vi.fn<UsageFetch>(
    async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  )
}

/** Lets the poller's promise chain run to its end. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20))

describe('accessTokenOf', () => {
  it('reads the token Claude Code stored', () => {
    expect(accessTokenOf(credentials(), 5)).toBe('tok')
    expect(accessTokenOf(credentials(undefined), 5)).toBe('tok')
  })

  it('is null for an expired token, and for anything that is not credentials', () => {
    expect(accessTokenOf(credentials(5), 5)).toBeNull()
    for (const v of [
      '',
      'x',
      'null',
      '{}',
      '{"claudeAiOauth":{}}',
      '{"claudeAiOauth":{"accessToken":""}}'
    ])
      expect(accessTokenOf(v, 0)).toBeNull()
  })
})

describe('keychainOutcome', () => {
  it('hands on what was read', () => {
    expect(keychainOutcome(null, '{"a":1}\n')).toEqual({ credentials: '{"a":1}\n', refused: false })
  })

  it('takes a missing item for nothing to read, and any other failure for a refusal', () => {
    expect(keychainOutcome({ code: 44 }, '')).toEqual({ credentials: null, refused: false })
    for (const err of [{ code: 51 }, { code: 128 }, { code: 'ETIMEDOUT' }, {}])
      expect(keychainOutcome(err, 'x')).toEqual({ credentials: null, refused: true })
  })
})

describe('storedCredentials', () => {
  it('is the Keychain on macOS and the file in the default config directory elsewhere', () => {
    expect(storedCredentials('darwin', '/home/u')).toEqual({ keychain: true })
    for (const platform of ['linux', 'win32'] as const)
      expect(storedCredentials(platform, '/home/u')).toEqual({
        file: join('/home/u', '.claude', '.credentials.json')
      })
  })
})

describe('readClaudeCredentials', () => {
  it('reads the credentials file, and is null without one or for anything but a small file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'creds-'))
    const file = join(dir, '.credentials.json')
    try {
      expect(await readClaudeCredentials({ file }, 'u')).toBeNull()
      expect(await readClaudeCredentials({ file: dir }, 'u')).toBeNull()
      writeFileSync(file, credentials())
      expect(await readClaudeCredentials({ file }, 'u')).toBe(credentials())
      writeFileSync(file, 'x'.repeat(64 * 1024 + 1))
      expect(await readClaudeCredentials({ file }, 'u')).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('createModelUsagePoller', () => {
  const fable = { model: 'Fable', percent: 78, resetsAt: Date.parse('2026-12-17T15:00:00Z') }
  const opus = { model: 'Opus', percent: 5, resetsAt: fable.resetsAt }
  const opusReply = {
    limits: [{ ...reply.limits[0], percent: 5, scope: { model: { display_name: 'Opus' } } }]
  }
  const other = JSON.stringify({ claudeAiOauth: { accessToken: 'tok2' } })

  /** A poller over things a test can change, and what it last handed on. */
  function harness(fetch: UsageFetch = answering(reply)): {
    poller: ReturnType<typeof createModelUsagePoller>
    fetch: ReturnType<typeof vi.fn<UsageFetch>>
    read: ReturnType<typeof vi.fn<() => Promise<string | null>>>
    onModels: ReturnType<typeof vi.fn>
    state: { now: number; stored: string | null }
    /** Pokes after the given time has passed and waits for the outcome. */
    pokeAfter(ms: number): Promise<void>
    shown(): unknown
  } {
    const state = { now: 1000, stored: credentials() as string | null }
    const read = vi.fn(async () => state.stored)
    const onModels = vi.fn()
    const mock = vi.fn<UsageFetch>(fetch)
    const poller = createModelUsagePoller({
      credentials: read,
      fetch: mock,
      now: () => state.now,
      onModels
    })
    return {
      poller,
      fetch: mock,
      read,
      onModels,
      state,
      async pokeAfter(ms) {
        state.now += ms
        poller.poke()
        await settle()
      },
      shown: () => onModels.mock.calls.at(-1)?.[0]
    }
  }

  it('asks with the stored token and hands on the model limits', async () => {
    const h = harness()
    await h.pokeAfter(0)
    expect(h.fetch).toHaveBeenCalledTimes(1)
    const [url, init] = h.fetch.mock.calls[0]
    expect(url).toBe('https://api.anthropic.com/api/oauth/usage')
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(init.redirect).toBe('error')
    expect(h.onModels.mock.calls).toEqual([[[]], [[fable]]])
  })

  it('looks at the stored sign-in and asks the account only as often as each interval allows', async () => {
    const h = harness()
    h.poller.poke()
    await h.pokeAfter(0)
    expect(h.read).toHaveBeenCalledTimes(1)
    await h.pokeAfter(SIGN_IN_CHECK_MS - 1)
    expect(h.read).toHaveBeenCalledTimes(1)
    await h.pokeAfter(USAGE_POLL_MS - SIGN_IN_CHECK_MS)
    expect(h.read).toHaveBeenCalledTimes(2)
    expect(h.fetch).toHaveBeenCalledTimes(1)
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.fetch).toHaveBeenCalledTimes(2)
  })

  it('does not look again while an answer is still on its way', async () => {
    let release: (r: Response) => void = () => {}
    const h = harness(() => new Promise((r) => (release = r)))
    await h.pokeAfter(0)
    await h.pokeAfter(USAGE_POLL_MS)
    expect(h.read).toHaveBeenCalledTimes(1)
    release(new Response(JSON.stringify(reply)))
    await settle()
    expect(h.shown()).toEqual([fable])
  })

  it('shows nothing and does not ask without a usable token', async () => {
    for (const stored of [null, 'x', credentials(5)]) {
      const h = harness()
      h.state.stored = stored
      await h.pokeAfter(0)
      expect(h.fetch).not.toHaveBeenCalled()
      expect(h.shown()).toEqual([])
    }
  })

  it('judges the token by the time it was read, not the time it was asked for', async () => {
    const h = harness()
    h.state.stored = credentials(2000)
    // the read takes until after the token has expired
    h.read.mockImplementationOnce(async () => {
      h.state.now = 2000
      return h.state.stored
    })
    await h.pokeAfter(0)
    expect(h.fetch).not.toHaveBeenCalled()
    expect(h.shown()).toEqual([])
  })

  it('shows nothing when the credentials cannot be read', async () => {
    const h = harness()
    h.read.mockRejectedValueOnce(new Error('locked'))
    await h.pokeAfter(0)
    expect(h.fetch).not.toHaveBeenCalled()
    expect(h.shown()).toEqual([])
  })

  it('withdraws the figures when the account turns the token down', async () => {
    for (const status of [401, 403]) {
      const h = harness()
      await h.pokeAfter(0)
      h.fetch.mockImplementationOnce(async () => new Response('', { status }))
      await h.pokeAfter(USAGE_POLL_MS)
      expect(h.shown()).toEqual([])
    }
  })

  it('does not leave the reply to a refused request to arrive', async () => {
    for (const status of [401, 429, 500]) {
      const res = new Response('x'.repeat(1000), { status })
      const h = harness(async () => res)
      await h.pokeAfter(0)
      expect(res.body?.locked || res.bodyUsed).toBe(true)
    }
  })

  it('keeps the figures of the sign-in when a request fails or is not understood', async () => {
    const failing: UsageFetch[] = [
      answering(reply, 500),
      answering(reply, 429),
      answering({ nope: true }),
      answering('not json'),
      answering(JSON.stringify({ ...reply, pad: 'x'.repeat(MAX_REPLY_BYTES) })),
      async () => {
        throw new Error('offline')
      }
    ]
    for (const fetch of failing) {
      // with nothing known yet there is nothing to show
      const fresh = harness(fetch)
      await fresh.pokeAfter(0)
      expect(fresh.shown()).toEqual([])
      // what is known stays
      const h = harness()
      await h.pokeAfter(0)
      h.fetch.mockImplementationOnce(fetch)
      await h.pokeAfter(USAGE_POLL_MS)
      expect(h.fetch).toHaveBeenCalledTimes(2)
      expect(h.shown()).toEqual([fable])
    }
  })

  it('shows no figures of another sign-in, and asks the new one at once', async () => {
    const h = harness()
    await h.pokeAfter(0)
    // another account signs in and its first request fails: the old figures must not stay
    h.state.stored = other
    h.fetch.mockImplementationOnce(async () => new Response('', { status: 429 }))
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.fetch).toHaveBeenCalledTimes(2)
    expect(h.fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer tok2')
    expect(h.shown()).toEqual([])
    // its own figures follow once the account answers
    h.fetch.mockImplementationOnce(answering(opusReply))
    await h.pokeAfter(USAGE_POLL_MS)
    expect(h.shown()).toEqual([opus])
  })

  it('withdraws the figures of another sign-in before the new one has answered', async () => {
    const h = harness()
    await h.pokeAfter(0)
    h.state.stored = other
    h.fetch.mockImplementationOnce(() => new Promise(() => {}))
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.shown()).toEqual([])
  })

  it('keeps the cooldown of each sign-in when they take turns', async () => {
    const h = harness()
    await h.pokeAfter(0)
    h.state.stored = other
    h.fetch.mockImplementationOnce(answering(opusReply))
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.fetch).toHaveBeenCalledTimes(2)
    // back to the first within its interval: it is not asked again, and its own figures are
    // not shown either, since what was last received belongs to the other
    h.state.stored = credentials()
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.fetch).toHaveBeenCalledTimes(2)
    expect(h.shown()).toEqual([])
    await h.pokeAfter(USAGE_POLL_MS)
    expect(h.fetch).toHaveBeenCalledTimes(3)
    expect(h.shown()).toEqual([fable])
  })

  it('keeps the cooldown of a sign-in that could not be read for a while', async () => {
    const h = harness()
    await h.pokeAfter(0)
    h.state.stored = null
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.shown()).toEqual([])
    // readable again: the same figures are back, without asking the account again
    h.state.stored = credentials()
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.fetch).toHaveBeenCalledTimes(1)
    expect(h.shown()).toEqual([fable])
  })

  it('hands out nothing after hiding until the stored sign-in has been looked at anew', async () => {
    const h = harness()
    await h.pokeAfter(0)
    h.poller.hide()
    h.onModels.mockClear()
    // too soon to look again: nothing is handed out, the figures stay hidden
    await h.pokeAfter(SIGN_IN_CHECK_MS - 1)
    expect(h.onModels).not.toHaveBeenCalled()
    // meanwhile another account has signed in: its figures are asked for, the old ones are gone
    h.state.stored = other
    h.fetch.mockImplementationOnce(answering(opusReply))
    await h.pokeAfter(1)
    expect(h.onModels.mock.calls).toEqual([[[]], [[opus]]])
  })

  it('drops the outcome of a look that began before the figures were hidden', async () => {
    let release: (r: Response) => void = () => {}
    const h = harness(() => new Promise((r) => (release = r)))
    await h.pokeAfter(0)
    h.poller.hide()
    h.onModels.mockClear()
    release(new Response(JSON.stringify(reply)))
    await settle()
    expect(h.onModels).not.toHaveBeenCalled()
    // the answer is not lost: the next look shows it without asking again
    await h.pokeAfter(SIGN_IN_CHECK_MS)
    expect(h.fetch).toHaveBeenCalledTimes(1)
    expect(h.shown()).toEqual([fable])
  })
})
