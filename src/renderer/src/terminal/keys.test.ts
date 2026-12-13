import { describe, expect, it } from 'vitest'
import { decideKey, sessionCycleStep } from './keys'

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

describe('sessionCycleStep', () => {
  it('is forward for Ctrl+Tab and back for Ctrl+Shift+Tab', () => {
    expect(sessionCycleStep(ev('keydown', 'Tab', { ctrlKey: true }))).toBe(1)
    expect(sessionCycleStep(ev('keydown', 'Tab', { ctrlKey: true, shiftKey: true }))).toBe(-1)
  })
  it('leaves every other key alone, Shift+Tab included: that one is the agent\'s', () => {
    expect(sessionCycleStep(ev('keydown', 'Tab'))).toBeNull()
    expect(sessionCycleStep(ev('keydown', 'Tab', { shiftKey: true }))).toBeNull()
    expect(sessionCycleStep(ev('keyup', 'Tab', { ctrlKey: true }))).toBeNull()
    expect(sessionCycleStep(ev('keydown', 'Tab', { ctrlKey: true, altKey: true }))).toBeNull()
    expect(sessionCycleStep(ev('keydown', 'Tab', { ctrlKey: true, metaKey: true }))).toBeNull()
    expect(sessionCycleStep(ev('keydown', 'a', { ctrlKey: true }))).toBeNull()
  })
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
  // keyup is default (not swallow): xterm sends nothing on keyup, and the copy already
  // happened on keydown, so there is nothing to suppress.
  it('keyup Ctrl+C with a selection is default', () => {
    expect(decideKey(ev('keyup', 'c', { ctrlKey: true }), true)).toEqual({ kind: 'default' })
  })
  it('Meta+V and Ctrl+Enter are default', () => {
    expect(decideKey(ev('keydown', 'v', { metaKey: true }), false)).toEqual({ kind: 'default' })
    expect(decideKey(ev('keydown', 'Enter', { ctrlKey: true }), false)).toEqual({ kind: 'default' })
  })
  it('unmodified v is default', () => {
    expect(decideKey(ev('keydown', 'v'), false)).toEqual({ kind: 'default' })
  })
})
