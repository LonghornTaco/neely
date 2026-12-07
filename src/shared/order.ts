/** `item` moved to the place `over` has; the items in between shift by one. */
export function moveTo<T>(order: T[], item: T, over: T): T[] {
  const from = order.indexOf(item)
  const to = order.indexOf(over)
  if (from < 0 || to < 0 || from === to) return order
  const next = order.filter((x) => x !== item)
  next.splice(to, 0, item)
  return next
}

/** `item` at place `index` (kept within the list), wherever it was before. */
export function placeAt<T>(order: T[], item: T, index: number): T[] {
  const next = order.filter((x) => x !== item)
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item)
  return next
}

/**
 * `items` in the order `wanted` names them. Names that are not items are ignored; items that
 * are not named keep their order and come last.
 */
export function arrange<T>(items: T[], wanted: T[]): T[] {
  const known = new Set(items)
  const first = [...new Set(wanted)].filter((x) => known.has(x))
  const placed = new Set(first)
  return [...first, ...items.filter((x) => !placed.has(x))]
}
