import { describe, expect, it } from 'vitest'
import { isDirEntry, isNonEmptyString } from './validate'

describe('isNonEmptyString', () => {
  it('accepts non-empty strings only', () => {
    expect(isNonEmptyString('a')).toBe(true)
    for (const v of ['', 1, null, undefined, {}]) expect(isNonEmptyString(v)).toBe(false)
  })
})

describe('isDirEntry', () => {
  it('needs a non-empty id, name and path', () => {
    expect(isDirEntry({ id: 'a', name: 'n', path: 'C:\\x' })).toBe(true)
    expect(isDirEntry({ id: 'a', name: 'n', path: 'p', extra: 1 })).toBe(true)
    for (const v of [
      { id: 'a', name: 'n' },
      { id: '', name: 'n', path: 'p' },
      { id: 'a', name: 5, path: 'p' },
      null,
      'x',
      3
    ])
      expect(isDirEntry(v)).toBe(false)
  })
})
