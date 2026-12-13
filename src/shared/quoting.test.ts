import { describe, expect, it } from 'vitest'
import { psQuote, quoteDroppedPaths } from './quoting'

describe('psQuote', () => {
  it('single-quotes and doubles embedded quotes', () => {
    expect(psQuote("C:\\Users\\O'Brien\\x.json")).toBe("'C:\\Users\\O''Brien\\x.json'")
  })
  it('doubles the typographic single quotes PowerShell also ends a string at', () => {
    expect(psQuote('O\u2019Neil \u2018a\u201ab\u201b')).toBe(
      "'O\u2019\u2019Neil \u2018\u2018a\u201a\u201ab\u201b\u201b'"
    )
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
  it('passes apostrophes through raw', () => {
    expect(quoteDroppedPaths(["C:\\Users\\O'Brien\\a.png"])).toBe("C:\\Users\\O'Brien\\a.png")
  })
  it('wraps apostrophe paths with whitespace in double quotes', () => {
    expect(quoteDroppedPaths(["C:\\Users\\O'Brien\\my pics\\a.png"])).toBe(
      `"C:\\Users\\O'Brien\\my pics\\a.png"`
    )
  })
  it('leaves out a path with a line break or another control character in its name', () => {
    expect(quoteDroppedPaths(['/tmp/a\nrm -rf x', '/tmp/b.png', '/tmp/c\x1b[201~'])).toBe(
      '/tmp/b.png'
    )
  })
  it('returns empty string for no paths', () => {
    expect(quoteDroppedPaths([])).toBe('')
  })
})
