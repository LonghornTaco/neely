import { describe, expect, it } from 'vitest'
import type { Status } from '@shared/types'
import { hidesOnClose, quitWarning, trayTooltip } from './trayState'

const s = (status: Status, ended = false): { status: Status; ended: boolean } => ({ status, ended })

describe('hidesOnClose', () => {
  it('hides only when the setting is on and a session is still running', () => {
    expect(hidesOnClose(true, [s('idle')])).toBe(true)
    expect(hidesOnClose(true, [])).toBe(false)
    expect(hidesOnClose(true, [s('idle', true)])).toBe(false)
    expect(hidesOnClose(false, [s('working')])).toBe(false)
  })
})

describe('trayTooltip', () => {
  it('names the app, the open sessions and how many need input', () => {
    expect(trayTooltip('neely', [])).toBe('neely')
    expect(trayTooltip('neely', [s('working')])).toBe('neely - 1 session')
    expect(trayTooltip('neely', [s('working'), s('waiting'), s('idle', true)])).toBe(
      'neely - 2 sessions, 1 needs input'
    )
    expect(trayTooltip('neely', [s('waiting'), s('waiting'), s('finished')])).toBe(
      'neely - 3 sessions, 2 need input'
    )
  })
})

describe('quitWarning', () => {
  it('is null when no session is open: quitting ends nothing', () => {
    expect(quitWarning('neely', [])).toBeNull()
    expect(quitWarning('neely', [s('working', true)])).toBeNull()
  })
  it('says how many sessions quitting ends, and how many are busy', () => {
    expect(quitWarning('neely', [s('idle')])).toEqual({
      message: 'Quit neely?',
      detail: '1 session is open. Quitting ends it. The conversation can be resumed later.'
    })
    expect(quitWarning('neely', [s('working')])?.detail).toBe(
      '1 session is open and still busy. Quitting ends it. The conversation can be resumed later.'
    )
    expect(quitWarning('neely', [s('working'), s('waiting')])?.detail).toBe(
      '2 sessions are open, all still busy. Quitting ends them. The conversations can be resumed later.'
    )
    expect(
      quitWarning('neely', [s('working'), s('idle'), s('finished'), s('idle', true)])?.detail
    ).toBe(
      '3 sessions are open, 1 still busy. Quitting ends them. The conversations can be resumed later.'
    )
  })
})
