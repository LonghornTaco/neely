/**
 * Saves values that are shown as soon as they are changed, when several changes can be on their
 * way at once. Every change is sent at once (none waits here, where closing the app would lose
 * it), and one report is made when all the answers are in, about the newest change: the answer to
 * an older one would put its values back over the newer ones. A failure goes back to the newest
 * values known to be stored, which a change that was shown but never saved is not.
 */
export function createSettingsSaver<T>(
  save: (value: T) => Promise<T>,
  /** What is shown before anything is known to be stored. */
  initial: T,
  on: {
    /** The newest change is stored, as `value`. */
    stored(value: T): void
    /** The newest change could not be saved: `confirmed` is what to show again. */
    failed(confirmed: T, error: unknown): void
  }
): {
  /** `value` is what is stored (as read at the start). */
  confirm(value: T): void
  save(value: T): void
} {
  let confirmed = initial
  /** Which save `confirmed` is the answer to (0: none, it is what was read or started from). */
  let confirmedBy = 0
  let saves = 0
  let unanswered = 0
  /** The answer to the newest save, until it is reported. */
  let newest: { stored: T } | { error: unknown } | null = null

  const answered = (): void => {
    unanswered--
    if (unanswered > 0 || !newest) return
    const answer = newest
    newest = null
    if ('stored' in answer) on.stored(answer.stored)
    else on.failed(confirmed, answer.error)
  }

  return {
    confirm(value) {
      confirmed = value
    },
    save(value) {
      const mine = ++saves
      unanswered++
      newest = null
      save(value).then(
        (stored) => {
          if (mine > confirmedBy) {
            confirmed = stored
            confirmedBy = mine
          }
          if (mine === saves) newest = { stored }
          answered()
        },
        (error: unknown) => {
          if (mine === saves) newest = { error }
          answered()
        }
      )
    }
  }
}
