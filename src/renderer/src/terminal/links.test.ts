import { describe, expect, it, vi } from 'vitest'
import { createLinkHandler } from './links'

describe('createLinkHandler', () => {
  it('opens an OSC 8 hyperlink with the given opener, without a confirm dialog', () => {
    const open = vi.fn()
    const confirmSpy = vi.fn()
    vi.stubGlobal('confirm', confirmSpy)
    const range = { start: { x: 1, y: 1 }, end: { x: 21, y: 1 } }
    createLinkHandler(open).activate({} as MouseEvent, 'https://example.com/x', range)
    expect(open).toHaveBeenCalledWith('https://example.com/x')
    expect(confirmSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('leaves non-http(s) hyperlinks to xterm, which then ignores them', () => {
    expect(createLinkHandler(vi.fn()).allowNonHttpProtocols).toBe(false)
  })
})
