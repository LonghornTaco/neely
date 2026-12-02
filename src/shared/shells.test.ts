import { describe, expect, it } from 'vitest'
import { newShellScan, scanShellLines, shellKids } from './shells'
import { kidsLabel } from './subagents'

const OUT = 'C:\\Temp\\claude\\abc\\sess\\tasks\\bwnr1s3gz.output'
const at = (s: number): string => new Date(s).toISOString()

const start = (useId: string, input: object, t = 1000): string =>
  JSON.stringify({
    type: 'assistant',
    timestamp: at(t),
    message: { content: [{ type: 'tool_use', id: useId, name: 'Bash', input }] }
  })
const running = (useId: string, taskId: string, t = 2000): string =>
  JSON.stringify({
    type: 'user',
    timestamp: at(t),
    toolUseResult: { stdout: '', backgroundTaskId: taskId },
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: useId,
          content: `Command running in background with ID: ${taskId}. Output is being written to: ${OUT}. You will be notified.`
        }
      ]
    }
  })
const note = (taskId: string, status: string): string =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>t</tool-use-id>\n<output-file>${OUT}</output-file>\n<status>${status}</status>\n<summary>Background command "x" completed</summary>\n</task-notification>`
const queued = (taskId: string, status: string, t = 9000): string =>
  JSON.stringify({
    type: 'queue-operation',
    operation: 'enqueue',
    timestamp: at(t),
    content: note(taskId, status)
  })
const told = (taskId: string, status: string, t = 9500): string =>
  JSON.stringify({
    type: 'user',
    timestamp: at(t),
    message: { role: 'user', content: note(taskId, status) }
  })

const CMD = {
  command: 'npm run checks\necho done',
  description: 'Run every check',
  run_in_background: true
}

describe('scanShellLines', () => {
  it('finds a shell when its command result says it runs in the background', () => {
    const scan = newShellScan()
    scanShellLines(scan, [start('u1', CMD)], 0, 0)
    expect(shellKids(scan)).toEqual([])
    scanShellLines(scan, [running('u1', 'bwnr1s3gz')], 0, 0)
    expect([...scan.shells.values()]).toEqual([
      {
        id: 'bwnr1s3gz',
        command: CMD.command,
        description: 'Run every check',
        status: 'working',
        startedAt: 2000,
        outputFile: OUT
      }
    ])
    expect(shellKids(scan)).toEqual([
      {
        id: 'bwnr1s3gz',
        kind: 'shell',
        type: 'shell',
        description: 'Run every check',
        status: 'working',
        startedAt: 2000
      }
    ])
  })

  it('ends it at the queued notification, and the repeat changes nothing', () => {
    const scan = newShellScan()
    scanShellLines(scan, [start('u1', CMD), running('u1', 'bwnr1s3gz')], 0, 0)
    scanShellLines(scan, [queued('bwnr1s3gz', 'completed')], 0, 0)
    scanShellLines(scan, [told('bwnr1s3gz', 'failed')], 0, 0)
    expect(shellKids(scan)[0]).toMatchObject({
      status: 'finished',
      result: 'completed',
      endedAt: 9000
    })
  })

  it('ends it when Claude stops it', () => {
    const scan = newShellScan()
    const stop = JSON.stringify({
      type: 'assistant',
      timestamp: at(5000),
      message: {
        content: [{ type: 'tool_use', id: 'u2', name: 'TaskStop', input: { task_id: 'bwnr1s3gz' } }]
      }
    })
    scanShellLines(scan, [start('u1', CMD), running('u1', 'bwnr1s3gz'), stop], 0, 0)
    expect(shellKids(scan)[0]).toMatchObject({
      status: 'finished',
      result: 'stopped',
      endedAt: 5000
    })
  })

  it('ignores shells from before the cutoff, subagent lines, other notifications and bad lines', () => {
    const scan = newShellScan()
    const side = JSON.parse(running('u9', 'bside0001')) as Record<string, unknown>
    scanShellLines(
      scan,
      [
        start('u1', CMD),
        running('u1', 'bold00001', 2000),
        JSON.stringify({ ...side, isSidechain: true }),
        queued('aa7ef75a6fd69a5b6', 'completed'),
        '{"type":"user","toolUseResult":{"backgroundTaskId":"bcut',
        JSON.stringify({
          type: 'user',
          message: { content: 'see "backgroundTaskId" and <task-notification>' }
        })
      ],
      3000,
      0
    )
    expect(shellKids(scan)).toEqual([])
  })

  it('falls back to the first line of the command, and to now for the time', () => {
    const scan = newShellScan()
    const noTime = JSON.parse(running('u1', 'bwnr1s3gz')) as Record<string, unknown>
    delete noTime.timestamp
    scanShellLines(scan, [start('u1', { command: CMD.command }), JSON.stringify(noTime)], 0, 7777)
    expect(shellKids(scan)[0]).toMatchObject({ description: 'npm run checks', startedAt: 7777 })
  })
})

describe('kidsLabel', () => {
  const kid = (kind?: 'shell') => ({
    id: 'x',
    type: 't',
    description: '',
    status: 'working' as const,
    startedAt: 0,
    ...(kind ? { kind } : {})
  })
  it('counts subagents and shells apart', () => {
    expect(kidsLabel([kid()])).toBe('1 subagent')
    expect(kidsLabel([kid(), kid()])).toBe('2 subagents')
    expect(kidsLabel([kid('shell')])).toBe('1 shell')
    expect(kidsLabel([kid(), kid('shell'), kid('shell')])).toBe('1 subagent, 2 shells')
  })
})
