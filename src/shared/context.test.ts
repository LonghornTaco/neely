import { describe, expect, it } from 'vitest'
import {
  contextPercent,
  contextWindowFor,
  extractTranscriptPath,
  formatTokens,
  latestContext,
  meterLevel,
  modelLabel,
  parseStatusLine
} from './context'

describe('meterLevel', () => {
  it('is amber from 75 and red from 90', () => {
    expect([0, 74, 75, 89, 90, 100].map(meterLevel)).toEqual([
      'ok',
      'ok',
      'warn',
      'warn',
      'critical',
      'critical'
    ])
  })
})

const reply = (usage: object, extra: object = {}): string =>
  JSON.stringify({ type: 'assistant', message: { model: 'claude-sonnet-5-5', usage }, ...extra })

describe('latestContext', () => {
  it('sums fresh, cache-written and cache-read input tokens of the last reply', () => {
    const lines = [
      reply({ input_tokens: 10, cache_read_input_tokens: 1000 }),
      JSON.stringify({ type: 'user', message: { content: 'hi' } }),
      reply({
        input_tokens: 4,
        cache_creation_input_tokens: 20,
        cache_read_input_tokens: 477679,
        output_tokens: 932
      })
    ]
    expect(latestContext(lines)).toEqual({ tokens: 477703, model: 'claude-sonnet-5-5' })
  })

  it('skips subagent replies', () => {
    const lines = [
      reply({ input_tokens: 5000 }),
      reply({ input_tokens: 99 }, { isSidechain: true })
    ]
    expect(latestContext(lines)?.tokens).toBe(5000)
  })

  it('reads subagent replies when asked to, for a subagent transcript', () => {
    const lines = [
      reply({ input_tokens: 5000 }),
      reply({ input_tokens: 99 }, { isSidechain: true })
    ]
    expect(latestContext(lines, { sidechain: true })?.tokens).toBe(99)
  })

  it('skips cut-off and non-JSON lines', () => {
    const cut = reply({ input_tokens: 777 }).slice(20)
    expect(latestContext([cut, reply({ input_tokens: 42 }), 'not json "usage"'])?.tokens).toBe(42)
  })

  it('skips replies with no usable usage', () => {
    const lines = [reply({ input_tokens: 300 }), reply({ input_tokens: 0 }), reply({})]
    expect(latestContext(lines)?.tokens).toBe(300)
  })

  it('returns null when there is no reply', () => {
    expect(latestContext([])).toBeNull()
    expect(latestContext([JSON.stringify({ type: 'user', usage: 1 })])).toBeNull()
  })

  it('ignores non-numeric and negative token fields', () => {
    const line = reply({
      input_tokens: 'many',
      cache_read_input_tokens: -5,
      cache_creation_input_tokens: 7
    })
    expect(latestContext([line])?.tokens).toBe(7)
  })
})

describe('contextWindowFor and contextPercent', () => {
  it('assumes 200k unless something says otherwise', () => {
    expect(contextWindowFor('claude-sonnet-5-5', 50_000)).toBe(200_000)
    expect(contextPercent({ tokens: 50_000, model: 'claude-sonnet-5-5' })).toBe(25)
  })

  it('uses 1M for models known to run with it, a [1m] marker, or usage past 200k', () => {
    expect(contextWindowFor('claude-fable-5-2', 10)).toBe(1_000_000)
    expect(contextWindowFor('claude-mythos-5', 10)).toBe(1_000_000)
    expect(contextWindowFor('claude-sonnet-5-5[1m]', 10)).toBe(1_000_000)
    expect(contextWindowFor('claude-sonnet-5-5', 200_001)).toBe(1_000_000)
    expect(contextPercent({ tokens: 477_703, model: 'claude-fable-5-2' })).toBe(48)
  })

  it('clamps to 0..100', () => {
    expect(contextPercent({ tokens: 2_000_000, model: 'x' })).toBe(100)
    expect(contextPercent({ tokens: 0, model: 'x' })).toBe(0)
  })
})

describe('formatTokens', () => {
  it('formats small, thousand and million counts', () => {
    expect(formatTokens(950)).toBe('950')
    expect(formatTokens(47_300)).toBe('47k')
    expect(formatTokens(477_703)).toBe('478k')
    expect(formatTokens(999_700)).toBe('1.0M')
    expect(formatTokens(1_240_000)).toBe('1.2M')
  })
})

describe('modelLabel', () => {
  it('names a model by family and version', () => {
    expect(modelLabel('claude-fable-5-2')).toBe('Fable 5.2')
    expect(modelLabel('claude-opus-5-5')).toBe('Opus 5.5')
    expect(modelLabel('claude-haiku-5-5')).toBe('Haiku 5.5')
  })

  it('drops a date suffix', () => {
    expect(modelLabel('claude-sonnet-4-5-20250929')).toBe('Sonnet 4.5')
  })

  it('drops a [1m] suffix', () => {
    expect(modelLabel('claude-opus-5-5[1m]')).toBe('Opus 5.5')
  })

  it('returns anything else unchanged', () => {
    expect(modelLabel('gpt-5-codex')).toBe('gpt-5-codex')
    expect(modelLabel('claude-opus')).toBe('claude-opus')
    expect(modelLabel('')).toBe('')
  })
})

describe('extractTranscriptPath', () => {
  it('reads the path from a whole body, unescaping backslashes', () => {
    const body = JSON.stringify({
      session_id: 's',
      transcript_path: "C:\\Users\\O'Brien\\.claude\\projects\\p\\a.jsonl",
      cwd: 'C:\\x'
    })
    expect(extractTranscriptPath(body)).toBe("C:\\Users\\O'Brien\\.claude\\projects\\p\\a.jsonl")
  })

  it('reads the path from a body that is cut off later', () => {
    const body = JSON.stringify({
      transcript_path: '/home/u/.claude/projects/p/a.jsonl',
      big: 'x'.repeat(50)
    })
    expect(extractTranscriptPath(body.slice(0, 70))).toBe('/home/u/.claude/projects/p/a.jsonl')
  })

  it('returns undefined when missing, empty or not a string', () => {
    expect(extractTranscriptPath('{}')).toBeUndefined()
    expect(extractTranscriptPath('{"transcript_path":""}')).toBeUndefined()
    expect(extractTranscriptPath('{"transcript_path":12}')).toBeUndefined()
    expect(extractTranscriptPath('')).toBeUndefined()
  })
})

describe('parseStatusLine', () => {
  const input = {
    model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
    context_window: {
      context_window_size: 1_000_000,
      current_usage: {
        input_tokens: 2,
        output_tokens: 870,
        cache_creation_input_tokens: 1697,
        cache_read_input_tokens: 187_446
      },
      used_percentage: 19
    }
  }

  it('reads the window size and the input-side tokens of the latest reply', () => {
    const r = parseStatusLine(input)
    expect(r).toEqual({ window: 1_000_000, tokens: 189_145, model: 'claude-opus-5-5' })
    expect(contextPercent(r!)).toBe(19)
  })

  it('reports the window with no tokens before the first reply', () => {
    const fresh = { context_window: { context_window_size: 200_000, current_usage: null } }
    expect(parseStatusLine(fresh)).toEqual({ window: 200_000, tokens: 0, model: '' })
  })

  it('is null without a window size', () => {
    expect(parseStatusLine(null)).toBeNull()
    expect(parseStatusLine('x')).toBeNull()
    expect(parseStatusLine({ model: { id: 'm' } })).toBeNull()
    expect(parseStatusLine({ context_window: { context_window_size: 'big' } })).toBeNull()
  })
})
