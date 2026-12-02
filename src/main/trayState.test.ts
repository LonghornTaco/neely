import { describe, expect, it } from 'vitest'
import type { Status } from '@shared/types'
import { hidesOnClose, trayTooltip } from './trayState'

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
