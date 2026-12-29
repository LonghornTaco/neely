import { describe, expect, it } from 'vitest'
import { createSettingsSaver } from './settingsSaver'

/** A saver that starts from 13 and whose saves are answered by hand, and what it reported. */
function setup(): {
  saver: ReturnType<typeof createSettingsSaver<number>>
  sent: number[]
  /** Answers the nth save made, and lets the saver act on the answer. */
  answer: (nth: number, ok: boolean) => Promise<void>
  stored: number[]
  failed: number[]
} {
  const sent: number[] = []
  const answers: ((ok: boolean) => void)[] = []
  const stored: number[] = []
  const failed: number[] = []
  const saver = createSettingsSaver<number>(
    (value) =>
      new Promise<number>((resolve, reject) => {
        sent.push(value)
        answers.push((ok) => (ok ? resolve(value) : reject(new Error('disk full'))))
      }),
    13,
    { stored: (v) => stored.push(v), failed: (confirmed) => failed.push(confirmed) }
  )
  const answer = async (nth: number, ok: boolean): Promise<void> => {
    answers[nth](ok)
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }
  return { saver, sent, answer, stored, failed }
}

describe('createSettingsSaver', () => {
  it('reports what was stored', async () => {
    const { saver, answer, stored } = setup()
    saver.save(14)
    await answer(0, true)
    expect(stored).toEqual([14])
  })

  it('sends every change at once, so none is lost when the app closes before an answer', () => {
    const { saver, sent } = setup()
    saver.save(14)
    saver.save(15)
    expect(sent).toEqual([14, 15])
  })

  it('does not report a save that a newer change has overtaken', async () => {
    const { saver, answer, stored } = setup()
    saver.save(14)
    saver.save(15)
    await answer(0, true)
    expect(stored).toEqual([])
    await answer(1, true)
    expect(stored).toEqual([15])
  })

  it('does not report the failure of a save that a newer change has overtaken', async () => {
    const { saver, answer, stored, failed } = setup()
    saver.save(14)
    saver.save(15)
    await answer(0, false)
    await answer(1, true)
    expect(failed).toEqual([])
    expect(stored).toEqual([15])
  })

  it('goes back to the values it started from when nothing has been stored', async () => {
    const { saver, answer, failed } = setup()
    saver.save(14)
    saver.save(15)
    await answer(0, false)
    await answer(1, false)
    expect(failed).toEqual([13])
  })

  it('goes back to the values read at the start, once they are known', async () => {
    const { saver, answer, failed } = setup()
    saver.confirm(12)
    saver.save(14)
    await answer(0, false)
    expect(failed).toEqual([12])
  })

  it('goes back to an overtaken save that did reach the disk', async () => {
    const { saver, answer, failed } = setup()
    saver.save(14)
    saver.save(15)
    await answer(0, true)
    await answer(1, false)
    expect(failed).toEqual([14])
  })

  it('waits for an older save still on its way before going back', async () => {
    const { saver, answer, failed } = setup()
    saver.save(14)
    saver.save(15)
    await answer(1, false)
    expect(failed).toEqual([])
    await answer(0, true)
    expect(failed).toEqual([14])
  })

  it('keeps the newest stored values when the answers come in the wrong order', async () => {
    const { saver, answer, stored, failed } = setup()
    saver.save(14)
    saver.save(15)
    await answer(1, true)
    await answer(0, true)
    expect(stored).toEqual([15])
    saver.save(16)
    await answer(2, false)
    expect(failed).toEqual([15])
  })
})
