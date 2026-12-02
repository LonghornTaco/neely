import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { shellKids, type ShellRecord } from '@shared/shells'
import { readShellOutput, readShells } from './shells'

let root: string
let transcript: string
let tasks: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'am-shell-'))
  transcript = path.join(root, 'sess.jsonl')
  tasks = path.join(root, 'claude', 'abc', 'sess', 'tasks')
  fs.mkdirSync(tasks, { recursive: true })
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const at = (s: number): string => new Date(s).toISOString()
const start = (useId: string): string =>
  JSON.stringify({
    type: 'assistant',
    timestamp: at(1000),
    message: {
      content: [
        {
          type: 'tool_use',
          id: useId,
          name: 'Bash',
          input: { command: 'café --run', description: 'Run it' }
        }
      ]
    }
  })
const running = (useId: string, taskId: string): string =>
  JSON.stringify({
    type: 'user',
    timestamp: at(2000),
    toolUseResult: { backgroundTaskId: taskId },
    message: {
      content: [
        { type: 'tool_result', tool_use_id: useId, content: 'Command running in background' }
      ]
    }
  })
const ended = (taskId: string): string =>
  JSON.stringify({
    type: 'queue-operation',
    operation: 'enqueue',
    timestamp: at(9000),
    content: `<task-notification>\n<task-id>${taskId}</task-id>\n<status>completed</status>\n</task-notification>`
  })

describe('readShells', () => {
  it('reads only what was added, and waits for a line to be complete', async () => {
    fs.writeFileSync(transcript, `${start('u1')}\n`)
    let tail = await readShells(transcript, undefined, 0, 0)
    expect(shellKids(tail.scan)).toEqual([])
    const line = `${running('u1', 'bshell001')}\n`
    const half = Buffer.from(line).length - 20
    fs.appendFileSync(transcript, Buffer.from(line).subarray(0, half))
    tail = await readShells(transcript, tail, 0, 0)
    expect(shellKids(tail.scan)).toEqual([])
    fs.appendFileSync(transcript, Buffer.from(line).subarray(half))
    tail = await readShells(transcript, tail, 0, 0)
    expect(shellKids(tail.scan)).toMatchObject([
      { id: 'bshell001', status: 'working', description: 'Run it' }
    ])
    expect(tail.scan.shells.get('bshell001')?.command).toBe('café --run')
    expect(tail.offset).toBe(fs.statSync(transcript).size)

    fs.appendFileSync(transcript, `${ended('bshell001')}\n`)
    tail = await readShells(transcript, tail, 0, 0)
    expect(shellKids(tail.scan)).toMatchObject([{ status: 'finished', result: 'completed' }])
    expect(await readShells(transcript, tail, 0, 0)).toEqual(tail)
  })

  it('starts over for another file or a shortened one, and keeps its state if unreadable', async () => {
    fs.writeFileSync(transcript, `${start('u1')}\n${running('u1', 'bshell001')}\n`)
    const tail = await readShells(transcript, undefined, 0, 0)
    expect(shellKids(tail.scan)).toHaveLength(1)
    expect(await readShells(path.join(root, 'gone.jsonl'), tail, 0, 0)).toBe(tail)
    fs.writeFileSync(transcript, `${start('u1')}\n`)
    expect(shellKids((await readShells(transcript, tail, 0, 0)).scan)).toEqual([])
    const other = path.join(root, 'other.jsonl')
    fs.writeFileSync(other, '')
    expect(shellKids((await readShells(other, tail, 0, 0)).scan)).toEqual([])
    expect((await readShells(path.join(root, 'none.jsonl'), undefined, 0, 0)).offset).toBe(0)
  })
})

describe('readShellOutput', () => {
  const shell = (over: Partial<ShellRecord> = {}): ShellRecord => ({
    id: 'bshell001',
    command: 'npm test',
    description: '',
    status: 'working',
    startedAt: 0,
    outputFile: path.join(tasks, 'bshell001.output'),
    ...over
  })
  const roots = (): string[] => [path.join(root, 'claude')]

  it('shows the command and the output, without color codes', async () => {
    fs.writeFileSync(path.join(tasks, 'bshell001.output'), 'one\r\n\x1b[32mtwo\x1b[0m\r\n')
    expect(await readShellOutput(shell(), roots())).toEqual([
      { kind: 'bash', text: 'npm test' },
      { kind: 'out', text: 'one\ntwo' }
    ])
  })

  it('shows only the end of a long output, from a whole line', async () => {
    const lines = Array.from({ length: 5000 }, (_, i) => `line ${i}`)
    fs.writeFileSync(path.join(tasks, 'bshell001.output'), lines.join('\n'))
    const out = (await readShellOutput(shell(), roots()))[1].text
    expect(out.startsWith('...\nline ')).toBe(true)
    expect(out.endsWith('line 4999')).toBe(true)
    expect(out.length).toBeLessThan(33 * 1024)
  })

  it('reads nothing outside a tasks folder of the allowed roots', async () => {
    const command = [{ kind: 'bash', text: 'npm test' }]
    const stray = path.join(root, 'bshell001.output')
    fs.writeFileSync(stray, 'secret')
    fs.writeFileSync(path.join(tasks, 'other.output'), 'secret')
    fs.writeFileSync(path.join(tasks, 'bshell001.output'), 'fine')
    expect(await readShellOutput(shell({ outputFile: stray }), roots())).toEqual(command)
    const other = path.join(tasks, 'other.output')
    expect(await readShellOutput(shell({ outputFile: other }), roots())).toEqual(command)
    expect(await readShellOutput(shell({ outputFile: 'bshell001.output' }), roots())).toEqual(
      command
    )
    expect(await readShellOutput(shell({ outputFile: undefined }), roots())).toEqual(command)
    expect(await readShellOutput(shell(), [path.join(root, 'elsewhere')])).toEqual(command)
    expect(await readShellOutput(shell(), roots())).toHaveLength(2)
  })
})
