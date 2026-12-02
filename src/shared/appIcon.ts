/**
 * The app icon: a rounded tile carrying an "N" and a prompt mark. One description, drawn as SVG
 * in the title bar and rasterized to pixels for the tray, the taskbar and the icon files, so the
 * three cannot drift apart. The tile takes the color of the sessions' overall status.
 *
 * No value imports here: scripts/make-icons.mjs loads this file directly with Node.
 */

/** Side of the square the icon is described in. */
export const ICON_VIEW = 120
export const ICON_TILE = { x: 7, y: 7, size: 106, radius: 23 }
/** Color of the mark on the tile. */
export const ICON_INK = '#111318'
/** Tile color of the icon files, which belong to no status. */
export const ICON_NEUTRAL = '#FFFFFF'

export interface IconStroke {
  width: number
  /** Polylines, drawn with round caps and joins. */
  lines: [number, number][][]
}

/** The mark is described in its own space and placed on the tile with this offset and scale. */
export const ICON_MARK = { offset: 16, scale: 0.73 }
export const ICON_STROKES: IconStroke[] = [
  {
    width: 18,
    lines: [
      [
        [20, 99],
        [20, 22],
        [39, 22],
        [100, 70],
        [100, 20]
      ],
      [
        [100, 70],
        [100, 99]
      ]
    ]
  },
  {
    width: 9,
    lines: [
      [
        [43, 57],
        [57, 69],
        [43, 81]
      ],
      [
        [65, 86],
        [82, 86]
      ]
    ]
  }
]

/** SVG path data of one stroke's polylines. */
export function strokePath(stroke: IconStroke): string {
  return stroke.lines
    .map((line) => line.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' '))
    .join(' ')
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function inTile(x: number, y: number): boolean {
  const half = ICON_TILE.size / 2
  const dx = Math.max(Math.abs(x - (ICON_TILE.x + half)) - (half - ICON_TILE.radius), 0)
  const dy = Math.max(Math.abs(y - (ICON_TILE.y + half)) - (half - ICON_TILE.radius), 0)
  return dx * dx + dy * dy <= ICON_TILE.radius * ICON_TILE.radius
}

/** Squared distance from a point to a line segment. */
function distSq(px: number, py: number, a: [number, number], b: [number, number]): number {
  const vx = b[0] - a[0]
  const vy = b[1] - a[1]
  const len = vx * vx + vy * vy
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / len))
  const dx = px - (a[0] + t * vx)
  const dy = py - (a[1] + t * vy)
  return dx * dx + dy * dy
}

/** Round caps and joins make a stroke exactly the points within half its width of a segment. */
function inMark(x: number, y: number): boolean {
  const mx = (x - ICON_MARK.offset) / ICON_MARK.scale
  const my = (y - ICON_MARK.offset) / ICON_MARK.scale
  for (const stroke of ICON_STROKES) {
    const reach = (stroke.width / 2) ** 2
    for (const line of stroke.lines)
      for (let i = 1; i < line.length; i++)
        if (distSq(mx, my, line[i - 1], line[i]) <= reach) return true
  }
  return false
}

/**
 * The icon as `size` x `size` RGBA pixels (straight alpha, rows top to bottom), with the tile in
 * `fill`. Each pixel averages `samples` x `samples` points, which smooths the edges.
 */
export function rasterizeIcon(size: number, fill: string, samples = 4): Uint8Array {
  const out = new Uint8Array(size * size * 4)
  const tile = rgb(fill)
  const ink = rgb(ICON_INK)
  const step = ICON_VIEW / size / samples
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let covered = 0
      let inked = 0
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px * samples + sx + 0.5) * step
          const y = (py * samples + sy + 0.5) * step
          if (!inTile(x, y)) continue
          covered++
          if (inMark(x, y)) inked++
        }
      }
      if (covered === 0) continue
      const mix = inked / covered
      const o = (py * size + px) * 4
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(tile[c] + (ink[c] - tile[c]) * mix)
      out[o + 3] = Math.round((covered / (samples * samples)) * 255)
    }
  }
  return out
}
