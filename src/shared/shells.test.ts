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

/** What Claude Code tells a session when one of its background agents stops. */
const agentNote = (agentId: string, waiting: boolean, t = 9000): string =>
  JSON.stringify({
    type: 'queue-operation',
    operation: 'enqueue',
    timestamp: at(t),
    content: waiting
      ? `<task-notification>\n<task-id>${agentId}</task-id>\n<status>completed</status>\n<summary>Agent "Build it" is waiting on its own background work</summary>\n<note>This agent stopped with background work of its own still running. It may resume on its own when that work completes or reports, and the same task-id notifies again if it does; the result below may be interim.</note>\n<result>The suite is still running.</result>\n</task-notification>`
      : `<task-notification>\n<task-id>${agentId}</task-id>\n<status>completed</status>\n<summary>Agent "Build it" finished</summary>\n<note>A task-notification fires each time this agent stops with no live background children of its own.</note>\n<result>Done.</result>\n</task-notification>`
  })

describe('agents waiting on their own background work', () => {
  it('an agent that stops with background work still running is waiting, until it notifies again', () => {
    const scan = newShellScan()
    scanShellLines(scan, [agentNote('a60ff5c5', true)], 0, 0)
    expect([...scan.waiting]).toEqual(['a60ff5c5'])
    scanShellLines(scan, [agentNote('a60ff5c5', true, 9100)], 0, 0)
    expect([...scan.waiting]).toEqual(['a60ff5c5'])
    scanShellLines(scan, [agentNote('a60ff5c5', false, 9900)], 0, 0)
    expect([...scan.waiting]).toEqual([])
  })

  it('an agent that just finishes, or a shell that ends, is not waiting', () => {
    const scan = newShellScan()
    scanShellLines(scan, [agentNote('a1', false), queued('bwnr1s3gz', 'completed')], 0, 0)
    expect([...scan.waiting]).toEqual([])
  })

  it('a result that only quotes the words does not count', () => {
    const scan = newShellScan()
    const quoted = JSON.stringify({
      type: 'queue-operation',
      operation: 'enqueue',
      timestamp: at(9000),
      content: `<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent "x" finished</summary>\n<result>It said: stopped with background work of its own still running</result>\n</task-notification>`
    })
    scanShellLines(scan, [quoted], 0, 0)
    expect([...scan.waiting]).toEqual([])
  })
})

/** The result line of a TaskStop call, as Claude Code writes it to the session's transcript. */
const stopResult = (taskId: string, ok = true, t = 9800): string => {
  const result = ok
    ? {
        message: `Successfully stopped task: ${taskId} (Build it)`,
        task_id: taskId,
        task_type: 'local_agent',
        command: 'Build it'
      }
    : `Error: No task found with ID: ${taskId}`
  return JSON.stringify({
    type: 'user',
    timestamp: at(t),
    toolUseResult: result,
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'stop1',
          content: typeof result === 'string' ? result : JSON.stringify(result),
          ...(ok ? {} : { is_error: true })
        }
      ]
    }
  })
}

describe('a waiting agent that its session stops', () => {
  it('is no longer waiting once the stop has succeeded', () => {
    const scan = newShellScan()
    scanShellLines(scan, [agentNote('a60ff5c5', true)], 0, 0)
    scanShellLines(scan, [stopResult('a60ff5c5')], 0, 0)
    expect([...scan.waiting]).toEqual([])
  })

  it('stays waiting when the stop failed', () => {
    const scan = newShellScan()
    scanShellLines(scan, [agentNote('a60ff5c5', true), stopResult('a60ff5c5', false)], 0, 0)
    expect([...scan.waiting]).toEqual(['a60ff5c5'])
  })

  it('stays waiting when another task was stopped', () => {
    const scan = newShellScan()
    scanShellLines(scan, [agentNote('a60ff5c5', true), stopResult('b2')], 0, 0)
    expect([...scan.waiting]).toEqual(['a60ff5c5'])
  })

  it('is waiting again if the waiting notice comes after the stop', () => {
    const scan = newShellScan()
    scanShellLines(scan, [stopResult('a60ff5c5', true, 8000), agentNote('a60ff5c5', true)], 0, 0)
    expect([...scan.waiting]).toEqual(['a60ff5c5'])
  })

  it('a subagent stopping a task of its own does not count', () => {
    const scan = newShellScan()
    const side = JSON.stringify({ ...JSON.parse(stopResult('a60ff5c5')), isSidechain: true })
    scanShellLines(scan, [agentNote('a60ff5c5', true), side], 0, 0)
    expect([...scan.waiting]).toEqual(['a60ff5c5'])
  })

  it('a successful stop also drops a shell with that id', () => {
    const scan = newShellScan()
    scanShellLines(scan, [start('u1', CMD), running('u1', 'bwnr1s3gz')], 0, 0)
    scanShellLines(scan, [stopResult('bwnr1s3gz')], 0, 0)
    expect(shellKids(scan)).toEqual([])
  })
})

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

  it('drops it at the queued notification, and the repeat changes nothing', () => {
    const scan = newShellScan()
    scanShellLines(
      scan,
      [start('u1', CMD), running('u1', 'bwnr1s3gz'), start('u2', CMD), running('u2', 'bother001')],
      0,
      0
    )
    scanShellLines(scan, [queued('bwnr1s3gz', 'completed')], 0, 0)
    expect(shellKids(scan).map((k) => k.id)).toEqual(['bother001'])
    scanShellLines(scan, [told('bwnr1s3gz', 'failed')], 0, 0)
    expect(shellKids(scan).map((k) => k.id)).toEqual(['bother001'])
  })

  const stopCall = (tool: string, input: object): string =>
    JSON.stringify({
      type: 'assistant',
      timestamp: at(5000),
      message: { content: [{ type: 'tool_use', id: 'stop1', name: tool, input }] }
    })

  it('drops it once Claude has stopped it, not when Claude asks to', () => {
    const scan = newShellScan()
    const stop = stopCall('TaskStop', { task_id: 'bwnr1s3gz' })
    scanShellLines(scan, [start('u1', CMD), running('u1', 'bwnr1s3gz'), stop], 0, 0)
    expect(shellKids(scan).map((k) => k.id)).toEqual(['bwnr1s3gz'])
    scanShellLines(scan, [stopResult('bwnr1s3gz')], 0, 0)
    expect(shellKids(scan)).toEqual([])
  })

  it('keeps it when the stop is refused or fails: it is still running', () => {
    const scan = newShellScan()
    const stop = stopCall('TaskStop', { task_id: 'bwnr1s3gz' })
    scanShellLines(
      scan,
      [start('u1', CMD), running('u1', 'bwnr1s3gz'), stop, stopResult('bwnr1s3gz', false)],
      0,
      0
    )
    expect(shellKids(scan).map((k) => k.id)).toEqual(['bwnr1s3gz'])
  })

  it('drops it on any stop result that is not an error, whatever its wording', () => {
    const scan = newShellScan()
    const stop = stopCall('KillShell', { shell_id: 'bwnr1s3gz' })
    const done = JSON.stringify({
      type: 'user',
      timestamp: at(5100),
      toolUseResult: { shell_id: 'bwnr1s3gz' },
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'stop1', content: 'Shell killed' }]
      }
    })
    scanShellLines(scan, [start('u1', CMD), running('u1', 'bwnr1s3gz'), stop, done], 0, 0)
    expect(shellKids(scan)).toEqual([])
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
