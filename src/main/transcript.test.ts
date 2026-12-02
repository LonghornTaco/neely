import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { latestContext } from '@shared/context'
import { isAllowedTranscriptPath, readLatestContext } from './transcript'

const reply = (tokens: number, extra: object = {}): string =>
  JSON.stringify({
    type: 'assistant',
    message: { model: 'claude-fable-5-2', usage: { input_tokens: tokens } },
    ...extra
  })

describe('isAllowedTranscriptPath', () => {
  const root = path.join(os.tmpdir(), 'am-root', '.claude')
  it('accepts a .jsonl file inside an allowed root', () => {
    expect(isAllowedTranscriptPath(path.join(root, 'projects', 'p', 'a.jsonl'), [root])).toBe(true)
  })
  it('rejects other extensions, relative paths and paths outside the roots', () => {
    expect(isAllowedTranscriptPath(path.join(root, 'settings.json'), [root])).toBe(false)
    expect(isAllowedTranscriptPath('projects/a.jsonl', [root])).toBe(false)
    expect(isAllowedTranscriptPath(path.join(os.tmpdir(), 'a.jsonl'), [root])).toBe(false)
    expect(isAllowedTranscriptPath(path.join(root, '..', 'other', 'a.jsonl'), [root])).toBe(false)
    expect(isAllowedTranscriptPath(root + '-evil' + path.sep + 'a.jsonl', [root])).toBe(false)
  })
  it('rejects everything when there are no roots', () => {
    expect(isAllowedTranscriptPath(path.join(root, 'a.jsonl'), [])).toBe(false)
  })
})

describe('readLatestContext', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-transcript-'))
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('returns the latest reply usage from a small file', async () => {
    const file = path.join(dir, 'a.jsonl')
    fs.writeFileSync(file, [reply(100), reply(2500), ''].join('\n'))
    await expect(readLatestContext(file, latestContext)).resolves.toEqual({
      tokens: 2500,
      model: 'claude-fable-5-2'
    })
  })

  it('finds a reply that sits before more than one read chunk of other lines', async () => {
    const file = path.join(dir, 'b.jsonl')
    const filler = JSON.stringify({ type: 'api-request-blob', data: 'x'.repeat(700 * 1024) })
    fs.writeFileSync(file, [reply(4242), filler, ''].join('\n'))
    await expect(readLatestContext(file, latestContext)).resolves.toMatchObject({ tokens: 4242 })
  })

  it('returns null for a missing file or a file with no reply', async () => {
    await expect(
      readLatestContext(path.join(dir, 'missing.jsonl'), latestContext)
    ).resolves.toBeNull()
    const file = path.join(dir, 'c.jsonl')
    fs.writeFileSync(file, JSON.stringify({ type: 'user' }) + '\n')
    await expect(readLatestContext(file, latestContext)).resolves.toBeNull()
  })
})
