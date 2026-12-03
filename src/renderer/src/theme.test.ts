import { describe, it, expect } from 'vitest'
import { displayStatus, ringFor, statusLook } from './theme'

describe('displayStatus', () => {
  it('an ended session counts as idle', () => {
    expect(displayStatus({ status: 'working', ended: true })).toBe('idle')
    expect(displayStatus({ status: 'waiting', ended: true })).toBe('idle')
  })
  it('a live session keeps its status', () => {
    for (const st of ['idle', 'working', 'waiting', 'finished'] as const)
      expect(displayStatus({ status: st, ended: false })).toBe(st)
  })
  it('a running subagent or shell makes it working, unless it needs input or has ended', () => {
    const kid = (status: 'working' | 'finished') => ({
      id: 'k',
      type: 'shell',
      description: '',
      status,
      startedAt: 0
    })
    const running = [kid('finished'), kid('working')]
    expect(displayStatus({ status: 'idle', ended: false, subagents: running })).toBe('working')
    expect(displayStatus({ status: 'finished', ended: false, subagents: running })).toBe('working')
    expect(displayStatus({ status: 'waiting', ended: false, subagents: running })).toBe('waiting')
    expect(displayStatus({ status: 'idle', ended: true, subagents: running })).toBe('idle')
    expect(displayStatus({ status: 'idle', ended: false, subagents: [kid('finished')] })).toBe(
      'idle'
    )
  })
})

describe('statusLook', () => {
  it('ended reads Ended and looks idle', () => {
    expect(statusLook({ status: 'working', ended: true })).toEqual({
      label: 'Ended',
      color: '#8A93A3',
      glow: false,
      pulse: false
    })
  })
  it('working pulses and glows', () => {
    expect(statusLook({ status: 'working', ended: false })).toMatchObject({
      glow: true,
      pulse: true
    })
  })
  it('idle has no glow', () => {
    expect(statusLook({ status: 'idle', ended: false }).glow).toBe(false)
  })
})

describe('ringFor', () => {
  const waiting = statusLook({ status: 'waiting', ended: false })
  const idle = statusLook({ status: 'idle', ended: false })
  it('idle is a 1px ring', () => expect(ringFor(idle, 'tile', false)).toBe('0 0 0 1px #2E3440'))
  it('grid tile glow', () =>
    expect(ringFor(waiting, 'tile', false)).toBe('0 0 0 2px #F5A524, 0 16px 44px -4px #F5A52488'))
  it('strip glow', () =>
    expect(ringFor(waiting, 'strip', false)).toBe('0 0 0 2px #F5A524, 0 12px 22px -8px #F5A524'))
  it('pane glow', () =>
    expect(ringFor(waiting, 'pane', false)).toBe('0 0 0 2px #F5A524, 0 0 56px -6px #F5A524AA'))
  it('active pane adds the white outer outline', () =>
    expect(ringFor(waiting, 'pane', true)).toBe(
      '0 0 0 2px #F5A524, 0 0 0 5px #0D0F13, 0 0 0 6px #E8EBF0, 0 0 0 2px #F5A524, 0 0 56px -6px #F5A524AA'
    ))
})
