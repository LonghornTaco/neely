import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTranscriptReader, listSubagents, readSubagentTranscript } from './subagents'

let root: string
let transcript: string
let dir: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'am-sub-'))
  transcript = path.join(root, 'sess.jsonl')
  dir = path.join(root, 'sess', 'subagents')
  fs.mkdirSync(dir, { recursive: true })
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

function add(id: string, meta: unknown, lines: unknown[] = []): void {
  fs.writeFileSync(
    path.join(dir, `agent-${id}.jsonl`),
    lines.map((l) => JSON.stringify(l)).join('\n')
  )
  if (meta !== null) fs.writeFileSync(path.join(dir, `agent-${id}.meta.json`), JSON.stringify(meta))
}

describe('listSubagents', () => {
  it('is empty when the session has no subagents folder', async () => {
    expect(await listSubagents(path.join(root, 'other.jsonl'), 0)).toEqual([])
    expect(await listSubagents(path.join(root, 'not-a-transcript.txt'), 0)).toEqual([])
  })

  it('reads type, description and whether each one has finished', async () => {
    add('a1', { agentType: 'Explore', description: 'Find lookups', finished: true })
    add('b2', { agentType: 'general-purpose', description: 'Run tests' })
    add('c3', null)
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x')
    const kids = await listSubagents(transcript, 0)
    expect(kids.map((k) => k.id).sort()).toEqual(['a1', 'b2', 'c3'])
    const byId = Object.fromEntries(kids.map((k) => [k.id, k]))
    expect(byId.a1).toMatchObject({
      type: 'Explore',
      description: 'Find lookups',
      status: 'finished'
    })
    expect(byId.a1.endedAt).toBeGreaterThanOrEqual(byId.a1.startedAt)
    expect(byId.b2).toMatchObject({ type: 'general-purpose', status: 'working' })
    expect(byId.b2.endedAt).toBeUndefined()
    expect(byId.c3).toMatchObject({ type: 'subagent', description: '', status: 'working' })
  })

  it('leaves out subagents started before `since`', async () => {
    add('old', { agentType: 'Explore', finished: true })
    expect(await listSubagents(transcript, Date.now() + 60_000)).toEqual([])
  })
})

describe('readSubagentTranscript', () => {
  it('returns the entries of that subagent only', async () => {
    add('a1', {}, [{ type: 'user', message: { content: 'Task one' } }])
    add('b2', {}, [{ type: 'user', message: { content: 'Task two' } }])
    expect(await readSubagentTranscript(transcript, 'b2')).toEqual([
      { kind: 'task', text: 'Task two' }
    ])
  })

  it('is empty for an unknown or unsafe id', async () => {
    add('a1', {}, [{ type: 'user', message: { content: 'Task one' } }])
    expect(await readSubagentTranscript(transcript, 'nope')).toEqual([])
    expect(await readSubagentTranscript(transcript, '..\\..\\sess')).toEqual([])
  })
})

describe('createTranscriptReader', () => {
  const note = (text: string): string =>
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
  const file = (): string => path.join(dir, 'agent-a1.jsonl')
  const texts = (entries: { text?: string }[]): (string | undefined)[] => entries.map((e) => e.text)

  it('adds only what was appended', async () => {
    const read = createTranscriptReader()
    fs.writeFileSync(file(), note('one') + '\n')
    expect(texts(await read(transcript, 'a1'))).toEqual(['one'])
    fs.appendFileSync(file(), note('two') + '\n')
    expect(texts(await read(transcript, 'a1'))).toEqual(['one', 'two'])
  })

  it('waits for a line to be finished', async () => {
    const read = createTranscriptReader()
    fs.writeFileSync(file(), note('one') + '\n')
    await read(transcript, 'a1')
    const half = note('two')
    fs.appendFileSync(file(), half.slice(0, 20))
    expect(texts(await read(transcript, 'a1'))).toEqual(['one'])
    fs.appendFileSync(file(), half.slice(20) + '\n')
    expect(texts(await read(transcript, 'a1'))).toEqual(['one', 'two'])
  })

  it('does not repeat entries when two reads overlap', async () => {
    const read = createTranscriptReader()
    fs.writeFileSync(file(), note('one') + '\n')
    await read(transcript, 'a1')
    fs.appendFileSync(file(), note('two') + '\n')
    const [a, b] = await Promise.all([read(transcript, 'a1'), read(transcript, 'a1')])
    expect(texts(a)).toEqual(['one', 'two'])
    expect(texts(b)).toEqual(['one', 'two'])
    expect(texts(await read(transcript, 'a1'))).toEqual(['one', 'two'])
  })

  it('starts over when the file got smaller', async () => {
    const read = createTranscriptReader()
    fs.writeFileSync(file(), [note('a'), note('b'), note('c')].join('\n') + '\n')
    expect(await read(transcript, 'a1')).toHaveLength(3)
    fs.writeFileSync(file(), note('new') + '\n')
    expect(texts(await read(transcript, 'a1'))).toEqual(['new'])
  })

  it('starts from the tail when a file grew by more than MAX_READ', async () => {
    const read = createTranscriptReader(undefined, { maxRead: 200 })
    fs.writeFileSync(file(), note('one') + '\n')
    expect(texts(await read(transcript, 'a1'))).toEqual(['one'])
    const more = Array.from({ length: 10 }, (_, i) => note(`n${i}`))
    fs.appendFileSync(file(), more.join('\n') + '\n')
    const got = texts(await read(transcript, 'a1'))
    expect(got).not.toContain('one')
    expect(got.at(-1)).toBe('n9')
    expect(got.length).toBeLessThan(10)
  })

  it('forgets the least recently read file past the cap', async () => {
    const read = createTranscriptReader(undefined, { maxFiles: 2 })
    const at = (id: string): string => path.join(dir, `agent-${id}.jsonl`)
    fs.writeFileSync(at('a1'), note('one') + '\n')
    fs.writeFileSync(at('a2'), note('two') + '\n')
    fs.writeFileSync(at('a3'), note('six') + '\n')
    await read(transcript, 'a1')
    await read(transcript, 'a2')
    await read(transcript, 'a1')
    await read(transcript, 'a3') // a2 is now the least recently read: it is forgotten
    // Same size, other text: a remembered file answers from the cache, a forgotten one reads anew.
    fs.writeFileSync(at('a1'), note('ONE') + '\n')
    fs.writeFileSync(at('a2'), note('TWO') + '\n')
    expect(texts(await read(transcript, 'a1'))).toEqual(['one'])
    expect(texts(await read(transcript, 'a2'))).toEqual(['TWO'])
  })

  it('is empty for an unknown or unsafe id', async () => {
    const read = createTranscriptReader()
    add('a1', {}, [{ type: 'user', message: { content: 'Task one' } }])
    expect(await read(transcript, 'nope')).toEqual([])
    expect(await read(transcript, '..\\..\\sess')).toEqual([])
  })
})
