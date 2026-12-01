// Captures the built renderer with a fake window.am, for checking the UI without a human.
// Usage: npx electron-vite build && npx electron scripts/ui-capture.mjs
// Writes PNGs and a DOM probe (probe.json) to .superpowers/sdd/2026-12-01-agent-manager-v1/captures/.
import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, '.superpowers/sdd/2026-12-01-agent-manager-v1/captures')
const MORPH_WAIT = 1000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  fs.mkdirSync(outDir, { recursive: true })
  const win = new BrowserWindow({
    width: 1200,
    height: 760,
    useContentSize: true,
    show: false,
    backgroundColor: '#0D0F13',
    webPreferences: {
      offscreen: true,
      preload: path.join(root, 'scripts/ui-capture-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.webContents.on('console-message', (e) => {
    const { level, message } = e
    if (level === 'error' || level === 'warning') console.log(`[renderer ${level}] ${message}`)
  })
  await win.loadFile(path.join(root, 'out/renderer/index.html'))

  const js = (code) => win.webContents.executeJavaScript(code)
  const probes = {}
  const probe = () =>
    js(`(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)] }
      return {
        tiles: [...document.querySelectorAll('.tile')].map((t) => ({
          id: t.dataset.session, cls: t.className, rect: r(t),
          term: r(t.querySelector('.tile-term')),
          xterm: t.querySelector('.xterm') ? r(t.querySelector('.xterm')) : null,
          shadow: getComputedStyle(t).boxShadow.slice(0, 60)
        })),
        header: document.querySelector('.focus-header')?.innerText.replace(/\\s+/g, ' '),
        empty: document.querySelector('.empty-slot') ? r(document.querySelector('.empty-slot')) : null,
        launcher: document.querySelector('.launcher') ? r(document.querySelector('.launcher')) : null,
        alert: document.querySelector('[role="alert"]')?.innerText ?? null,
        closeButtons: [...document.querySelectorAll('.close-button')].map((b) => b.getAttribute('aria-label')).slice(0, 3),
        focused: document.activeElement?.closest('.tile')?.dataset.session ?? document.activeElement?.tagName,
        focusedClass: document.activeElement?.className,
        _focused: document.activeElement?.closest('.tile')?.dataset.session ?? document.activeElement?.tagName,
        inertTerms: [...document.querySelectorAll('.tile-term')].filter((e) => e.inert).length,
        hiddenTiles: [...document.querySelectorAll('.tile')].filter((e) => e.inert).length,
        scrollX: document.querySelector('.stage-scroll').scrollLeft,
        font: getComputedStyle(document.body).fontFamily,
        interLoaded: document.fonts.check('13px "Inter Variable"')
      }
    })()`)

  const shoot = async (name) => {
    const img = await win.webContents.capturePage()
    const file = path.join(outDir, `${name}.png`)
    fs.writeFileSync(file, img.toPNG())
    probes[name] = await probe()
    console.log(`saved ${file} (${img.getSize().width}x${img.getSize().height})`)
  }
  const click = (selector) =>
    js(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`
    ).then((ok) => {
      if (!ok) throw new Error(`nothing to click: ${selector}`)
    })

  for (let i = 0; i < 50; i++) {
    if ((await js(`document.querySelectorAll('.tile').length`)) === 8) break
    await sleep(100)
  }
  await sleep(1200) // terminal output and fonts

  await shoot('1-grid')

  // launcher: open with 3 directories (first row focused, so its secondary buttons show)
  await click('.plus-button')
  await sleep(300)
  await js(`document.querySelectorAll('.launch-row')[0].querySelector('.launch-pill').focus()`)
  await sleep(200)
  await shoot('6-launcher-open')
  await click('.launch-footer .launch-link:last-child')
  await sleep(200)
  await shoot('7-launcher-edit')
  await click('.launch-footer .launch-link:last-child') // Done
  await sleep(100)
  await click('.launch-main') // the stub fails: error banner, nothing created
  await sleep(300)
  await shoot('8-launch-error')
  await click('.error-dismiss')
  await sleep(200)
  // keyboard focus on the first tile's close button (plus -> tile button -> close button)
  await js(`document.querySelector('.plus-button').focus()`)
  for (let i = 0; i < 2; i++) {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' })
  }
  await sleep(300)
  await shoot('9-tile-close-focus')

  await click('[data-session="s2"] .tile-hit')
  await sleep(200)
  await shoot('2a-morph-midway')
  await sleep(MORPH_WAIT)
  await shoot('2-focus-full')
  win.setContentSize(900, 680)
  await sleep(MORPH_WAIT)
  await shoot('2b-focus-full-resized')
  win.setContentSize(1200, 760)
  await sleep(MORPH_WAIT)
  await click('[aria-label="Dock left"]')
  await sleep(MORPH_WAIT)
  await shoot('3-split-empty-right')
  await click('[data-session="s1"] .tile-hit')
  await sleep(MORPH_WAIT)
  await shoot('4-split-two-panes')
  // retarget mid-morph: pick s3 into the active (right) pane, then Dock left 100 ms later;
  // s3 must still be fitted to the split pane size once it settles
  await click('[data-session="s3"] .tile-hit')
  await sleep(100)
  await click('[aria-label="Dock left"]')
  await sleep(MORPH_WAIT)
  await shoot('4b-split-retargeted')
  await click('.back-button')
  await sleep(MORPH_WAIT)
  await shoot('5-grid-after-back')

  fs.writeFileSync(path.join(outDir, 'probe.json'), JSON.stringify(probes, null, 2))
  win.destroy()
}

app.whenReady().then(
  () =>
    main().then(
      () => app.exit(0),
      (err) => {
        console.error(err)
        app.exit(1)
      }
    ),
  () => app.exit(1)
)
setTimeout(() => {
  console.error('ui-capture timed out')
  app.exit(2)
}, 60000)
