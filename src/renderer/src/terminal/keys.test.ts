import { describe, expect, it } from 'vitest'
import { decideKey } from './keys'

type Mods = Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>>
const ev = (type: string, key: string, m: Mods = {}) => ({
  type,
  key,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...m
})

describe('decideKey', () => {
  it('Shift+Enter sends a newline on keydown and is swallowed otherwise', () => {
    expect(decideKey(ev('keydown', 'Enter', { shiftKey: true }), false)).toEqual({
      kind: 'send',
      data: '\n'
    })
    expect(decideKey(ev('keypress', 'Enter', { shiftKey: true }), false)).toEqual({ kind: 'swallow' })
    expect(decideKey(ev('keyup', 'Enter', { shiftKey: true }), false)).toEqual({ kind: 'swallow' })
  })
  it('plain Enter is default', () => {
    expect(decideKey(ev('keydown', 'Enter'), false)).toEqual({ kind: 'default' })
  })
  it('Ctrl+V and Ctrl+Shift+V paste; keyup is swallowed', () => {
    expect(decideKey(ev('keydown', 'v', { ctrlKey: true }), false)).toEqual({ kind: 'paste' })
    expect(decideKey(ev('keydown', 'V', { ctrlKey: true, shiftKey: true }), false)).toEqual({
      kind: 'paste'
    })
    expect(decideKey(ev('keyup', 'v', { ctrlKey: true }), false)).toEqual({ kind: 'swallow' })
  })
  it('Alt+V and Ctrl+Alt+V are default', () => {
    expect(decideKey(ev('keydown', 'v', { altKey: true }), false)).toEqual({ kind: 'default' })
    expect(decideKey(ev('keydown', 'v', { ctrlKey: true, altKey: true }), false)).toEqual({
      kind: 'default'
    })
  })
  it('Ctrl+C copies only with a selection', () => {
    expect(decideKey(ev('keydown', 'c', { ctrlKey: true }), true)).toEqual({ kind: 'copy' })
    expect(decideKey(ev('keydown', 'c', { ctrlKey: true }), false)).toEqual({ kind: 'default' })
  })
  it('Ctrl+Shift+C copies with a selection', () => {
    expect(decideKey(ev('keydown', 'C', { ctrlKey: true, shiftKey: true }), true)).toEqual({
      kind: 'copy'
    })
    expect(decideKey(ev('keydown', 'C', { ctrlKey: true, shiftKey: true }), false)).toEqual({
      kind: 'default'
    })
  })
  it('unmodified v is default', () => {
    expect(decideKey(ev('keydown', 'v'), false)).toEqual({ kind: 'default' })
  })
})
