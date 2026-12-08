// End-to-end acceptance run: drives the REAL built main process and preload with real Claude Code.
// Usage: npx electron-vite build && npx electron scripts/e2e.mjs [--steps=a,b,c] [--no-prompts]
//        npx electron scripts/e2e.mjs --smoke   (no Claude session, no prompt, no clipboard)
//
// - userData is a fresh temp directory (never the user's real app data); config.json there lists
//   two fresh temp directories, deleted after the run.
// - Pty output and pty input are teed in the main process (webContents.send / ipcMain listeners) and
//   mirrored into a hidden headless xterm so screen text can be read; status comes from the same
//   'session:updated' events the renderer gets, plus the visible DOM labels.
// - Writes PNGs and results.json to .superpowers/sdd/2026-12-01-agent-manager-v1/e2e/ (git-ignored).
// - Claude prompts are counted across runs in e2e/prompt-count.json and capped at MAX_PROMPTS.
// - Files under ~/.claude are only hashed (read), never written.
// - After the app quits, a detached checker (this file, run as node) verifies that no process the
//   app started is still alive, re-hashes the settings files and deletes the temp directories.
import electron from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, '.superpowers/sdd/2026-12-01-agent-manager-v1/e2e')
const MAX_PROMPTS = 10 // 8 used by the v1 acceptance runs, 2 allowed for the final fix wave
const claudeDir = path.join(os.homedir(), '.claude')
const SETTINGS_FILES = ['settings.json', 'settings.local.json'].map((f) => path.join(claudeDir, f))
const SHELL_NAMES = /^(claude|pwsh|powershell)(\.exe)?$/i

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function hashFiles(files) {
  const out = {}
  for (const f of files) {
    try {
      out[f] = createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    } catch {
      out[f] = null // absent
    }
  }
  return out
}

/** Every process on the machine: pid, parent, name, creation date, command line. */
function snapshot() {
  const ps =
    '$p = Get-CimInstance Win32_Process | ForEach-Object { @{ pid = $_.ProcessId; ppid = $_.ParentProcessId; name = $_.Name; created = $(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }); cmd = $_.CommandLine } }; ' +
    '@{ self = $PID; procs = @($p) } | ConvertTo-Json -Depth 3 -Compress'
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) return reject(err)
        try {
          resolve(JSON.parse(stdout))
        } catch (e) {
          reject(e)
        }
      }
    )
  })
}

const keyOf = (p) => `${p.pid}|${p.created}`

/**
 * Processes descending from `rootPid`, excluding `excludePids` and their descendants. Windows
 * reuses pids and keeps a dead parent's pid in ParentProcessId, so a child must have been created
 * after its parent to count (otherwise an old unrelated tree could look like ours).
 */
function descendants(snap, rootPid, excludePids) {
  const byPid = new Map(snap.procs.map((p) => [p.pid, p]))
  const kids = new Map()
  for (const p of snap.procs) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, [])
    kids.get(p.ppid).push(p)
  }
  const out = []
  const stack = [rootPid]
  const skip = new Set(excludePids)
  while (stack.length) {
    const pid = stack.pop()
    const parentCreated = byPid.get(pid)?.created ?? 0
    for (const c of kids.get(pid) ?? []) {
      if (skip.has(c.pid) || c.pid === pid || c.created < parentCreated) continue
      out.push(c)
      stack.push(c.pid)
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// After-exit checker mode (run detached as plain node by the app run below).
// ---------------------------------------------------------------------------------------------
if (process.argv.includes('--after-exit')) {
  const statePath = process.argv[process.argv.indexOf('--after-exit') + 1]
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  const alive = (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const started = Date.now()
  while (alive(state.appPid) && Date.now() - started < 120000) await sleep(250)
  await sleep(2000) // let ConPTY and children wind down as they would for a user
  const snap = await snapshot()
  const now = new Map(snap.procs.map((p) => [keyOf(p), p]))
  const leftovers = state.tracked.filter((t) => now.has(t.key) && t.pid !== process.pid)
  const newShellish = snap.procs.filter(
    (p) =>
      SHELL_NAMES.test(p.name) && !state.baselineShellKeys.includes(keyOf(p)) && p.pid !== snap.self
  )
  const hashesAfter = hashFiles(SETTINGS_FILES)
  let tempRemoved = false
  for (let i = 0; i < 20 && !tempRemoved; i++) {
    try {
      fs.rmSync(state.tempRoot, { recursive: true, force: true })
      tempRemoved = !fs.existsSync(state.tempRoot)
    } catch {
      await sleep(500)
    }
  }
  const result = {
    appExitedCleanly: !alive(state.appPid),
    checkedAt: new Date().toISOString(),
    trackedCount: state.tracked.length,
    trackedShellish: state.tracked.filter((t) => SHELL_NAMES.test(t.name)).length,
    leftovers,
    newShellishSinceBaseline: newShellish.map((p) => ({
      pid: p.pid,
      ppid: p.ppid,
      name: p.name,
      created: p.created,
      cmd: (p.cmd ?? '').slice(0, 200)
    })),
    settingsBefore: state.hashesBefore,
    settingsAfter: hashesAfter,
    settingsUnchanged: JSON.stringify(state.hashesBefore) === JSON.stringify(hashesAfter),
    tempRoot: state.tempRoot,
    tempRemoved
  }
  fs.writeFileSync(
    path.join(path.dirname(statePath), 'after-exit.json'),
    JSON.stringify(result, null, 2)
  )
  process.exit(0)
}

// ---------------------------------------------------------------------------------------------
// App run mode.
// ---------------------------------------------------------------------------------------------
const { app, BrowserWindow, clipboard, ClipboardItem, ipcMain, Menu, shell } = electron
const require = createRequire(import.meta.url)

const argSteps = process.argv.find((a) => a.startsWith('--steps='))
// --smoke: start the app, check the preload API and that app shortcuts leave keys alone, quit.
const smoke = process.argv.includes('--smoke')
const noPrompts = smoke || process.argv.includes('--no-prompts')
fs.mkdirSync(outDir, { recursive: true })

// Temp workspace: userData plus two project directories. Long path form (no 8.3 names).
const tempRoot = path.join(
  fs.realpathSync.native(os.tmpdir()),
  `am-e2e-${randomBytes(4).toString('hex')}`
)
const userData = path.join(tempRoot, 'userData')
const dirs = {
  alpha: path.join(tempRoot, 'alpha'),
  beta: path.join(tempRoot, 'beta')
}
for (const d of [userData, ...Object.values(dirs)]) fs.mkdirSync(d, { recursive: true })
fs.writeFileSync(
  path.join(userData, 'config.json'),
  JSON.stringify(
    {
      version: 1,
      // the quit warning is a question this script does not answer
      settings: { closeToTray: false, warnBeforeClose: false },
      directories: [
        { id: 'alpha', name: 'alpha', path: dirs.alpha },
        { id: 'beta', name: 'beta', path: dirs.beta }
      ]
    },
    null,
    2
  )
)
app.setPath('userData', userData)

// The app strips a parent Claude Code session's markers itself (src/main/sessionEnv.ts), so the
// run does not: started from inside Claude Code, it exercises the app's own stripping. Record which
// markers the app inherited. The plain-terminal stand-in below gets the same stripped environment a
// normal Windows Terminal launch would have.
const { SESSION_MARKER_VARS, sessionBaseEnv } = await import(
  pathToFileURL(path.join(root, 'src/main/sessionEnv.ts')).href
)
const inheritedMarkers = SESSION_MARKER_VARS.filter((k) => k in process.env)

const results = {
  startedAt: new Date().toISOString(),
  tempRoot,
  inheritedMarkers,
  steps: {},
  notes: []
}
const saveResults = () =>
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2))
const note = (msg) => {
  console.log(msg)
  results.notes.push(`${new Date().toISOString()} ${msg}`)
}

// ---- prompt budget (persists across runs) ----
const promptFile = path.join(outDir, 'prompt-count.json')
const promptLog = fs.existsSync(promptFile)
  ? JSON.parse(fs.readFileSync(promptFile, 'utf8'))
  : { count: 0, log: [] }
function spendPrompt(text) {
  if (noPrompts) throw new Error('prompts disabled (--no-prompts)')
  if (promptLog.count >= MAX_PROMPTS) throw new Error(`prompt budget of ${MAX_PROMPTS} used up`)
  promptLog.count++
  promptLog.log.push({ at: new Date().toISOString(), text })
  fs.writeFileSync(promptFile, JSON.stringify(promptLog, null, 2))
  note(`prompt ${promptLog.count}/${MAX_PROMPTS}: ${text}`)
}

// ---- taps on the real main process ----
const timeline = [] // { t, id, status, ended }
const writes = [] // { t, id, data } bytes the renderer sent to a pty
const resizes = [] // { t, id, cols, rows }
const launches = [] // { t, args, result }
const opened = [] // URLs passed to shell.openExternal
const chunks = [] // { t, id, len, head } every pty output chunk the renderer was sent
const t0 = Date.now()
const now = () => Date.now() - t0

try {
  shell.openExternal = async (url) => {
    opened.push({ t: now(), url })
  }
} catch (e) {
  results.notes.push(`could not stub shell.openExternal: ${e}`)
}

const origHandle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, fn) =>
  origHandle(channel, async (...a) => {
    const r = await fn(...a)
    if (channel === 'session:launch') {
      launches.push({ t: now(), args: a.slice(1), result: r })
      if (r?.ok) mirrorOp({ id: r.session.id, cols: a[3], rows: a[4] })
    }
    return r
  })
ipcMain.on('session:write', (_e, id, data) => writes.push({ t: now(), id, data }))
ipcMain.on('session:resize', (_e, id, cols, rows) => {
  resizes.push({ t: now(), id, cols, rows })
  mirrorOp({ id, cols, rows })
})

let win = null
let wc = null
const sessionData = new Map() // id -> raw output string
app.on('browser-window-created', (_e, w) => {
  if (win || creatingMirror) return
  win = w
  wc = w.webContents
  const send = wc.send.bind(wc)
  wc.send = (channel, ...args) => {
    if (channel === 'session:data') {
      const [id, data] = args
      sessionData.set(id, (sessionData.get(id) ?? '') + data)
      chunks.push({ t: now(), id, len: data.length, head: data.slice(0, 60) })
      mirrorOp({ id, d: data })
    } else if (channel === 'session:updated') {
      const info = args[0]
      timeline.push({ t: now(), id: info.id, status: info.status, ended: info.ended })
    }
    return send(channel, ...args)
  }
  wc.on('console-message', (e) => {
    if (e.level === 'error') results.notes.push(`[renderer error] ${e.message}`)
  })
})

// ---- headless xterm mirror (hidden window) ----
let mirror = null
let creatingMirror = false
let mirrorReady = null
let pendingOps = []
let mirrorChain = Promise.resolve()
function mirrorOp(op) {
  pendingOps.push(op)
}
async function startMirror() {
  creatingMirror = true
  mirror = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true } })
  creatingMirror = false
  await mirror.loadURL('about:blank')
  const src = fs.readFileSync(require.resolve('@xterm/xterm/lib/xterm.js'), 'utf8')
  await mirror.webContents.executeJavaScript(src + ';0')
  await mirror.webContents.executeJavaScript(`
    window.terms = {}
    window.get = (id) => (terms[id] ??= new Terminal({ cols: 120, rows: 32, allowProposedApi: true, scrollback: 2000 }))
    window.apply = (ops) => new Promise((resolve) => {
      let last = Promise.resolve()
      for (const op of ops) {
        const t = get(op.id)
        if (op.d !== undefined) last = new Promise((r) => t.write(op.d, r))
        else if (op.cols) { if (t.cols !== op.cols || t.rows !== op.rows) t.resize(op.cols, op.rows) }
      }
      last.then(resolve)
    })
    window.screen = (id) => {
      const t = terms[id]; if (!t) return ''
      const b = t.buffer.active, lines = []
      for (let i = 0; i < t.rows; i++) lines.push(b.getLine(b.viewportY + i)?.translateToString(true) ?? '')
      return lines.join('\\n')
    }
    window.modes = (id) => terms[id] ? { mouse: terms[id].modes.mouseTrackingMode, bracketedPaste: terms[id].modes.bracketedPasteMode } : null
    window.dims = (id) => terms[id] ? { cols: terms[id].cols, rows: terms[id].rows } : null
    0`)
  mirrorReady = true
  setInterval(flushMirror, 50)
}
function flushMirror() {
  if (!mirrorReady || pendingOps.length === 0) return mirrorChain
  const ops = pendingOps
  pendingOps = []
  mirrorChain = mirrorChain.then(() =>
    mirror.webContents.executeJavaScript(`apply(${JSON.stringify(ops)})`)
  )
  return mirrorChain
}
async function screen(id) {
  await flushMirror()
  return mirror.webContents.executeJavaScript(`screen(${JSON.stringify(id)})`)
}
async function mirrorDims(id) {
  await flushMirror()
  return mirror.webContents.executeJavaScript(`dims(${JSON.stringify(id)})`)
}

// ---- process tracking ----
const tracked = new Map() // key -> { key, pid, ppid, name, created, cmd }
async function trackProcesses() {
  const snap = await snapshot()
  for (const p of descendants(snap, process.pid, [snap.self])) {
    const k = keyOf(p)
    if (!tracked.has(k))
      tracked.set(k, {
        key: k,
        pid: p.pid,
        ppid: p.ppid,
        name: p.name,
        created: p.created,
        cmd: (p.cmd ?? '').slice(0, 300)
      })
  }
  return { snap, mine: descendants(snap, process.pid, [snap.self]) }
}

// ---- UI helpers ----
/** Run code in the page; a renderer blocked (for example by a modal dialog) fails after 20 s. */
const js = (code) =>
  Promise.race([
    wc.executeJavaScript(code),
    sleep(20000).then(() => {
      throw new Error('renderer did not answer within 20 s (blocked by a dialog?)')
    })
  ])
let shotN = 0
async function shoot(name) {
  const img = await wc.capturePage()
  const file = path.join(outDir, `${String(++shotN).padStart(2, '0')}-${name}.png`)
  fs.writeFileSync(file, img.toPNG())
  console.log(`saved ${path.basename(file)}`)
  return path.basename(file)
}
async function click(selector) {
  const ok = await js(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`
  )
  if (!ok) throw new Error(`nothing to click: ${selector}`)
}
async function waitFor(fn, timeout, interval = 150) {
  const start = Date.now()
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() - start > timeout) return null
    await sleep(interval)
  }
}
const lastStatus = (id) => [...timeline].reverse().find((e) => e.id === id)
async function waitStatus(id, status, timeout, since = 0) {
  return waitFor(
    () => timeline.find((e) => e.id === id && e.t >= since && e.status === status),
    timeout,
    50
  )
}
const timelineFor = (id, since = 0) =>
  timeline
    .filter((e) => e.id === id && e.t >= since)
    .map((e) => `${e.t}:${e.status}${e.ended ? '(ended)' : ''}`)
/** What the user sees: tile footer label, and the focus header pill when this session is active. */
async function domStatus(id) {
  return js(`(() => {
    const t = document.querySelector('.tile[data-session="${id}"]')
    const label = t?.querySelector('.tile-label')?.textContent ?? null
    const name = document.querySelector('.focus-name')?.textContent ?? null
    const pill = document.querySelector('.focus-header:not(.hidden) .status-pill')?.textContent ?? null
    return { role: t ? [...t.classList].find((c) => c.startsWith('role-')) : null, label, header: pill ? { name, pill } : null }
  })()`)
}
const writesFor = (id, since) => writes.filter((w) => w.id === id && w.t >= since)

// key input into the focused element
function key(keyCode, modifiers = []) {
  wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
  wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
}
async function typeText(text) {
  for (const ch of text) {
    wc.sendInputEvent({ type: 'char', keyCode: ch })
    await sleep(12)
  }
}
async function settle(id, quietMs = 1500, timeout = 30000) {
  // wait until the session has produced no output for quietMs
  const start = Date.now()
  let lastLen = -1
  let lastChange = Date.now()
  while (Date.now() - start < timeout) {
    const len = (sessionData.get(id) ?? '').length
    if (len !== lastLen) {
      lastLen = len
      lastChange = Date.now()
    } else if (Date.now() - lastChange >= quietMs) return true
    await sleep(100)
  }
  return false
}
async function launch(dirId, mode = 'new') {
  const before = launches.length
  const open = await js(`!!document.querySelector('.launcher')`)
  if (!open) await click('.plus-button')
  await sleep(250)
  const label =
    mode === 'new'
      ? `Launch Claude Code in ${dirId}`
      : mode === 'resume'
        ? `Resume... in ${dirId}`
        : `Continue last in ${dirId}`
  await click(`[aria-label="${label}"]`)
  const l = await waitFor(() => launches[before], 10000)
  if (!l?.result?.ok) throw new Error(`launch failed: ${JSON.stringify(l?.result)}`)
  await sleep(900) // morph into focus
  return l.result.session.id
}
async function paneRect(id) {
  return js(`(() => {
    const s = document.querySelector('.tile[data-session="${id}"] .xterm-screen')
    const t = document.querySelector('.tile[data-session="${id}"]')
    if (!s || !t) return null
    const a = s.getBoundingClientRect(), b = t.getBoundingClientRect()
    return { screen: { x: a.x, y: a.y, w: a.width, h: a.height }, tile: { x: b.x, y: b.y, w: b.width, h: b.height } }
  })()`)
}
/** How well a pane's terminal fills its host: px sizes, pty grid, and the grid the host could hold. */
async function fitProbe(id) {
  const dom = await js(`(() => {
    const t = document.querySelector('.tile[data-session="${id}"]')
    const host = t?.querySelector('.tile-term'), xs = t?.querySelector('.xterm-screen')
    if (!host || !xs) return null
    const h = host.getBoundingClientRect(), s = xs.getBoundingClientRect()
    return { host: [Math.round(h.width), Math.round(h.height)], screen: [Math.round(s.width), Math.round(s.height)],
      cascadia: document.fonts.check('13px "Cascadia Mono"') }
  })()`)
  const last = [...resizes].reverse().find((x) => x.id === id) ?? null
  if (!dom || !last) return { dom, last }
  const cellW = dom.screen[0] / last.cols
  const cellH = dom.screen[1] / last.rows
  return {
    ...dom,
    pty: [last.cols, last.rows],
    cell: [+cellW.toFixed(2), +cellH.toFixed(2)],
    // FitAddon's rule: floor((host width - 14 px scrollbar) / cell), floor(host height / cell)
    couldHold: [Math.floor((dom.host[0] - 14) / cellW), Math.floor(dom.host[1] / cellH)]
  }
}
async function backToGrid() {
  await click('.back-button')
  await sleep(1000)
}
async function pickTile(id) {
  await click(`.tile[data-session="${id}"] .tile-hit`)
  await sleep(1000)
}
async function sendPrompt(id, text) {
  if (await atShellPrompt(id)) throw new Error('Claude is not running in this pane')
  spendPrompt(text)
  await typeText(text)
  await sleep(300)
  const at = now()
  key('Return')
  return at
}
const hasTrust = (s) => /trust/i.test(s)
async function mirrorModes(id) {
  await flushMirror()
  return mirror.webContents.executeJavaScript(`modes(${JSON.stringify(id)})`)
}
/** Claude 2.1.318's folder-trust dialog defaults to "No, exit": move to "Yes" before Enter. */
async function acceptTrust(id, pressDown, pressEnter) {
  for (let k = 0; k < 4; k++) {
    if (/❯\s*Yes, I trust/.test(await screen(id))) break
    pressDown()
    await sleep(400)
  }
  if (!/❯\s*Yes, I trust/.test(await screen(id)))
    throw new Error('could not select "Yes, I trust this folder"')
  pressEnter()
}
/** True when the pane shows a bare PowerShell prompt (Claude is not running). */
async function atShellPrompt(id) {
  const lines = (await screen(id)).split('\n').filter((l) => l.trim())
  return /^PS [A-Z]:\\.*>\s*$/.test(lines[lines.length - 1] ?? '')
}

/** Claude Code's transcript folder for a project directory and its .jsonl files (read only). */
function transcriptsFor(dir) {
  const projects = path.join(claudeDir, 'projects')
  const want = dir.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()
  const hit = fs.existsSync(projects)
    ? fs.readdirSync(projects).find((n) => n.toLowerCase() === want)
    : undefined
  if (!hit) return { dir: null, files: [] }
  const full = path.join(projects, hit)
  return { dir: full, files: fs.readdirSync(full).filter((f) => f.endsWith('.jsonl')) }
}

const steps = {}
let S = {} // shared ids

// ---------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------

/**
 * Smoke, no Claude session: the preload API is exposed (under the window's sandbox setting) and
 * answers, the app menu is gone, and Ctrl+R, Ctrl+W, the zoom keys and Ctrl+Shift+I reach the page
 * without reloading, closing, zooming or opening devtools. F12 toggles devtools (unpackaged run).
 */
steps.smoke = async (r) => {
  r.sandbox = wc.getLastWebPreferences().sandbox ?? null
  r.amType = await js(`typeof window.am`)
  r.amKeys = await js(`Object.keys(window.am ?? {}).sort()`)
  r.listDirs = await js(`window.am.listDirs()`)
  r.listSessions = await js(`window.am.listSessions()`)
  // webUtils must be available to the (sandboxed) preload: a File not on disk gives an empty path
  r.pathForFile = await js(
    `(() => { try { return window.am.pathForFile(new File([], "x.txt")) } catch (e) { return "threw: " + e } })()`
  )
  r.appMenu = Menu.getApplicationMenu() === null ? null : 'present'
  await js(`(() => {
    window.__smokeMark = 1
    window.__keys = []
    document.addEventListener('keydown', (e) => __keys.push((e.ctrlKey ? 'C-' : '') + (e.shiftKey ? 'S-' : '') + e.key), true)
    return 0
  })()`)
  const zoom = wc.getZoomFactor()
  key('R', ['control'])
  key('W', ['control'])
  key('-', ['control'])
  key('=', ['control', 'shift'])
  key('Plus', ['control'])
  key('I', ['control', 'shift'])
  await sleep(1000)
  r.keysSeen = await js(`window.__keys`)
  r.pageNotReloaded = await js(`window.__smokeMark === 1`)
  r.zoomUnchanged = wc.getZoomFactor() === zoom
  r.windowOpen = !win.isDestroyed()
  r.devtoolsAfterCtrlShiftI = wc.isDevToolsOpened()
  key('F12')
  await sleep(1500)
  r.devtoolsAfterF12 = wc.isDevToolsOpened()
  if (r.devtoolsAfterF12) wc.closeDevTools()
  await sleep(500)
  r.shot = await shoot('smoke')
  const failed = []
  if (r.amType !== 'object') failed.push('window.am missing')
  if (!Array.isArray(r.listDirs) || r.listDirs.length !== 2) failed.push('listDirs')
  if (!Array.isArray(r.listSessions)) failed.push('listSessions')
  if (r.pathForFile !== '') failed.push(`pathForFile: ${r.pathForFile}`)
  if (r.appMenu) failed.push('application menu present')
  if (r.keysSeen.length < 6) failed.push('keys did not all reach the page')
  if (!r.pageNotReloaded) failed.push('page reloaded')
  if (!r.zoomUnchanged) failed.push('zoom changed')
  if (!r.windowOpen) failed.push('window closed')
  if (r.devtoolsAfterCtrlShiftI) failed.push('Ctrl+Shift+I opened devtools')
  if (!r.devtoolsAfterF12) failed.push('F12 did not open devtools')
  if (failed.length) throw new Error(`smoke failed: ${failed.join(', ')}`)
}

/** History direction 1: a plain-terminal Claude session in beta, before the app touches beta. */
steps.historyPlain = async (r) => {
  const pty = require('node-pty')
  const id = 'plain-beta'
  const p = pty.spawn('pwsh.exe', ['-NoLogo', '-NoExit', '-Command', 'claude'], {
    name: 'xterm-256color',
    cols: 120,
    rows: 32,
    cwd: dirs.beta,
    env: sessionBaseEnv(process.env)
  })
  r.pid = p.pid
  mirrorOp({ id, cols: 120, rows: 32 })
  p.onData((d) => {
    sessionData.set(id, (sessionData.get(id) ?? '') + d)
    mirrorOp({ id, d })
  })
  try {
    const trust = await waitFor(async () => hasTrust(await screen(id)), 40000, 300)
    r.trustDialog = !!trust
    if (trust) {
      await sleep(500)
      await acceptTrust(
        id,
        () => p.write('\x1b[B'),
        () => p.write('\r')
      )
    }
    await settle(id, 2500, 40000)
    if (await atShellPrompt(id)) throw new Error('Claude is not running in the plain beta terminal')
    const text = 'Reply with the single word OK'
    spendPrompt(text + ' (plain terminal, beta)')
    for (const ch of text) {
      p.write(ch)
      await sleep(10)
    }
    await sleep(300)
    p.write('\r')
    const answered = await waitFor(
      async () => /^\s*\S?\s*OK\s*$/m.test((await screen(id)).split(text).pop() ?? ''),
      120000,
      500
    )
    r.answered = !!answered
    await settle(id, 2000, 30000)
    r.screen = await screen(id)
  } finally {
    await new Promise((res) =>
      execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => res())
    )
  }
}

/** Launch alpha in the app: folder-trust dialog status, then ready at Idle. */
steps.launchAlpha = async (r) => {
  const id = await launch('alpha')
  S.alpha = id
  r.id = id
  const trust = await waitFor(async () => hasTrust(await screen(id)), 40000, 300)
  r.trustDialogShown = !!trust
  if (trust) {
    await sleep(3000)
    r.statusDuringTrust = {
      ipc: lastStatus(id)?.status ?? 'idle (initial)',
      dom: await domStatus(id)
    }
    r.shotTrust = await shoot('trust-dialog')
    await acceptTrust(
      id,
      () => key('Down'),
      () => key('Return')
    )
  }
  await sleep(1000)
  await settle(id, 2500, 40000)
  r.screenReady = await screen(id)
  r.modes = await mirrorModes(id)
  r.fit = await fitProbe(id)
  if (await atShellPrompt(id)) throw new Error('Claude is not running in the alpha pane')
  r.statusReady = { ipc: lastStatus(id)?.status ?? 'idle (initial)', dom: await domStatus(id) }
  r.timeline = timelineFor(id)
  r.shotReady = await shoot('alpha-ready')
}

/**
 * Hosted sessions keep their history even when the app inherited a parent Claude Code session's
 * markers (the app strips them): one tiny prompt in alpha, then its transcript must exist under
 * ~/.claude/projects (read only). Run with --steps=launchAlpha,transcript.
 */
steps.transcript = async (r) => {
  const id = S.alpha
  if (!id) throw new Error('run launchAlpha first')
  r.inheritedMarkers = inheritedMarkers
  r.before = transcriptsFor(dirs.alpha).files
  win.focus()
  const text = 'Reply with the single word OK'
  const at = await sendPrompt(id, text)
  const finished = await waitStatus(id, 'finished', 180000, at)
  r.finishedAfterMs = finished ? finished.t - at : null
  r.timeline = timelineFor(id, at)
  await settle(id, 2000, 30000)
  const t = await waitFor(
    () => {
      const x = transcriptsFor(dirs.alpha)
      return x.files.length > 0 ? x : null
    },
    15000,
    500
  )
  r.transcriptDir = t?.dir ?? null
  r.transcriptFiles = t?.files ?? []
  r.transcriptHasPrompt = !!t?.files.some((f) =>
    fs.readFileSync(path.join(t.dir, f), 'utf8').includes(text)
  )
  r.shot = await shoot('transcript-finished')
  if (!r.transcriptHasPrompt) throw new Error('no transcript with the prompt for the alpha session')
}

/** Shift+Enter, Ctrl+V, right-click paste, Ctrl+C with/without selection, Alt+V, drop. No prompts. */
steps.inputs = async (r) => {
  const id = S.alpha
  if (await atShellPrompt(id)) throw new Error('Claude is not running in the alpha pane')
  r.modes = await mirrorModes(id)
  win.focus()
  await sleep(300)

  // typing: one char per write
  let since = now()
  await typeText('ab')
  await sleep(300)
  r.typing = { writes: writesFor(id, since).map((w) => w.data) }
  key('Backspace')
  key('Backspace')
  await sleep(500)

  // Shift+Enter
  since = now()
  await typeText('line one')
  key('Return', ['shift'])
  await typeText('line two')
  await sleep(1200)
  const sc = await screen(id)
  const lines = sc.split('\n')
  const i1 = lines.findIndex((l) => l.includes('line one'))
  const i2 = lines.findIndex((l) => l.includes('line two'))
  r.shiftEnter = {
    bytes: JSON.stringify(
      writesFor(id, since)
        .map((w) => w.data)
        .join('')
    ),
    lineOneRow: i1,
    lineTwoRow: i2,
    separateRows: i1 >= 0 && i2 > i1,
    submitted: timeline.some((e) => e.id === id && e.t >= since && e.status === 'working'),
    status: lastStatus(id)?.status ?? 'idle'
  }
  r.shiftEnter.shot = await shoot('shift-enter')
  key('C', ['control']) // clears Claude's input
  await sleep(3000)

  // Ctrl+V multi-line
  await clipboard.writeText('paste one\npaste two\npaste three')
  since = now()
  key('V', ['control'])
  await sleep(1500)
  const pw = writesFor(id, since)
  r.ctrlV = {
    writeCalls: pw.length,
    bytes: pw.map((w) => JSON.stringify(w.data)),
    bracketed:
      pw.length === 1 && pw[0].data.startsWith('\x1b[200~') && pw[0].data.endsWith('\x1b[201~'),
    screenHasPaste: /Pasted text|paste one/.test(await screen(id)),
    submitted: timeline.some((e) => e.id === id && e.t >= since && e.status === 'working')
  }
  r.ctrlV.shot = await shoot('ctrl-v-paste')
  key('C', ['control'])
  await sleep(3000)

  // Right-click paste
  const rect = await paneRect(id)
  const cx = Math.round(rect.screen.x + rect.screen.w / 2)
  const cy = Math.round(rect.screen.y + rect.screen.h / 2)
  await clipboard.writeText('right one\nright two')
  since = now()
  wc.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'right', clickCount: 1 })
  wc.sendInputEvent({ type: 'mouseUp', x: cx, y: cy, button: 'right', clickCount: 1 })
  await sleep(1500)
  const rw = writesFor(id, since).filter((w) => w.data.includes('right'))
  r.rightClick = {
    writeCalls: rw.length,
    bytes: rw.map((w) => JSON.stringify(w.data)),
    screenHasPaste: /Pasted text|right one/.test(await screen(id)),
    submitted: timeline.some((e) => e.id === id && e.t >= since && e.status === 'working')
  }
  r.rightClick.shot = await shoot('right-click-paste')
  key('C', ['control'])
  await sleep(3000)

  // Ctrl+C without selection on an empty prompt: interrupt byte reaches Claude
  since = now()
  key('C', ['control'])
  await sleep(700)
  r.ctrlCNoSelection = {
    bytes: writesFor(id, since).map((w) => JSON.stringify(w.data)),
    screenShowsExitHint: /again to exit/i.test(await screen(id))
  }
  r.ctrlCNoSelection.shot = await shoot('ctrl-c-no-selection')
  await sleep(3500)

  // Ctrl+C with a selection. Under mouse tracking xterm selects only with Shift held (and a
  // Shift press without tracking means "extend selection"), so hold Shift only when tracking.
  await clipboard.writeText('SENTINEL')
  const modesNow = await mirrorModes(id)
  const shift = modesNow?.mouse && modesNow.mouse !== 'none' ? ['shift'] : []
  r.selectionWithShift = shift.length > 0
  // drag from the top-left corner to near the bottom-right, so the selection surely holds text
  const x0 = Math.round(rect.screen.x + 4)
  const y0 = Math.round(rect.screen.y + 4)
  const x1 = Math.round(rect.screen.x + rect.screen.w - 30)
  const y1 = Math.round(rect.screen.y + rect.screen.h - 30)
  since = now()
  wc.sendInputEvent({
    type: 'mouseDown',
    x: x0,
    y: y0,
    button: 'left',
    clickCount: 1,
    modifiers: shift
  })
  for (let k = 1; k <= 10; k++)
    wc.sendInputEvent({
      type: 'mouseMove',
      x: Math.round(x0 + ((x1 - x0) * k) / 10),
      y: Math.round(y0 + ((y1 - y0) * k) / 10),
      button: 'left',
      modifiers: [...shift, 'leftButtonDown']
    })
  wc.sendInputEvent({
    type: 'mouseUp',
    x: x1,
    y: y1,
    button: 'left',
    clickCount: 1,
    modifiers: shift
  })
  await sleep(300)
  r.ctrlCSelection = { shotSelected: await shoot('selection') }
  key('C', ['control'])
  await sleep(800)
  r.ctrlCSelection.clipboard = await clipboard.readText()
  r.ctrlCSelection.copied =
    r.ctrlCSelection.clipboard !== 'SENTINEL' && r.ctrlCSelection.clipboard.length > 0
  r.ctrlCSelection.ptyBytes = writesFor(id, since).map((w) => JSON.stringify(w.data))
  r.ctrlCSelection.sentInterrupt = writesFor(id, since).some((w) => w.data.includes('\x03'))
  await sleep(500)

  // Alt+V with an image on the clipboard
  const img = (await wc.capturePage()).crop({ x: 0, y: 0, width: 96, height: 64 })
  await clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) })
  ])
  since = now()
  key('V', ['alt'])
  const imageSeen = await waitFor(async () => /\[Image #\d+\]/.test(await screen(id)), 8000, 250)
  r.altV = {
    bytes: writesFor(id, since).map((w) => JSON.stringify(w.data)),
    imageAttached: !!imageSeen,
    screen: (await screen(id))
      .split('\n')
      .filter((l) => l.trim())
      .slice(-8)
  }
  r.altV.shot = await shoot('alt-v-image')
  key('C', ['control'])
  await sleep(3000)

  // Drop an image file and a file with a space in its path (CDP drag events with real files)
  const pic = path.join(dirs.alpha, 'pic.png')
  const spaced = path.join(dirs.alpha, 'my notes.txt')
  fs.writeFileSync(pic, img.toPNG())
  fs.writeFileSync(spaced, 'notes\n')
  r.drop = {}
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
    const data = { items: [], files: [pic, spaced], dragOperationsMask: 1 }
    since = now()
    for (const type of ['dragEnter', 'dragOver', 'drop'])
      await wc.debugger.sendCommand('Input.dispatchDragEvent', { type, x: cx, y: cy, data })
    await sleep(2500)
    r.drop.bytes = writesFor(id, since).map((w) => JSON.stringify(w.data))
    r.drop.screen = (await screen(id))
      .split('\n')
      .filter((l) => l.trim())
      .slice(-8)
    r.drop.imageAttached = /\[Image #\d+\]/.test(await screen(id))
    r.drop.shot = await shoot('drop-files')
  } catch (e) {
    r.drop.error = String(e)
  }
  key('C', ['control'])
  await sleep(3000)
}

/** Prompt 1 in alpha: idle -> working -> finished, URL linkified and clickable, focus -> idle. */
steps.promptOk = async (r) => {
  const id = S.alpha
  win.focus()
  const url = 'https://example.com/agent-manager-e2e'
  const at = await sendPrompt(id, `Reply with exactly this line and nothing else: OK ${url}`)
  const working = await waitStatus(id, 'working', 15000, at)
  r.workingAfterMs = working ? working.t - at : null
  r.domWhileWorking = await domStatus(id)
  r.shotWorking = await shoot('prompt-working')
  const finished = await waitStatus(id, 'finished', 180000, at)
  r.finishedAfterMs = finished ? finished.t - at : null
  await sleep(1500)
  r.domFinished = await domStatus(id)
  r.shotFinished = await shoot('prompt-finished')
  r.timeline = timelineFor(id, at)

  // URL: find it in the mirror screen, hover and click it
  const sc = await screen(id)
  const rows = sc.split('\n')
  const row = rows.findIndex((l) => l.includes(url) && !l.includes('Reply with'))
  r.urlRow = row
  if (row >= 0) {
    const col = rows[row].indexOf(url) + 5
    const dims = await mirrorDims(id)
    const rect = await paneRect(id)
    const cw = rect.screen.w / dims.cols
    const ch = rect.screen.h / dims.rows
    const x = Math.round(rect.screen.x + (col + 0.5) * cw)
    const y = Math.round(rect.screen.y + (row + 0.5) * ch)
    wc.sendInputEvent({ type: 'mouseMove', x: x - 3, y })
    await sleep(150)
    wc.sendInputEvent({ type: 'mouseMove', x, y })
    await sleep(500)
    r.linkHover = await js(
      `(() => { const u = document.querySelector('.tile[data-session="${id}"] .xterm-screen'); return getComputedStyle(u).cursor + ' ' + (document.querySelector('.tile[data-session="${id}"] .xterm').classList.contains('xterm-cursor-pointer')) })()`
    )
    r.shotHover = await shoot('url-hover')
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
    await sleep(800)
    r.opened = [...opened]
  }

  // back to grid (still finished), then focus it -> idle
  await backToGrid()
  r.domInGrid = await domStatus(id)
  r.shotGrid = await shoot('grid-finished')
  const pickAt = now()
  await pickTile(id)
  const idle = await waitStatus(id, 'idle', 3000, pickAt)
  r.idleAfterFocusMs = idle ? idle.t - pickAt : null
  r.domAfterFocus = await domStatus(id)
  await backToGrid()
  r.domGridAfterFocus = await domStatus(id)
  r.shotGridIdle = await shoot('grid-idle-after-focus')
  await pickTile(id)
}

/** Click the terminal cell at (row, col) of the visible screen, after hovering it. */
async function clickCell(id, row, col) {
  const dims = await mirrorDims(id)
  const rect = await paneRect(id)
  const x = Math.round(rect.screen.x + (col + 0.5) * (rect.screen.w / dims.cols))
  const y = Math.round(rect.screen.y + (row + 0.5) * (rect.screen.h / dims.rows))
  wc.sendInputEvent({ type: 'mouseMove', x: x - 3, y })
  await sleep(150)
  wc.sendInputEvent({ type: 'mouseMove', x, y })
  await sleep(500)
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  await sleep(800)
}

/**
 * Links, no prompt: in a session whose Claude has exited (a plain PowerShell), print an OSC 8
 * hyperlink (what Claude emits for URLs) and a plain URL, and click each. Both must reach
 * shell.openExternal (stubbed) and the page must stay responsive (no modal dialog).
 */
steps.links = async (r) => {
  const id = await launch('alpha')
  r.id = id
  await settle(id, 2500, 40000)
  await typeText('/exit')
  await sleep(500)
  key('Return')
  r.shell = !!(await waitFor(() => atShellPrompt(id), 20000, 300))
  if (!r.shell) throw new Error('Claude did not exit to the shell')
  const e = '$([char]27)'
  await typeText(
    `Write-Host "${e}]8;;https://example.com/osc8-e2e${e}\\osc8-link-text${e}]8;;${e}\\ then https://example.com/plain-e2e"`
  )
  key('Return')
  await sleep(1500)
  const rows = (await screen(id)).split('\n')
  const row = rows.findLastIndex((l) => l.startsWith('osc8-link-text'))
  r.row = row
  if (row < 0) throw new Error('printed link line not found')
  const before = opened.length
  await clickCell(id, row, 3)
  r.osc8 = { opened: opened.slice(before).map((o) => o.url) }
  r.osc8.pageResponsive = await js('1').then(
    () => true,
    () => false
  )
  const before2 = opened.length
  await clickCell(id, row, rows[row].indexOf('https://example.com/plain-e2e') + 5)
  r.plain = { opened: opened.slice(before2).map((o) => o.url) }
  r.shot = await shoot('links-clicked')
}

/** Prompt 2: a permission prompt turns the tile amber; answering returns it to blue. */
steps.permission = async (r) => {
  const id = S.alpha
  win.focus()
  // the user's default mode is bypassPermissions; Shift+Tab cycles this session to default mode
  r.modeScreens = []
  for (let k = 0; k < 6; k++) {
    const sc = await screen(id)
    const mode = /bypass permissions on/i.test(sc)
      ? 'bypass'
      : /accept edits on/i.test(sc)
        ? 'acceptEdits'
        : /plan mode on/i.test(sc)
          ? 'plan'
          : /auto mode/i.test(sc)
            ? 'auto'
            : 'default'
    r.modeScreens.push(mode)
    if (mode === 'default') break
    key('Tab', ['shift'])
    await sleep(800)
  }
  r.shotMode = await shoot('permission-mode-default')
  const at = await sendPrompt(
    id,
    'Use the Bash tool to run this exact command and nothing else: mkdir e2e-permission-check'
  )
  let dialogSeenAt = null
  const waiting = await waitFor(
    async () => {
      if (
        !dialogSeenAt &&
        /Do you want to (proceed|make this|create)|Yes, and don/i.test(await screen(id))
      )
        dialogSeenAt = now()
      return timeline.find((e) => e.id === id && e.t >= at && e.status === 'waiting')
    },
    180000,
    100
  )
  r.waitingAfterPromptMs = waiting ? waiting.t - at : null
  if (!dialogSeenAt)
    await waitFor(
      async () => {
        if (/Do you want to (proceed|make this|create)|Yes, and don/i.test(await screen(id)))
          dialogSeenAt = now()
        return dialogSeenAt
      },
      10000,
      100
    )
  r.dialogSeenAtMs = dialogSeenAt ? dialogSeenAt - at : null
  r.waitingVsDialogMs = waiting && dialogSeenAt ? waiting.t - dialogSeenAt : null
  r.domWaiting = await domStatus(id)
  r.shotWaiting = await shoot('permission-waiting')
  await sleep(3000)
  r.dialogStillUpAfter3s = /Do you want to (proceed|make this|create)|Yes, and don/i.test(
    await screen(id)
  )
  r.statusStillWaiting = lastStatus(id)?.status
  const answerAt = now()
  key('Return') // option 1: Yes
  const back = await waitStatus(id, 'working', 30000, answerAt)
  r.workingAfterAnswerMs = back ? back.t - answerAt : null
  const fin = await waitStatus(id, 'finished', 120000, answerAt)
  r.finishedAfterAnswerMs = fin ? fin.t - answerAt : null
  await sleep(1000)
  r.timeline = timelineFor(id, at)
  r.screenAfter = (await screen(id))
    .split('\n')
    .filter((l) => l.trim())
    .slice(-14)
  r.shotAfter = await shoot('permission-answered')
}

/** Prompt 3: Escape mid-response turns the tile amber within about 5 s. */
steps.escape = async (r) => {
  const id = S.alpha
  win.focus()
  const at = await sendPrompt(id, 'Count from 1 to 400, one number per line, no other text.')
  const working = await waitStatus(id, 'working', 15000, at)
  r.workingAfterMs = working ? working.t - at : null
  await waitFor(async () => /\b1[0-9]\b/.test(await screen(id)), 60000, 200) // numbers streaming
  await sleep(1000)
  r.shotBefore = await shoot('escape-before')
  const escAt = now()
  key('Escape')
  const waiting = await waitFor(
    () => timeline.find((e) => e.id === id && e.t >= escAt && e.status !== 'working'),
    15000,
    50
  )
  r.afterEscape = waiting ? { status: waiting.status, ms: waiting.t - escAt } : null
  // output after Escape, to see what kept the terminal from being quiet
  const after = chunks.filter((c) => c.id === id && c.t >= escAt)
  r.outputAfterEscape = after.map((c) => [c.t - escAt, c.len, c.head])
  r.lastOutputAfterEscapeMs = after.length ? after[after.length - 1].t - escAt : null
  await sleep(500)
  r.domAfter = await domStatus(id)
  r.timeline = timelineFor(id, at)
  r.screenAfter = (await screen(id))
    .split('\n')
    .filter((l) => l.trim())
    .slice(-8)
  r.shotAfter = await shoot('escape-after')
}

/** Prompt 4: Ctrl+C without a selection interrupts a running response. */
steps.ctrlcInterrupt = async (r) => {
  const id = S.alpha
  win.focus()
  const at = await sendPrompt(id, 'Count from 1 to 1500, one number per line, no other text.')
  await waitStatus(id, 'working', 15000, at)
  // Claude streams the numbers in one burst at the end, so press 2 s into the turn, while the
  // status is still Working (Claude is thinking)
  await sleep(2000)
  r.statusBefore = lastStatus(id)?.status
  const cAt = now()
  key('C', ['control'])
  await sleep(2500)
  r.bytes = writesFor(id, cAt).map((w) => JSON.stringify(w.data))
  r.screenAfter = (await screen(id))
    .split('\n')
    .filter((l) => l.trim())
    .slice(-8)
  r.interrupted = /interrupted/i.test(await screen(id))
  r.reached1500 = /^\s*\S?\s*1500\s*$/m.test(await screen(id))
  r.timeline = timelineFor(id, at)
  r.shotAfter = await shoot('ctrl-c-interrupt')
  await sleep(3000)
}

/** Launch beta with Resume...: the plain-terminal session is listed. */
steps.resumeBeta = async (r) => {
  const id = await launch('beta', 'resume')
  S.beta = id
  r.id = id
  const listed = await waitFor(
    async () => /Resume session[\s\S]*ago/.test(await screen(id)),
    40000,
    300
  )
  // Claude lists sessions by a generated title, so check that one is listed, then open it
  r.pickerListsASession = !!listed
  r.screen = (await screen(id))
    .split('\n')
    .filter((l) => l.trim())
    .slice(0, 20)
  r.shot = await shoot('resume-beta-list')
  r.statusInPicker = { ipc: lastStatus(id)?.status ?? 'idle (initial)', dom: await domStatus(id) }
  // open the listed session so beta is a live Claude session for the split test
  key('Return')
  await sleep(1500)
  await settle(id, 2500, 30000)
  r.screenAfterPick = (await screen(id))
    .split('\n')
    .filter((l) => l.trim())
    .slice(-10)
  r.shotAfterPick = await shoot('resume-beta-opened')
  // the opened session is the plain-terminal one: its prompt and answer are shown
  r.plainSessionResumed = r.screenAfterPick.some((l) => l.includes('Reply with the single word OK'))
}

/** History direction 2: the app's alpha session is listed by `claude --resume` in a plain terminal. */
steps.historyResumePlain = async (r) => {
  const pty = require('node-pty')
  const id = 'plain-alpha-resume'
  const p = pty.spawn('pwsh.exe', ['-NoLogo', '-NoExit', '-Command', 'claude --resume'], {
    name: 'xterm-256color',
    cols: 120,
    rows: 32,
    cwd: dirs.alpha,
    env: sessionBaseEnv(process.env)
  })
  mirrorOp({ id, cols: 120, rows: 32 })
  p.onData((d) => {
    sessionData.set(id, (sessionData.get(id) ?? '') + d)
    mirrorOp({ id, d })
  })
  try {
    const listed = await waitFor(
      async () => /Resume session[\s\S]*ago/.test(await screen(id)),
      40000,
      300
    )
    r.pickerListsASession = !!listed
    await sleep(1500)
    // open the listed session: it must be the app's conversation
    p.write('\r')
    r.appSessionResumed = !!(await waitFor(
      async () => /Reply with exactly this line and nothing else/.test(await screen(id)),
      30000,
      300
    ))
    r.screenAfterPick = (await screen(id))
      .split('\n')
      .filter((l) => l.trim())
      .slice(0, 12)
    r.screen = (await screen(id))
      .split('\n')
      .filter((l) => l.trim())
      .slice(0, 16)
  } finally {
    await new Promise((res) =>
      execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => res())
    )
  }
  // transcript files for the temp dirs (read only)
  r.transcripts = {}
  for (const [k, d] of Object.entries(dirs)) {
    const t = transcriptsFor(d)
    r.transcripts[k] = t.files
    if (k === 'alpha' && t.dir) {
      const all = t.files.map((f) => fs.readFileSync(path.join(t.dir, f), 'utf8')).join('\n')
      r.alphaHookRecords = [...new Set(all.match(/"hookName":"[^"]+"/g) ?? [])]
      r.alphaSuperpowersContext = /You have superpowers/.test(all)
    }
  }
}

/** Split view: two sessions side by side, each fitted to its half, each takes input in turn. */
steps.split = async (r) => {
  const a = S.alpha
  const b = S.beta
  win.focus()
  await backToGrid()
  await pickTile(a)
  await click('[aria-label="Dock left"]')
  await sleep(1000)
  await pickTile(b)
  await sleep(800)
  r.panes = { left: await paneRect(a), right: await paneRect(b) }
  const lastResize = (id) => [...resizes].reverse().find((x) => x.id === id)
  r.ptySize = { left: lastResize(a), right: lastResize(b) }
  r.shot = await shoot('split-two-panes')
  // type into left (click it to make it active), then into right
  const typeInto = async (id, text) => {
    const pr = await paneRect(id)
    const x = Math.round(pr.screen.x + pr.screen.w / 2)
    const y = Math.round(pr.screen.y + pr.screen.h / 2)
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
    await sleep(500)
    const since = now()
    await typeText(text)
    await sleep(1200)
    return {
      writes: writesFor(id, since)
        .map((w) => w.data)
        .join(''),
      echoed: (await screen(id)).includes(text)
    }
  }
  r.left = await typeInto(a, 'leftpane')
  r.right = await typeInto(b, 'rightpane')
  r.crossTalk = writes.some(
    (w) =>
      (w.id === a && w.data.includes('rightpane')) || (w.id === b && w.data.includes('leftpane'))
  )
  r.shotTyped = await shoot('split-typed')
  key('C', ['control']) // clear right
  await sleep(3000)
  await typeInto(a, '')
  key('C', ['control']) // clear left
  await sleep(3000)
  await click('[aria-label="Full width"]')
  await sleep(1000)
}

/** Eight sessions: grid frame timing and keystroke echo latency in a focused pane. */
steps.eight = async (r) => {
  win.focus()
  const extra = []
  const count = async () => js(`document.querySelectorAll('.tile').length`)
  while ((await count()) < 8) {
    const id = await launch('alpha')
    extra.push(id)
    await sleep(2500)
  }
  S.extra = extra
  for (const id of extra) await settle(id, 2000, 40000)
  await backToGrid()
  r.tiles = await count()
  await sleep(1500)
  r.gridFrames = await js(`new Promise((res) => {
    const ts = []; const start = performance.now()
    const f = (t) => { ts.push(t); if (t - start < 3000) requestAnimationFrame(f); else {
      const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b)
      res({ frames: ts.length, p50: d[Math.floor(d.length * 0.5)], p95: d[Math.floor(d.length * 0.95)], max: d[d.length - 1] }) } }
    requestAnimationFrame(f)
  })`)
  r.shotGrid = await shoot('eight-sessions-grid')
  r.statuses = await js(
    `[...document.querySelectorAll('.tile .tile-label')].map((e) => e.textContent)`
  )
  // echo latency in one focused pane
  const id = extra[extra.length - 1]
  await pickTile(id)
  await settle(id, 1500, 20000)
  const lat = []
  // echo = the text typed so far is visible in the terminal (read from the mirror)
  const word = 'qzxlatencyprobe'
  for (let k = 0; k < word.length; k++) {
    const ch = word[k]
    const typed = word.slice(0, k + 1)
    const sent = Date.now()
    wc.sendInputEvent({ type: 'char', keyCode: ch })
    const w = await waitFor(
      () => writes.find((x) => x.id === id && x.t >= sent - t0 - 1 && x.data === ch),
      2000,
      2
    )
    const toPtyMs = w ? Date.now() - sent : null
    const e = k < 2 ? null : await waitFor(async () => (await screen(id)).includes(typed), 2000, 5)
    lat.push({ ch, toPtyMs, echoMs: e ? Date.now() - sent : null })
    await sleep(120)
  }
  r.latency = lat
  const echoes = lat.slice(2).map((l) => l.echoMs ?? 9999)
  r.echoMax = Math.max(...echoes)
  r.echoMedian = [...echoes].sort((a, b) => a - b)[Math.floor(echoes.length / 2)]
  r.shotTyped = await shoot('eight-typing')
  key('C', ['control'])
  await sleep(3000)
}

/** Reduced motion: emulate the media feature and check that a tile lands at once. */
steps.reducedMotion = async (r) => {
  const id = S.alpha
  if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  const sample = async () => {
    await backToGrid()
    await sleep(500)
    await js(
      `window.__samples = []; window.__t0 = performance.now(); (function s(){ const el = document.querySelector('.tile[data-session="${id}"]'); const b = el.getBoundingClientRect(); window.__samples.push([Math.round(performance.now() - window.__t0), Math.round(b.width)]); if (performance.now() - window.__t0 < 700) requestAnimationFrame(s) })()`
    )
    await click(`.tile[data-session="${id}"] .tile-hit`)
    await sleep(900)
    const s = await js('window.__samples')
    const final = s[s.length - 1][1]
    const firstChange = s.find((x) => x[1] !== s[0][1])
    const reached = s.find((x) => x[1] === final)
    return {
      startW: s[0][1],
      finalW: final,
      firstChangeMs: firstChange?.[0] ?? null,
      reachedFinalMs: reached?.[0] ?? null,
      distinctWidths: new Set(s.map((x) => x[1])).size
    }
  }
  r.normal = await sample()
  await wc.debugger.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
  })
  r.matches = await js(`matchMedia('(prefers-reduced-motion: reduce)').matches`)
  r.reduced = await sample()
  await wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] })
}

/** Closing one idle session from its tile ends its shell and Claude. */
steps.closeOne = async (r) => {
  const id = S.extra?.[0]
  if (!id) throw new Error('no extra session to close')
  await backToGrid()
  // each session's shell is the pwsh started with the app's generated hook settings
  const shells = (mine) =>
    mine.filter((p) => /claude-hooks\.json/.test(p.cmd ?? '') && /pwsh|powershell/i.test(p.name))
  const before = await trackProcesses()
  const shellsBefore = shells(before.mine)
  r.sessionShellsBefore = shellsBefore.length
  await click(`.tile[data-session="${id}"] .tile-close`)
  await sleep(3000)
  const after = await trackProcesses()
  const aliveKeys = new Set(after.snap.procs.map(keyOf))
  const gone = shellsBefore.filter((p) => !aliveKeys.has(keyOf(p)))
  r.sessionShellsAfter = shells(after.mine).length
  r.closedShells = gone.map((p) => p.pid)
  // everything that ran under the closed session's shell must be gone too
  const subtree = gone.flatMap((g) => descendants(before.snap, g.pid, []))
  r.closedSubtree = subtree.map((p) => `${p.name}:${p.pid}`)
  r.closedSubtreeAlive = subtree
    .filter((p) => aliveKeys.has(keyOf(p)))
    .map((p) => `${p.name}:${p.pid}`)
  r.tilesAfter = await js(`document.querySelectorAll('.tile').length`)
}

/**
 * The strip under a focused session: every session keeps its slot whichever one is viewed, the
 * viewed one's slot is a marker without a close button, and a close can be undone from the
 * notice. Sends no prompt (the sessions sit at their first screen). Run with --steps=strip.
 */
steps.strip = async (r) => {
  const ids = []
  for (let i = 0; i < 3; i++) {
    ids.push(await launch('alpha'))
    await sleep(1500)
  }
  const [first, second, third] = ids
  /** Where each session's strip slot is: its strip tile, or its marker while it is viewed. */
  const slots = () =>
    js(`(() => {
      const out = {}
      for (const el of document.querySelectorAll('.tile.role-strip')) out[el.dataset.session] = Math.round(el.getBoundingClientRect().x)
      for (const el of document.querySelectorAll('.viewing-tile')) out[el.dataset.viewing] = Math.round(el.getBoundingClientRect().x)
      return out
    })()`)
  const viewed = () =>
    js(`[...document.querySelectorAll('.viewing-tile')].map((el) => el.dataset.viewing)`)

  r.viewedAfterLaunch = await viewed()
  r.slotsViewingThird = await slots()
  r.shotThird = await shoot('strip-viewing-third')
  await pickTile(first)
  r.viewedAfterPick = await viewed()
  r.slotsViewingFirst = await slots()
  r.markerLabel = await js(`document.querySelector('.viewing-tile .viewing-label')?.textContent`)
  r.markerHasClose = await js(`!!document.querySelector('.viewing-tile .tile-close')`)
  r.shotFirst = await shoot('strip-viewing-first')
  const same = (a, b) => ids.every((id) => typeof a[id] === 'number' && a[id] === b[id])
  if (r.viewedAfterLaunch.join() !== third || r.viewedAfterPick.join() !== first)
    throw new Error('the viewed session is not the one marked in the strip')
  if (!same(r.slotsViewingThird, r.slotsViewingFirst))
    throw new Error('strip slots moved when another session was picked')
  if (r.markerHasClose) throw new Error('the viewed slot has a close button')

  // close the middle one from the strip, then undo
  await click(`.tile[data-session="${second}"] .tile-close`)
  await sleep(600)
  r.noticeText = await js(`document.querySelector('.undo-close .undo-text')?.textContent ?? null`)
  r.tilesAfterClose = await js(`document.querySelectorAll('.tile').length`)
  r.shotClosed = await shoot('strip-closed-notice')
  if (!r.noticeText || r.tilesAfterClose !== 2) throw new Error('no undo notice after a close')
  await click('.undo-close .undo-action')
  const back = await waitFor(
    async () => (await js(`document.querySelectorAll('.tile').length`)) === 3,
    15000
  )
  if (!back) throw new Error('the closed session did not come back')
  await sleep(1200)
  r.noticeAfterReopen = await js(`!!document.querySelector('.undo-close')`)
  r.slotsAfterReopen = await slots()
  const reopened = Object.keys(r.slotsAfterReopen).find((id) => !ids.includes(id))
  r.reopenedAt = r.slotsAfterReopen[reopened]
  r.shotReopened = await shoot('strip-reopened')
  if (r.reopenedAt !== r.slotsViewingFirst[second])
    throw new Error('the reopened session is not back in its place')
  if (r.noticeAfterReopen) throw new Error('the undo notice stayed after the reopen')

  // split: the header names the active session above its own pane
  await click('[aria-label="Dock left"]')
  await sleep(800)
  await pickTile(third)
  const header = () =>
    js(`(() => {
      const x = (el) => (el ? Math.round(el.getBoundingClientRect().x) : null)
      const pane = (id) => document.querySelector('.tile.role-pane[data-session="' + id + '"]')
      return {
        nameX: x(document.querySelector('.focus-name')),
        closeX: x(document.querySelector('.header-close')),
        leftX: x(pane(${JSON.stringify(first)})),
        rightX: x(pane(${JSON.stringify(third)})),
        labels: [...document.querySelectorAll('.viewing-label')].map((el) => el.textContent)
      }
    })()`)
  r.headerRightActive = await header()
  r.shotSplitRight = await shoot('split-right-active')
  await click(`.viewing-tile[data-viewing="${first}"] .tile-hit`)
  await sleep(600)
  r.headerLeftActive = await header()
  r.shotSplitLeft = await shoot('split-left-active')
  const over = (h, side) =>
    side === 'right'
      ? h.nameX >= h.rightX && h.closeX >= h.rightX
      : h.nameX < h.rightX && h.closeX < h.rightX
  if (!over(r.headerRightActive, 'right') || !over(r.headerLeftActive, 'left'))
    throw new Error('the header is not above the active pane')
}

// ---------------------------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------------------------
const ORDER = [
  'smoke',
  'historyPlain',
  'launchAlpha',
  'transcript',
  'inputs',
  'links',
  'promptOk',
  'permission',
  'escape',
  'ctrlcInterrupt',
  'resumeBeta',
  'historyResumePlain',
  'split',
  'eight',
  'reducedMotion',
  'closeOne',
  'strip'
]
// Run only when named in --steps: the full run already checks history through historyResumePlain.
const OPTIONAL = ['smoke', 'transcript', 'strip']
const wanted = smoke
  ? ['smoke']
  : argSteps
    ? argSteps.slice('--steps='.length).split(',')
    : ORDER.filter((n) => !OPTIONAL.includes(n))

async function main() {
  results.settingsBefore = hashFiles(SETTINGS_FILES)
  const base = await snapshot()
  const baselineShellKeys = base.procs.filter((p) => SHELL_NAMES.test(p.name)).map(keyOf)
  results.baselineShellCount = baselineShellKeys.length
  require(path.join(root, 'out/main/index.js'))
  await app.whenReady()
  // Only the inputs step uses the clipboard. Then save the user's clipboard text first (and to
  // disk, so a crashed run can be restored by the next).
  const usesClipboard = wanted.includes('inputs')
  const backup = path.join(outDir, 'clipboard-backup.txt')
  let clipText = ''
  if (usesClipboard) {
    if (fs.existsSync(backup)) {
      await clipboard.writeText(fs.readFileSync(backup, 'utf8'))
      note('restored clipboard text left by a previous crashed run')
    }
    clipText = await clipboard.readText()
    fs.writeFileSync(backup, clipText)
    results.clipboardTextLengthAtStart = clipText.length
  }
  const tracker = setInterval(() => void trackProcesses().catch(() => {}), 4000)

  try {
    await startMirror()
    await waitFor(() => win, 15000)
    await waitFor(
      async () => await js(`!!document.querySelector('.plus-button')`).catch(() => false),
      15000
    )
    await sleep(800)
    await shoot('empty-grid')

    for (const name of ORDER) {
      if (!wanted.includes(name)) continue
      const r = (results.steps[name] = { startedAt: now() })
      console.log(`--- ${name}`)
      try {
        await steps[name](r)
        r.ok = true
      } catch (e) {
        r.ok = false
        r.error = String(e?.stack ?? e)
        console.error(`${name} failed:`, e)
        try {
          r.failShot = await shoot(`${name}-failed`)
        } catch {
          // window gone
        }
        if (/budget|prompts disabled/.test(String(e))) note(`stopping prompt steps: ${e.message}`)
      }
      await trackProcesses().catch(() => {})
      saveResults()
    }
  } finally {
    clearInterval(tracker)
    await trackProcesses().catch(() => {})
    results.timeline = timeline
    results.opened = opened
    results.resizes = resizes
    results.writesCount = writes.length
    results.prompts = promptLog
    results.trackedProcesses = [...tracked.values()]
    if (usesClipboard) {
      await clipboard.writeText(clipText)
      results.clipboardRestored = (await clipboard.readText()) === clipText
      if (results.clipboardRestored) fs.rmSync(backup, { force: true })
    }
    saveResults()

    const statePath = path.join(outDir, 'exit-state.json')
    fs.writeFileSync(
      statePath,
      JSON.stringify({
        appPid: process.pid,
        tracked: [...tracked.values()],
        baselineShellKeys,
        hashesBefore: results.settingsBefore,
        tempRoot
      })
    )
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    spawn(process.execPath, [fileURLToPath(import.meta.url), '--after-exit', statePath], {
      detached: true,
      stdio: 'ignore',
      env,
      windowsHide: true
    }).unref()

    try {
      if (wc?.debugger.isAttached()) wc.debugger.detach()
    } catch {
      // ignore
    }
    mirror?.destroy()
    // The user's path: close the window -> window-all-closed -> app.quit -> before-quit closes all
    // sessions. A busy session would raise the quit confirmation, which automation cannot answer,
    // so then quit through app.quit() (the same before-quit shutdown, without the dialog).
    const busy = [...new Set(timeline.map((e) => e.id))].some((id) => {
      const l = lastStatus(id)
      return l && !l.ended && (l.status === 'working' || l.status === 'waiting')
    })
    results.quitPath = busy ? 'app.quit (a session was busy)' : 'window close'
    saveResults()
    // A failed step must show in the exit code: the app would otherwise quit with 0.
    const failedSteps = Object.entries(results.steps)
      .filter(([, r]) => r.ok === false)
      .map(([name]) => name)
    if (failedSteps.length > 0)
      app.once('will-quit', (e) => {
        e.preventDefault()
        console.error(`failed steps: ${failedSteps.join(', ')}`)
        app.exit(1)
      })
    if (win && !win.isDestroyed() && !busy) win.close()
    else app.quit()
    setTimeout(() => {
      console.error('app did not quit within 30 s')
      app.exit(3)
    }, 30000).unref()
  }
}

main().catch((e) => {
  console.error(e)
  app.exit(1)
})
setTimeout(
  () => {
    console.error('e2e timed out')
    app.exit(2)
  },
  30 * 60 * 1000
).unref()
