import { describe, expect, it } from 'vitest'
import type { UpdateView } from '@shared/types'
import { updateStatus } from './updateStatus'

const app = { name: 'neely', version: '1.3.0' }
const none = { open: 0, reopened: false }
const view = (v: Partial<UpdateView>): UpdateView => ({
  supported: true,
  state: { kind: 'idle' },
  result: null,
  ...v
})

describe('updateStatus', () => {
  it('says when this copy does not update itself, and offers nothing', () => {
    const s = updateStatus(view({ supported: false }), app, none)
    expect(s.title).toBe('Updates are not available')
    expect(s.action).toBeUndefined()
  })

  it('offers a check when nothing has happened yet', () => {
    const s = updateStatus(view({}), app, none)
    expect(s.title).toBe('neely 1.3.0 is installed')
    expect(s.action).toEqual({ kind: 'check', label: 'Check for Updates' })
  })

  it('shows the check and the download under way, with no button', () => {
    const checking = updateStatus(view({ state: { kind: 'checking' } }), app, none)
    expect(checking).toMatchObject({ title: 'Checking for updates...', busy: true })
    expect(checking.action).toBeUndefined()
    const s = updateStatus(
      view({ state: { kind: 'downloading', version: '1.4.0', percent: 37 } }),
      app,
      none
    )
    expect(s).toMatchObject({ title: 'Downloading neely 1.4.0', message: '37%', percent: 37 })
    expect(s.action).toBeUndefined()
  })

  it('offers the restart once a version is ready, saying what happens to open sessions', () => {
    const ready = view({ state: { kind: 'ready', version: '1.4.0' } })
    expect(updateStatus(ready, app, none)).toMatchObject({
      title: 'neely 1.4.0 is ready',
      action: { kind: 'restart', label: 'Restart to Update' }
    })
    expect(updateStatus(ready, app, none).message).not.toContain('sessions')
    expect(updateStatus(ready, app, { open: 2, reopened: true }).message).toContain(
      'reopened after the restart'
    )
    expect(updateStatus(ready, app, { open: 2, reopened: false }).message).toContain(
      'can be resumed later'
    )
  })

  it('reports the outcome of a check that was asked for', () => {
    expect(updateStatus(view({ result: { kind: 'up-to-date' } }), app, none)).toMatchObject({
      title: 'neely is up to date',
      message: 'Version 1.3.0 is the latest.',
      action: { kind: 'check', label: 'Check Again' }
    })
    expect(
      updateStatus(view({ result: { kind: 'failed', message: 'offline' } }), app, none)
    ).toMatchObject({
      title: 'Could not check for updates',
      message: 'offline',
      error: true,
      action: { kind: 'check', label: 'Try Again' }
    })
  })
})
