import { describe, expect, it } from 'vitest'
import { handleTermData, handleTermKey, type InputDeps } from './input'

function setup(interactive: boolean, selection = false) {
  const log: string[] = []
  const deps: InputDeps = {
    isInteractive: () => interactive,
    hasSelection: () => selection,
    write: (d) => log.push(`write:${d}`),
    paste: () => log.push('paste'),
    copy: () => log.push('copy')
  }
  const ev = (type: string, key: string, m: object = {}) => ({
    type,
    key,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    preventDefault: () => log.push('prevent'),
    ...m
  })
  return { log, deps, ev }
}

describe('handleTermData', () => {
  it('forwards input only when interactive', () => {
    const on = setup(true)
    handleTermData(on.deps, 'a')
    expect(on.log).toEqual(['write:a'])
    const off = setup(false)
    handleTermData(off.deps, 'a')
    expect(off.log).toEqual([])
  })

  it("forwards the terminal's own answers from a pane that is not interactive", () => {
    const off = setup(false)
    handleTermData(off.deps, '\x1b[12;40R')
    handleTermData(off.deps, '\x1b[<0;10;5M') // a click on the tile is not an answer
    expect(off.log).toEqual(['write:\x1b[12;40R'])
  })
})

describe('handleTermKey', () => {
  it('does nothing and blocks xterm when not interactive', () => {
    const { log, deps, ev } = setup(false, true)
    expect(handleTermKey(deps, ev('keydown', 'Enter', { shiftKey: true }))).toBe(false)
    expect(handleTermKey(deps, ev('keydown', 'v', { ctrlKey: true }))).toBe(false)
    expect(handleTermKey(deps, ev('keydown', 'a'))).toBe(false)
    expect(log).toEqual([])
  })
  it('maps actions when interactive', () => {
    const { log, deps, ev } = setup(true, true)
    expect(handleTermKey(deps, ev('keydown', 'a'))).toBe(true)
    expect(handleTermKey(deps, ev('keydown', 'Enter', { shiftKey: true }))).toBe(false)
    expect(handleTermKey(deps, ev('keydown', 'v', { ctrlKey: true }))).toBe(false)
    expect(handleTermKey(deps, ev('keydown', 'c', { ctrlKey: true }))).toBe(false)
    expect(log).toEqual(['prevent', 'write:\n', 'prevent', 'paste', 'prevent', 'copy'])
  })
})
