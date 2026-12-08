import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isInside, readTail, realPathInside } from './files'
import { listSubagents, readSubagentTranscript } from './subagents'
import { allowedTranscriptFile } from './transcript'

let base: string
let root: string
let outside: string

beforeEach(() => {
  // realpath: the temp folder itself may be reached through a link or a short name
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'am-files-')))
  root = path.join(base, 'root')
  outside = path.join(base, 'outside')
  fs.mkdirSync(root)
  fs.mkdirSync(outside)
})
afterEach(() => fs.rmSync(base, { recursive: true, force: true }))

/** A folder link that needs no special rights: a junction on Windows, a symlink elsewhere. */
function linkDir(target: string, link: string): void {
  fs.symlinkSync(target, link, 'junction')
}

describe('isInside', () => {
  it('is true below the root only', () => {
    expect(isInside(path.join(root, 'a', 'b.txt'), root)).toBe(true)
    expect(isInside(root, root)).toBe(false)
    expect(isInside(path.join(root, '..', 'outside', 'b.txt'), root)).toBe(false)
    expect(isInside(root + '-evil' + path.sep + 'b.txt', root)).toBe(false)
  })
})

describe('realPathInside', () => {
  it('returns the real path of a file inside a root', async () => {
    const file = path.join(root, 'a.jsonl')
    fs.writeFileSync(file, 'x')
    expect(await realPathInside(file, [root])).toBe(file)
  })

  it('is null for a missing file, a file outside, and no roots', async () => {
    const file = path.join(outside, 'a.jsonl')
    fs.writeFileSync(file, 'x')
    expect(await realPathInside(path.join(root, 'missing.jsonl'), [root])).toBeNull()
    expect(await realPathInside(file, [root])).toBeNull()
    expect(await realPathInside(file, [])).toBeNull()
  })

  it('is null for a path inside a root that a link leads out of it', async () => {
    fs.writeFileSync(path.join(outside, 'secret.jsonl'), 'secret')
    linkDir(outside, path.join(root, 'link'))
    const through = path.join(root, 'link', 'secret.jsonl')
    expect(fs.readFileSync(through, 'utf8')).toBe('secret') // the link works
    expect(await realPathInside(through, [root])).toBeNull()
    expect(await allowedTranscriptFile(through, [root])).toBeNull()
  })

  it('follows a link that stays inside the roots', async () => {
    fs.mkdirSync(path.join(root, 'real'))
    fs.writeFileSync(path.join(root, 'real', 'a.jsonl'), 'x')
    linkDir(path.join(root, 'real'), path.join(root, 'link'))
    expect(await allowedTranscriptFile(path.join(root, 'link', 'a.jsonl'), [root])).toBe(
      path.join(root, 'real', 'a.jsonl')
    )
  })
})

describe('subagent files behind a link', () => {
  it('are not listed or read when the link leads out of the allowed folders', async () => {
    const check = (file: string): Promise<string | null> => realPathInside(file, [root])
    const transcript = path.join(root, 'sess.jsonl')
    fs.writeFileSync(transcript, '')
    fs.mkdirSync(path.join(root, 'sess'))
    const elsewhere = path.join(outside, 'subagents')
    fs.mkdirSync(elsewhere)
    fs.writeFileSync(
      path.join(elsewhere, 'agent-a1.jsonl'),
      JSON.stringify({ type: 'user', message: { content: 'secret' } })
    )
    linkDir(elsewhere, path.join(root, 'sess', 'subagents'))
    expect(await listSubagents(transcript, 0)).toHaveLength(1) // reachable when nothing checks
    expect(await listSubagents(transcript, 0, check)).toEqual([])
    expect(await readSubagentTranscript(transcript, 'a1', check)).toEqual([])
  })
})

describe('readTail', () => {
  it('reads the end of a file and reports its size', async () => {
    const file = path.join(root, 'a.txt')
    fs.writeFileSync(file, '0123456789')
    const tail = await readTail(file, 4)
    expect(tail.buf.toString()).toBe('6789')
    expect(tail.size).toBe(10)
    expect((await readTail(file, 100)).buf.toString()).toBe('0123456789')
  })
})
