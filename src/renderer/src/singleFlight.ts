/**
 * Wraps an async function so that calls made while a previous call is still pending are ignored
 * (they resolve at once and do nothing). Used to drop repeated launch clicks.
 */
export function singleFlight<A extends unknown[]>(
  fn: (...args: A) => Promise<void>
): (...args: A) => Promise<void> {
  let pending = false
  return async (...args) => {
    if (pending) return
    pending = true
    try {
      await fn(...args)
    } finally {
      pending = false
    }
  }
}
