import { execFile } from 'child_process'
import { createHash } from 'crypto'
import { constants } from 'fs'
import { open } from 'fs/promises'
import { join } from 'path'
import { parseModelLimits, type ModelUsage } from '@shared/usage'

/**
 * Where a signed-in Claude account states its usage. It is what Claude Code's own usage screen
 * reads, and the only place that carries the weekly limits counting one model: the status line
 * input has the 5-hour and weekly windows alone. It is not a documented API and may change, so
 * every failure here simply leaves the per-model figures out.
 */
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
/** The Keychain item Claude Code keeps its sign-in under on macOS. */
const KEYCHAIN_SERVICE = 'Claude Code-credentials'
/** The file it keeps it in elsewhere, inside its config directory. */
const CREDENTIALS_FILE = '.credentials.json'
/** The account is asked at most this often with one sign-in. */
export const USAGE_POLL_MS = 5 * 60_000
/** The stored sign-in is looked at at most this often, to notice that it has changed. */
export const SIGN_IN_CHECK_MS = 30_000
const TIMEOUT_MS = 10_000
/** Stored credentials longer than this are not read: the real ones are a few hundred bytes. */
const MAX_CREDENTIALS_BYTES = 64 * 1024
/** A reply longer than this is not read: the real one is a few KB. */
export const MAX_REPLY_BYTES = 256 * 1024

/** The part of fetch the poller needs. A redirect is an error: the token goes to this address only. */
export type UsageFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal; redirect: 'error' }
) => Promise<Pick<Response, 'ok' | 'status' | 'body'>>

/** The reply's text, or null when it is longer than MAX_REPLY_BYTES. */
async function boundedText(body: Response['body']): Promise<string | null> {
  if (!body) return null
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_REPLY_BYTES) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * The access token in the credentials Claude Code stored, or null when there is none or it has
 * expired. An expired one is left alone: Claude Code renews it the next time a session needs it.
 */
export function accessTokenOf(credentials: string, now: number): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(credentials)
  } catch {
    return null
  }
  const oauth = (parsed as { claudeAiOauth?: unknown } | null)?.claudeAiOauth
  if (typeof oauth !== 'object' || oauth === null) return null
  const { accessToken, expiresAt } = oauth as Record<string, unknown>
  if (typeof accessToken !== 'string' || accessToken === '') return null
  if (typeof expiresAt === 'number' && expiresAt <= now) return null
  return accessToken
}

/** Where Claude Code stored the sign-in its sessions use. */
export type CredentialSource = { keychain: true } | { file: string }

/**
 * Where Claude Code stores its sign-in when nothing tells it otherwise: the Keychain on macOS, a
 * file in the default config directory elsewhere. Whether a session really uses that sign-in is
 * for the session to say (see SIGN_IN_HEADER); this is only read for one that does.
 */
export function storedCredentials(platform: NodeJS.Platform, home: string): CredentialSource {
  return platform === 'darwin'
    ? { keychain: true }
    : { file: join(home, '.claude', CREDENTIALS_FILE) }
}

/** What `security` exits with when there is no such item: nothing to read, and nothing wrong. */
const KEYCHAIN_ITEM_MISSING = 44

/**
 * What a run of `security` says: the credentials, or none. `refused` is true when it failed for
 * any reason but a missing item: access was denied, the Keychain is locked, or the question was
 * left unanswered. Asking again would put the same question to the user again.
 */
export function keychainOutcome(
  err: { code?: unknown } | null,
  stdout: string
): { credentials: string | null; refused: boolean } {
  if (!err) return { credentials: stdout, refused: false }
  return { credentials: null, refused: err.code !== KEYCHAIN_ITEM_MISSING }
}

/** Set once the Keychain has refused: it is then left alone for the rest of the run. */
let keychainRefused = false

/** The Keychain item of this user: the service alone could match an item another user left. */
function readKeychain(account: string): Promise<string | null> {
  if (keychainRefused) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(
      '/usr/bin/security',
      ['find-generic-password', '-a', account, '-s', KEYCHAIN_SERVICE, '-w'],
      { timeout: TIMEOUT_MS, maxBuffer: MAX_CREDENTIALS_BYTES },
      (err, stdout) => {
        const outcome = keychainOutcome(err, stdout)
        if (outcome.refused) keychainRefused = true
        resolve(outcome.credentials)
      }
    )
  })
}

/**
 * The text of a regular file of at most MAX_CREDENTIALS_BYTES, or null. Opened without waiting,
 * so a pipe put in its place does not hold the reader, and read no further than the limit
 * however the file grows meanwhile.
 */
async function readSmallFile(path: string): Promise<string | null> {
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)).catch(
    () => null
  )
  if (!handle) return null
  try {
    if (!(await handle.stat()).isFile()) return null
    const buffer = Buffer.alloc(MAX_CREDENTIALS_BYTES + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, null)
      if (bytesRead === 0) break
      size += bytesRead
    }
    return size > MAX_CREDENTIALS_BYTES ? null : buffer.toString('utf8', 0, size)
  } catch {
    return null
  } finally {
    await handle.close().catch(() => {})
  }
}

/**
 * The credentials Claude Code stored for its sign-in, as JSON text. Null when there are none or
 * they cannot be read: a Keychain that is locked or refuses does not lead anywhere else.
 */
export function readClaudeCredentials(
  source: CredentialSource,
  account: string
): Promise<string | null> {
  return 'keychain' in source ? readKeychain(account) : readSmallFile(source.file)
}

/**
 * Asks the Claude account for its per-model weekly limits and says what to show of them.
 *
 * `poke` is for a report from a session that uses the stored sign-in: the stored sign-in is
 * looked at (as often as SIGN_IN_CHECK_MS allows), the account is asked when that sign-in was
 * not asked within USAGE_POLL_MS, and `onModels` gets the figures to show. `hide` is for a
 * report from any other session: the caller stops showing the figures, and they are not handed
 * out again until the stored sign-in has been looked at anew.
 *
 * The figures belong to the sign-in they were asked with, known by a digest of its token; the
 * token is read afresh each time, never kept, and only ever sent to Anthropic. They are shown
 * only while the stored sign-in is that one: not for another account after `/login`, not while
 * there is no usable sign-in, and not once the account has turned the token down. A request
 * that fails otherwise leaves the figures of that sign-in as they were.
 */
export function createModelUsagePoller(opts: {
  credentials(): Promise<string | null>
  fetch: UsageFetch
  now?(): number
  onModels(models: ModelUsage[]): void
}): { poke(): void; hide(): void } {
  const now = opts.now ?? Date.now
  let lastChecked: number | null = null
  let busy = false
  /** Counts the times the figures were hidden: a look that began before the last one is void. */
  let hidden = 0
  /** When each sign-in was last asked with; an entry older than the interval is dropped. */
  const asked = new Map<string, number>()
  /** The figures last received, and the sign-in they belong to. */
  let latest: { signIn: string; models: ModelUsage[] } | null = null

  async function ask(token: string, signIn: string): Promise<void> {
    const res = await opts.fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'error'
    })
    if (!res.ok) {
      // Nothing of a refusal is read, so it is not left to arrive either.
      await res.body?.cancel().catch(() => {})
      if (res.status === 401 || res.status === 403) latest = { signIn, models: [] }
      return
    }
    const text = await boundedText(res.body)
    if (text === null) return
    const models = parseModelLimits(JSON.parse(text), now())
    if (models) latest = { signIn, models }
  }

  async function look(): Promise<void> {
    const began = hidden
    const credentials = await opts.credentials().catch(() => null)
    // Reading can take as long as the user takes to answer the Keychain: the time is taken after.
    const at = now()
    const token = credentials === null ? null : accessTokenOf(credentials, at)
    const signIn = token === null ? null : createHash('sha256').update(token).digest('hex')
    const figures = (): ModelUsage[] =>
      signIn !== null && latest?.signIn === signIn ? latest.models : []
    for (const [key, when] of asked) if (at - when >= USAGE_POLL_MS) asked.delete(key)
    if (token !== null && signIn !== null && !asked.has(signIn)) {
      asked.set(signIn, at)
      // What is shown may belong to another sign-in: it goes before the answer is waited for.
      if (began === hidden && figures().length === 0) opts.onModels([])
      await ask(token, signIn).catch(() => {})
    }
    if (began === hidden) opts.onModels(figures())
  }

  return {
    hide() {
      hidden++
    },
    poke() {
      const at = now()
      if (busy || (lastChecked !== null && at - lastChecked < SIGN_IN_CHECK_MS)) return
      lastChecked = at
      busy = true
      look()
        .catch(() => {})
        .finally(() => (busy = false))
    }
  }
}
