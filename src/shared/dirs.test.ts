import { describe, expect, it } from 'vitest'
import { addDir, defaultDirName, hasDirPath, removeDir, renameDir } from './dirs'

const a = { id: 'a', name: 'api', path: 'C:\\projects\\Api' }

describe('defaultDirName', () => {
  it('uses the last segment', () => {
    expect(defaultDirName('C:\\projects\\checkout-api')).toBe('checkout-api')
    expect(defaultDirName('/home/me/site')).toBe('site')
  })
  it('ignores trailing separators', () => {
    expect(defaultDirName('C:\\projects\\docs\\')).toBe('docs')
    expect(defaultDirName('C:\\projects\\docs//')).toBe('docs')
  })
  it('falls back to the path for a bare root', () => {
    expect(defaultDirName('\\')).toBe('\\')
    expect(defaultDirName('C:\\')).toBe('C:')
  })
})

describe('hasDirPath', () => {
  it('ignores case and trailing separators', () => {
    expect(hasDirPath([a], 'c:\\PROJECTS\\api')).toBe(true)
    expect(hasDirPath([a], 'C:\\projects\\Api\\')).toBe(true)
    expect(hasDirPath([a], 'C:/projects/Api/')).toBe(true)
  })
  it('does not match a different folder', () => {
    expect(hasDirPath([a], 'C:\\projects\\Api2')).toBe(false)
  })
})

describe('addDir', () => {
  it('appends with the folder name and the given id', () => {
    expect(addDir([a], 'D:\\work\\web', 'w')).toEqual([
      a,
      { id: 'w', name: 'web', path: 'D:\\work\\web' }
    ])
  })
  it('returns the same array for a duplicate', () => {
    const list = [a]
    expect(addDir(list, 'c:\\projects\\api\\', 'x')).toBe(list)
  })
})

describe('renameDir', () => {
  it('trims the name', () => {
    expect(renameDir([a], 'a', '  shop  ')[0].name).toBe('shop')
  })
  it('keeps the list when the name is blank, unchanged or the id unknown', () => {
    const list = [a]
    expect(renameDir(list, 'a', '   ')).toBe(list)
    expect(renameDir(list, 'a', 'api')).toBe(list)
    expect(renameDir(list, 'zzz', 'x')).toBe(list)
  })
})

describe('removeDir', () => {
  it('removes by id', () => {
    expect(removeDir([a], 'a')).toEqual([])
  })
  it('keeps the list for an unknown id', () => {
    const list = [a]
    expect(removeDir(list, 'q')).toBe(list)
  })
})
