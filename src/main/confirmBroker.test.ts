import { describe, expect, it } from 'vitest'
import type { ConfirmRequest } from '@shared/types'
import { ConfirmBroker } from './confirmBroker'

const prompt = { title: 'Close session?', message: 'Still busy.', confirmLabel: 'Close' }

function setup(): { broker: ConfirmBroker; sent: ConfirmRequest[] } {
  let n = 0
  const broker = new ConfirmBroker(() => `c${++n}`)
  return { broker, sent: [] }
}

describe('ConfirmBroker', () => {
  it('sends the request with an id and resolves true when confirmed', async () => {
    const { broker, sent } = setup()
    const answer = broker.ask(prompt, (r) => sent.push(r))
    expect(sent).toEqual([{ id: 'c1', ...prompt }])
    broker.reply('c1', true)
    await expect(answer).resolves.toBe(true)
    expect(broker.size).toBe(0)
  })

  it('resolves false when declined', async () => {
    const { broker, sent } = setup()
    const answer = broker.ask(prompt, (r) => sent.push(r))
    broker.reply('c1', false)
    await expect(answer).resolves.toBe(false)
  })

  it('ignores unknown ids, repeated replies and non-boolean answers', async () => {
    const { broker, sent } = setup()
    const answer = broker.ask(prompt, (r) => sent.push(r))
    broker.reply('nope', true)
    broker.reply('c1', 'yes')
    broker.reply(42, true)
    expect(broker.size).toBe(1)
    broker.reply('c1', false)
    broker.reply('c1', true)
    await expect(answer).resolves.toBe(false)
  })

  it('keeps separate requests apart', async () => {
    const { broker, sent } = setup()
    const a = broker.ask(prompt, (r) => sent.push(r))
    const b = broker.ask(prompt, (r) => sent.push(r))
    broker.reply('c2', true)
    broker.reply('c1', false)
    await expect(a).resolves.toBe(false)
    await expect(b).resolves.toBe(true)
  })

  it('cancelAll resolves every open request as false', async () => {
    const { broker, sent } = setup()
    const a = broker.ask(prompt, (r) => sent.push(r))
    const b = broker.ask(prompt, (r) => sent.push(r))
    broker.cancelAll()
    await expect(a).resolves.toBe(false)
    await expect(b).resolves.toBe(false)
    expect(broker.size).toBe(0)
  })
})
