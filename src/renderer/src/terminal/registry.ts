import { Terminal, type IDisposable } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import type { SessionId } from '@shared/types'
import { quoteDroppedPaths } from '@shared/quoting'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { TERMINAL_FONT, TERMINAL_THEME } from '../theme'
import { handleTermData, handleTermKey, type InputDeps } from './input'
import { DataRouter } from './dataRouter'
import { createLinkHandler } from './links'
import { clampGrid, gridFor } from './grid'

type Size = { width: number; height: number }
const DEFAULT_SIZE: Size = { width: 640, height: 400 }
const FALLBACK_CELL: Size = { width: 8, height: 17 }
const SCROLLBAR_PX = 14

/** Columns and rows for a pane of `size` px, from the measured cell size (no terminal needed). */
export function colsRowsFor(size: Size): { cols: number; rows: number } {
  return gridFor(size.width, size.height, measureCell(), SCROLLBAR_PX)
}

/** The terminals' font size in px: the setting, once it is known (see terminals.setFontSize). */
let fontSize = DEFAULT_SETTINGS.terminalFontSize
let cellCache: Size | null = null
/** Cell size in px for the terminal font at its current size (measured with a hidden DOM probe). */
export function measureCell(): Size {
  if (cellCache) return cellCache
  const probe = document.createElement('span')
  probe.style.cssText =
    'position:absolute;visibility:hidden;white-space:pre;line-height:normal;' +
    `font-family:${TERMINAL_FONT};font-size:${fontSize}px`
  probe.textContent = 'W'.repeat(50)
  document.body.appendChild(probe)
  const rect = probe.getBoundingClientRect()
  probe.remove()
  const size = { width: rect.width / 50, height: Math.ceil(rect.height) }
  if (size.width > 0 && size.height > 0) {
    cellCache = size
    return size
  }
  return FALLBACK_CELL
}

interface Entry {
  id: SessionId
  term: Terminal
  fit: FitAddon
  wrapper: HTMLElement
  opened: boolean
  interactive: boolean
  webgl: WebglAddon | null
  natural: Size
  /** Pending one-shot refit after the next render (see loadWebgl). */
  refitOnRender: IDisposable | null
}

const entries = new Map<SessionId, Entry>()
const router = new DataRouter()
let subscribed = false

function ensureSubscribed(): void {
  if (subscribed) return
  subscribed = true
  window.am.onData((id, data) => router.push(id, data))
  window.am.onRemoved((id) => {
    // Drop buffered data for ids that never got a terminal.
    if (!entries.has(id)) router.drop(id)
  })
}

function pasteFromClipboard(term: Terminal): void {
  void window.am.readClipboardText().then((text) => {
    if (text) term.paste(text)
  })
}

function copySelection(term: Terminal): void {
  const text = term.getSelection()
  if (!text) return
  void navigator.clipboard
    .writeText(text)
    .then(() => term.clearSelection())
    .catch(() => {})
}

function disposeWebgl(e: Entry): void {
  if (!e.webgl) return
  try {
    e.webgl.dispose()
  } catch {
    // already disposed
  }
  e.webgl = null
}

function loadWebgl(e: Entry): void {
  if (e.webgl || !e.opened) return
  try {
    const gl = new WebglAddon()
    gl.onContextLoss(() => {
      if (e.webgl !== gl) return
      disposeWebgl(e)
      // Back on the DOM renderer, whose cell is wider: fit again or the last columns are cut off.
      refitAfterRender(e)
    })
    e.term.loadAddon(gl)
    e.webgl = gl
  } catch {
    e.webgl = null // silently fall back to the DOM renderer
    return
  }
  // The WebGL renderer rounds the cell to whole device pixels (7 px where the DOM renderer
  // uses 7.6), and its size is known only once it has rendered. A pane fitted with the DOM
  // cell would leave a band of unused columns, so fit again after the next render.
  refitAfterRender(e)
}

function refitAfterRender(e: Entry): void {
  e.refitOnRender?.dispose()
  const once = e.term.onRender(() => {
    once.dispose()
    if (e.refitOnRender !== once) return
    e.refitOnRender = null
    fitEntry(e, e.natural.width, e.natural.height)
  })
  e.refitOnRender = once
}

/**
 * Size the terminal (and its pty) for a host of widthPx x heightPx. FitAddon.proposeDimensions is
 * deliberately the primary path (it reads the real renderer metrics). measureCell/gridFor is only
 * the pre-open fallback; measureCell is also the launch-size helper for callers with no terminal.
 */
function fitEntry(e: Entry, widthPx: number, heightPx: number): void {
  e.natural = { width: widthPx, height: heightPx }
  let dims: { cols: number; rows: number } | undefined
  if (e.opened && e.wrapper.isConnected) {
    e.wrapper.style.width = `${widthPx}px`
    e.wrapper.style.height = `${heightPx}px`
    try {
      dims = e.fit.proposeDimensions()
    } catch {
      dims = undefined
    }
  }
  if (!dims || !Number.isFinite(dims.cols) || !Number.isFinite(dims.rows)) {
    dims = colsRowsFor({ width: widthPx, height: heightPx })
  }
  dims = clampGrid(dims)
  if (dims.cols !== e.term.cols || dims.rows !== e.term.rows) e.term.resize(dims.cols, dims.rows)
  window.am.resize(e.id, dims.cols, dims.rows)
}

export const terminals = {
  create(id: SessionId, size?: Size): void {
    if (entries.has(id)) return
    ensureSubscribed()
    const openLink = (url: string): void => window.am.openExternal(url)
    const term = new Terminal({
      linkHandler: createLinkHandler(openLink),
      fontFamily: TERMINAL_FONT,
      fontSize,
      scrollback: 5000,
      cursorBlink: true,
      theme: { ...TERMINAL_THEME }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((_e, url) => openLink(url)))

    const wrapper = document.createElement('div')
    wrapper.style.cssText = 'width:100%;height:100%;overflow:hidden'
    const entry: Entry = {
      id,
      term,
      fit,
      wrapper,
      opened: false,
      interactive: false,
      webgl: null,
      natural: size ? { ...size } : { ...DEFAULT_SIZE },
      refitOnRender: null
    }
    entries.set(id, entry)

    const inputDeps: InputDeps = {
      isInteractive: () => entry.interactive,
      hasSelection: () => term.hasSelection(),
      write: (d) => window.am.write(id, d),
      paste: () => pasteFromClipboard(term),
      copy: () => copySelection(term)
    }
    term.onData((d) => handleTermData(inputDeps, d))
    term.attachCustomKeyEventHandler((e) => handleTermKey(inputDeps, e))
    wrapper.addEventListener('contextmenu', (e) => {
      if (!entry.interactive) return
      e.preventDefault()
      pasteFromClipboard(term)
    })

    router.register(id, (d) => term.write(d))
  },

  attach(id: SessionId, host: HTMLElement): void {
    const e = entries.get(id)
    if (!e) return
    host.appendChild(e.wrapper) // moves the same element when already attached elsewhere
    if (!e.opened) {
      e.term.open(e.wrapper)
      e.opened = true
      if (e.interactive) {
        loadWebgl(e)
        e.term.focus() // setInteractive(true) ran before the first open
      }
    }
  },

  setInteractive(id: SessionId, on: boolean): void {
    const e = entries.get(id)
    if (!e) return
    e.interactive = on
    if (on) {
      loadWebgl(e)
      e.term.focus()
    } else {
      e.term.blur()
      disposeWebgl(e)
    }
  },

  fitTo(id: SessionId, widthPx: number, heightPx: number): void {
    const e = entries.get(id)
    if (e) fitEntry(e, widthPx, heightPx)
  },

  /**
   * Change the font size of every terminal, open or yet to be made. Each keeps its pane and is
   * fitted to it again, so what changes is how many columns and rows it (and its pty) has.
   */
  setFontSize(px: number): void {
    if (px === fontSize) return
    fontSize = px
    cellCache = null
    for (const e of entries.values()) {
      e.term.options.fontSize = px
      fitEntry(e, e.natural.width, e.natural.height)
      // The WebGL renderer's cell is known only once it has rendered at the new size.
      if (e.webgl) refitAfterRender(e)
    }
  },

  naturalSize(id: SessionId): Size {
    return { ...(entries.get(id)?.natural ?? DEFAULT_SIZE) }
  },

  dropFiles(id: SessionId, files: File[]): void {
    const e = entries.get(id)
    if (!e || !e.interactive || files.length === 0) return
    e.term.paste(quoteDroppedPaths(files.map((f) => window.am.pathForFile(f))))
  },

  dispose(id: SessionId): void {
    router.dispose(id) // late pty data for this id is discarded, not buffered
    const e = entries.get(id)
    if (!e) return
    e.refitOnRender?.dispose()
    disposeWebgl(e)
    e.term.dispose()
    e.wrapper.remove()
    entries.delete(id)
  }
}
