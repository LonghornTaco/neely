import { describe, expect, it } from 'vitest'
import {
  createEntryParser,
  ENTRY_MAX,
  isAgentId,
  parseSubagentEntries,
  runningSubagents,
  sameSubagents,
  subagentDirFor,
  type SubagentInfo
} from './subagents'

const line = (type: string, content: unknown): string =>
  JSON.stringify({ type, isSidechain: true, message: { role: type, content } })

describe('isAgentId', () => {
  it('accepts plain ids and rejects anything that could leave the folder', () => {
    expect(isAgentId('a0e19799d8f1346c2')).toBe(true)
    expect(isAgentId('..\\x')).toBe(false)
    expect(isAgentId('a/b')).toBe(false)
    expect(isAgentId('')).toBe(false)
    expect(isAgentId(7)).toBe(false)
  })
})

describe('subagentDirFor', () => {
  it('is the subagents folder named after the transcript', () => {
    expect(subagentDirFor('C:\\p\\abc.jsonl', '\\')).toBe('C:\\p\\abc\\subagents')
    expect(subagentDirFor('C:\\p\\abc.txt', '\\')).toBeNull()
  })
})

describe('createEntryParser', () => {
  it('pairs a command with its output across pushes', () => {
    const parser = createEntryParser()
    expect(
      parser.push([
        line('assistant', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }])
      ])
    ).toEqual([{ kind: 'bash', text: 'ls' }])
    expect(
      parser.push([line('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'a\nb' }])])
    ).toEqual([{ kind: 'out', text: 'a\nb' }])
  })
})

describe('parseSubagentEntries', () => {
  it('lists the task, notes, tools and the start of command output', () => {
    const entries = parseSubagentEntries([
      line('user', 'Find every order lookup'),
      line('assistant', [{ type: 'thinking', thinking: 'hmm' }]),
      line('assistant', [{ type: 'text', text: ' Looking at the repository. ' }]),
      line('assistant', [
        { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'src/a.ts' } }
      ]),
      line('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'file body' }]),
      line('assistant', [
        { type: 'tool_use', id: 't2', name: 'Grep', input: { pattern: 'findBy', path: 'src' } }
      ]),
      line('assistant', [
        { type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'npm test' } }
      ]),
      line('user', [
        {
          type: 'tool_result',
          tool_use_id: 't3',
          content: [{ type: 'text', text: '\n41 passed\n2 failed\nline3\nline4\nline5\n' }]
        }
      ]),
      line('assistant', [
        { type: 'tool_use', id: 't4', name: 'WebFetch', input: { url: 'https://x.test' } }
      ])
    ])
    expect(entries).toEqual([
      { kind: 'task', text: 'Find every order lookup' },
      { kind: 'note', text: 'Looking at the repository.' },
      { kind: 'read', text: 'src/a.ts' },
      { kind: 'search', text: '"findBy" in src' },
      { kind: 'bash', text: 'npm test' },
      { kind: 'out', text: '41 passed\n2 failed\nline3\n(2 more lines)' },
      { kind: 'tool', text: 'WebFetch: https://x.test' }
    ])
  })

  it('skips broken and unrelated lines, and keeps only the latest entries', () => {
    const many = Array.from({ length: ENTRY_MAX + 5 }, (_, i) =>
      line('assistant', [{ type: 'text', text: `n${i}` }])
    )
    const entries = parseSubagentEntries([
      '{"type":"assistant","message":{"content":[{"type":"te',
      JSON.stringify({ type: 'system', message: { content: 'x' } }),
      ...many
    ])
    expect(entries).toHaveLength(ENTRY_MAX)
    expect(entries.at(-1)).toEqual({ kind: 'note', text: `n${ENTRY_MAX + 4}` })
  })

  it('cuts very long text', () => {
    const [e] = parseSubagentEntries([line('user', 'x'.repeat(5000))])
    expect(e.text.length).toBeLessThan(700)
    expect(e.text.endsWith(' ...')).toBe(true)
  })
})

describe('sameSubagents', () => {
  const kid: SubagentInfo = {
    id: 'a',
    type: 'Explore',
    description: 'd',
    status: 'working',
    startedAt: 1
  }
  it('compares what the UI shows', () => {
    expect(sameSubagents(undefined, [])).toBe(true)
    expect(sameSubagents([kid], [{ ...kid }])).toBe(true)
    expect(sameSubagents([kid], [{ ...kid, status: 'finished', endedAt: 5 }])).toBe(false)
    expect(sameSubagents([kid], [])).toBe(false)
  })

  it('sameSubagents sees a changed model', () => {
    expect(sameSubagents([{ ...kid, model: 'opus' }], [{ ...kid, model: 'sonnet' }])).toBe(false)
    expect(sameSubagents([kid], [{ ...kid, model: 'sonnet' }])).toBe(false)
  })
})

describe('runningSubagents', () => {
  it('runningSubagents keeps the model of a waiting child', () => {
    const done: SubagentInfo = {
      id: 'a',
      type: 'Explore',
      description: 'd',
      status: 'finished',
      startedAt: 1,
      endedAt: 5,
      model: 'opus'
    }
    const [k] = runningSubagents([done], new Set(['a']))
    expect(k.status).toBe('working')
    expect(k.model).toBe('opus')
    expect(k.endedAt).toBeUndefined()
  })
})
