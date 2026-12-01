import { describe, expect, it } from 'vitest'
import { isDevToolsToggle, type KeyInput } from './shortcuts'

const key = (
  k: string,
  mods: Partial<Record<'control' | 'shift' | 'alt' | 'meta', boolean>> = {}
): KeyInput => ({
  type: 'keyDown',
  key: k,
  control: false,
  shift: false,
  alt: false,
  meta: false,
  ...mods
})

describe('isDevToolsToggle', () => {
  it('is a plain F12 key down', () => {
    expect(isDevToolsToggle(key('F12'))).toBe(true)
  })
  it('ignores key up and F12 with a modifier', () => {
    expect(isDevToolsToggle({ ...key('F12'), type: 'keyUp' })).toBe(false)
    expect(isDevToolsToggle(key('F12', { control: true }))).toBe(false)
    expect(isDevToolsToggle(key('F12', { shift: true }))).toBe(false)
    expect(isDevToolsToggle(key('F12', { alt: true }))).toBe(false)
  })
  it('leaves the keys a terminal needs alone', () => {
    for (const k of [
      key('r', { control: true }),
      key('w', { control: true }),
      key('-', { control: true }),
      key('=', { control: true, shift: true }),
      key('I', { control: true, shift: true })
    ])
      expect(isDevToolsToggle(k)).toBe(false)
  })
})
