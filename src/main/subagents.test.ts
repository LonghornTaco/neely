import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listSubagents, readSubagentTranscript } from './subagents'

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
