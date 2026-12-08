import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  existsOnPath,
  isAllowedExternalUrl,
  isDirEntryList,
  isFromWindow,
  isLaunchMode,
  isPositiveInt,
  isTerminalDim
} from './ipcValidation'

describe('isFromWindow', () => {
  const frame = {}
  const win = { isDestroyed: () => false, webContents: { mainFrame: frame } }
  it('takes messages from the top frame of the window only', () => {
    expect(isFromWindow({ senderFrame: frame }, win)).toBe(true)
    expect(isFromWindow({ senderFrame: {} }, win)).toBe(false)
    expect(isFromWindow({ senderFrame: null }, win)).toBe(false)
    expect(isFromWindow({ senderFrame: frame }, null)).toBe(false)
    expect(isFromWindow({ senderFrame: frame }, { ...win, isDestroyed: () => true })).toBe(false)
  })
})

describe('isPositiveInt', () => {
  it('accepts positive integers only', () => {
    expect(isPositiveInt(80)).toBe(true)
    for (const v of [0, -1, 1.5, NaN, Infinity, '80', null, undefined])
      expect(isPositiveInt(v)).toBe(false)
  })
})

describe('isTerminalDim', () => {
  it('accepts integers from 1 to 1000', () => {
    for (const v of [1, 80, 1000]) expect(isTerminalDim(v)).toBe(true)
    for (const v of [0, -1, 1001, 100000, 1.5, NaN, '80', null])
      expect(isTerminalDim(v)).toBe(false)
  })
})

describe('isLaunchMode', () => {
  it('accepts the three modes', () => {
    for (const m of ['new', 'continue', 'resume']) expect(isLaunchMode(m)).toBe(true)
    expect(isLaunchMode('other')).toBe(false)
    expect(isLaunchMode(1)).toBe(false)
  })
})

describe('isDirEntryList', () => {
  it('validates shape', () => {
    expect(isDirEntryList([{ id: 'a', name: 'n', path: 'C:\\x' }])).toBe(true)
    expect(isDirEntryList([])).toBe(true)
    expect(isDirEntryList([{ id: 'a', name: 'n' }])).toBe(false)
    expect(isDirEntryList([{ id: '', name: 'n', path: 'p' }])).toBe(false)
    expect(isDirEntryList([null])).toBe(false)
    expect(isDirEntryList('x')).toBe(false)
  })
})

describe('isAllowedExternalUrl', () => {
  it('allows http and https', () => {
    expect(isAllowedExternalUrl('https://example.com/a?b=1')).toBe(true)
    expect(isAllowedExternalUrl('http://localhost:3000')).toBe(true)
  })
  it('rejects everything else', () => {
    for (const v of [
      'file:///C:/Windows/System32/cmd.exe',
      'javascript:alert(1)',
      'ms-msdt:/id',
      'C:\\Windows\\notepad.exe',
      'not a url',
      '',
      42,
      null
    ])
      expect(isAllowedExternalUrl(v)).toBe(false)
  })
})

describe('existsOnPath', () => {
  // no drive letter: its colon is what separates PATH entries outside Windows
  const a = path.join(path.sep, 'tools', 'a')
  const b = path.join(path.sep, 'tools', 'b')
  const pathVar = [a, `"${b}"`, ''].join(path.delimiter)
  it('finds an exe in a PATH directory', () => {
    expect(existsOnPath('pwsh.exe', pathVar, (p) => p === path.join(b, 'pwsh.exe'))).toBe(true)
  })
  it('returns false when absent or PATH is unset', () => {
    expect(existsOnPath('pwsh.exe', pathVar, () => false)).toBe(false)
    expect(existsOnPath('pwsh.exe', undefined, () => true)).toBe(false)
    expect(existsOnPath('pwsh.exe', '', () => true)).toBe(false)
  })
  it('default file check does not throw on missing dirs', () => {
    expect(existsOnPath('definitely-not-here.exe', 'C:\\nope-dir')).toBe(false)
  })
})
