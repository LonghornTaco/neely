import { describe, expect, it } from 'vitest'
import { contextPercent, contextWindow, latestCodexContext } from './context'

const count = (input: number, window?: number): string =>
  JSON.stringify({
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: input * 2 },
        last_token_usage: { input_tokens: input, cached_input_tokens: input - 5 },
        ...(window ? { model_context_window: window } : {})
      }
    }
  })

describe('latestCodexContext', () => {
  it('takes the last request and the window from the latest token count', () => {
    const lines = [count(1000, 475000), '{"type":"response_item"}', count(19897, 475000), '']
    expect(latestCodexContext(lines)).toEqual({ tokens: 19897, model: '', window: 475000 })
  })

  it('skips cut-off lines and counts without usage', () => {
    const empty = JSON.stringify({
      type: 'event_msg',
      payload: { type: 'token_count', info: null }
    })
    expect(latestCodexContext([count(42).slice(5), count(42), empty])).toEqual({
      tokens: 42,
      model: ''
    })
  })

  it('is null when nothing was counted yet', () => {
    expect(latestCodexContext([])).toBeNull()
    expect(latestCodexContext(['{"type":"session_meta","note":"token_count"}'])).toBeNull()
  })
})

describe('a recorded window', () => {
  it('is used instead of the estimate', () => {
    const usage = { tokens: 95000, model: '', window: 475000 }
    expect(contextWindow(usage)).toBe(475000)
    expect(contextPercent(usage)).toBe(20)
    expect(contextWindow({ tokens: 95000, model: '' })).toBe(200000)
  })
})
