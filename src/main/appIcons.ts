import { nativeImage, type NativeImage } from 'electron'
import { rasterizeIcon } from '@shared/appIcon'
import { STATUS_COLOR } from '@shared/statusColors'
import type { Status } from '@shared/types'
import { encodePng } from './png'

/** Pixel sizes drawn per icon, as multiples of its base size, for scaled displays. */
const SCALES = [1, 1.5, 2, 3]
const cache = new Map<string, NativeImage>()

/** The app icon in a status color, `base` pixels wide at 100% scaling (16 tray, 32 taskbar). */
export function statusIcon(status: Status, base: number): NativeImage {
  const key = `${status}:${base}`
  let image = cache.get(key)
  if (!image) {
    image = nativeImage.createEmpty()
    for (const scaleFactor of SCALES) {
      const size = Math.round(base * scaleFactor)
      const buffer = encodePng(rasterizeIcon(size, STATUS_COLOR[status]), size, size)
      image.addRepresentation({ scaleFactor, width: size, height: size, buffer })
    }
    cache.set(key, image)
  }
  return image
}
