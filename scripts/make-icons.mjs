// Writes the icon files (build/icon.png, build/icon.ico, build/icon.icns) from the icon
// described in src/shared/appIcon.ts. Run with `npm run icons` after changing the icon. Needs a
// Node that runs TypeScript files directly (22.18 or later).
import { writeFileSync } from 'node:fs'
import { ICON_NEUTRAL, rasterizeIcon } from '../src/shared/appIcon.ts'
import { encodePng } from '../src/main/png.ts'

const png = (size) => encodePng(rasterizeIcon(size, ICON_NEUTRAL), size, size)

// An .ico file is a directory of images; each may be a whole PNG file.
function ico(sizes) {
  const images = sizes.map(png)
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(1, 2) // type: icon
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach((image, i) => {
    const at = 6 + 16 * i
    head[at] = sizes[i] % 256 // 0 means 256
    head[at + 1] = sizes[i] % 256
    head.writeUInt16LE(1, at + 4) // color planes
    head.writeUInt16LE(32, at + 6) // bits per pixel
    head.writeUInt32LE(image.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += image.length
  })
  return Buffer.concat([head, ...images])
}

// An .icns file (macOS) is a list of images, each under a four-letter type that says which size
// it is; each may be a whole PNG file. The "@2x" types hold twice the pixels of their size.
const ICNS_TYPES = [
  ['icp4', 16],
  ['icp5', 32],
  ['ic11', 32], // 16@2x
  ['ic12', 64], // 32@2x
  ['ic07', 128],
  ['ic13', 256], // 128@2x
  ['ic08', 256],
  ['ic14', 512], // 256@2x
  ['ic09', 512],
  ['ic10', 1024] // 512@2x
]
function icns() {
  const entries = ICNS_TYPES.map(([type, size]) => {
    const image = png(size)
    const head = Buffer.alloc(8)
    head.write(type, 0, 'ascii')
    head.writeUInt32BE(8 + image.length, 4)
    return Buffer.concat([head, image])
  })
  const body = Buffer.concat(entries)
  const head = Buffer.alloc(8)
  head.write('icns', 0, 'ascii')
  head.writeUInt32BE(8 + body.length, 4)
  return Buffer.concat([head, body])
}

writeFileSync('build/icon.png', png(512))
writeFileSync('build/icon.ico', ico([16, 24, 32, 48, 64, 128, 256]))
writeFileSync('build/icon.icns', icns())
console.log('wrote build/icon.png, build/icon.ico and build/icon.icns')
