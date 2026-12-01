import { describe, expect, it } from 'vitest'
import { definedEnv, SESSION_MARKER_VARS, sessionBaseEnv, stripSessionMarkers } from './sessionEnv'

describe('definedEnv', () => {
  it('drops undefined values and keeps the rest', () => {
    expect(definedEnv({ A: '1', B: undefined, C: '' })).toEqual({ A: '1', C: '' })
  })
})

describe('SESSION_MARKER_VARS', () => {
  it('is the reviewed list of parent-session markers', () => {
    expect([...SESSION_MARKER_VARS]).toEqual([
      'CLAUDECODE',
      'CLAUDE_CODE_CHILD_SESSION',
      'CLAUDE_CODE_SESSION_ID',
      'CLAUDE_CODE_BRIDGE_SESSION_ID',
      'CLAUDE_CODE_SESSION_ATTENDED',
      'CLAUDE_CODE_ENTRYPOINT',
      'CLAUDE_CODE_EXECPATH',
      'CLAUDE_CODE_MESSAGING_SOCKET',
      'CLAUDE_CODE_MESSAGING_TOKEN',
      'CLAUDE_PID',
      'AI_AGENT'
    ])
  })
})

describe('stripSessionMarkers', () => {
  it('removes every marker of a parent Claude Code session', () => {
    const env: Record<string, string> = { PATH: 'x' }
    for (const k of SESSION_MARKER_VARS) env[k] = 'v'
    expect(stripSessionMarkers(env)).toEqual({ PATH: 'x' })
  })

  it('matches names case-insensitively (Windows env names are case-insensitive)', () => {
    expect(stripSessionMarkers({ ClaudeCode: '1', ai_agent: 'a', Path: 'x' })).toEqual({
      Path: 'x'
    })
  })

  it('keeps user settings that share the CLAUDE_CODE_ prefix, CLAUDE_EFFORT and CLAUDE_CONFIG_DIR', () => {
    const keep = {
      CLAUDE_CODE_USE_BEDROCK: '1',
      CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Git\\bin\\bash.exe',
      CLAUDE_EFFORT: 'high',
      CLAUDE_CONFIG_DIR: 'D:\\claude',
      ANTHROPIC_API_KEY: 'k'
    }
    expect(stripSessionMarkers({ ...keep, CLAUDECODE: '1' })).toEqual(keep)
  })

  it('does not modify its input', () => {
    const env = { CLAUDECODE: '1' }
    stripSessionMarkers(env)
    expect(env).toEqual({ CLAUDECODE: '1' })
  })
})

describe('sessionBaseEnv', () => {
  it('drops undefined values and parent-session markers', () => {
    expect(sessionBaseEnv({ A: '1', B: undefined, CLAUDE_PID: '9', CLAUDE_EFFORT: 'low' })).toEqual(
      {
        A: '1',
        CLAUDE_EFFORT: 'low'
      }
    )
  })
})
