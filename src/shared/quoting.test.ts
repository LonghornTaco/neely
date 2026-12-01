import { describe, expect, it } from 'vitest'
import { psQuote, quoteDroppedPaths } from './quoting'

describe('psQuote', () => {
  it('single-quotes and doubles embedded quotes', () => {
    expect(psQuote("C:\\Users\\O'Brien\\x.json")).toBe("'C:\\Users\\O''Brien\\x.json'")
  })
})

describe('quoteDroppedPaths', () => {
  it('joins plain paths', () => {
    expect(quoteDroppedPaths(['C:\\a\\b.png'])).toBe('C:\\a\\b.png')
  })
  it('double-quotes paths with whitespace', () => {
    expect(quoteDroppedPaths(['C:\\my docs\\a.png', 'C:\\b.txt'])).toBe(
      '"C:\\my docs\\a.png" C:\\b.txt'
    )
  })
  it('returns empty string for no paths', () => {
    expect(quoteDroppedPaths([])).toBe('')
  })
})
