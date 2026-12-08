import { describe, expect, it } from 'vitest'
import { isTerminalReply } from './replies'

describe('isTerminalReply', () => {
  it('knows the answers a terminal gives by itself', () => {
    for (const reply of [
      '\x1b[12;40R', // cursor position
      '\x1b[?1;2c', // device attributes
      '\x1b[>0;276;0c',
      '\x1b[0n', // device status
      '\x1b[?2026;2$y', // mode report
      '\x1b[?0u', // keyboard protocol flags
      '\x1b[8;30;100t', // window size
      '\x1b]11;rgb:0d0d/0f0f/1313\x1b\\', // background color
      '\x1b]10;rgb:ffff/ffff/ffff\x07',
      '\x1bP1$r0m\x1b\\', // a setting
      '\x1b[12;40R\x1b[?1;2c' // two at once
    ])
      expect(isTerminalReply(reply), JSON.stringify(reply)).toBe(true)
  })

  it('does not take typing, pasting, mouse or focus reports for one', () => {
    for (const input of [
      'a',
      'rm -rf x\r',
      '\r',
      '\x03',
      '\x1b',
      '\x1b[A', // arrow key
      '\x1bOR', // F3
      '\x1b[<0;10;5M', // mouse press
      '\x1b[<0;10;5m', // mouse release
      '\x1b[M !!', // mouse press, old form
      '\x1b[I', // focus in
      '\x1b[O', // focus out
      '\x1b[200~text\x1b[201~', // bracketed paste
      '\x1b[12;40Rls\r', // an answer with typing after it
      ''
    ])
      expect(isTerminalReply(input), JSON.stringify(input)).toBe(false)
  })
})
