// Stub preload for scripts/ui-capture.mjs: a fake window.am with 8 sessions and canned output.
const { contextBridge } = require('electron')

const now = Date.now()
const SESSIONS = [
  ['checkout-api', 'waiting', 2 * 60e3],
  ['web-storefront', 'working', 14e3],
  ['infra-terraform', 'working', 61e3],
  ['docs-site', 'finished', 5 * 60e3],
  ['mobile-app', 'waiting', 8 * 60e3],
  ['agent-manager', 'idle', 32e3],
  ['data-pipeline', 'finished', 21 * 60e3],
  ['design-tokens', 'idle', 3600e3]
].map(([name, status, age], i) => ({
  id: `s${i + 1}`,
  dirName: name,
  dirPath: `C:\\projects\\${name}`,
  agentId: 'claude',
  agentLabel: 'Claude Code',
  status,
  statusSince: now - age,
  ended: i === 7
}))

const ESC = '\x1b['
const dim = (s) => `${ESC}2m${s}${ESC}0m`
const green = (s) => `${ESC}32m${s}${ESC}0m`
const yellow = (s) => `${ESC}33m${s}${ESC}0m`
const cyan = (s) => `${ESC}36m${s}${ESC}0m`
const bold = (s) => `${ESC}1m${s}${ESC}0m`

function transcript(s, i) {
  const lines = [
    `PS C:\\projects\\${s.dirName}> claude`,
    '',
    `${ESC}38;5;209m*${ESC}0m Welcome to ${bold('Claude Code')}!`,
    dim('  /help for help, /status for your current setup'),
    dim(`  cwd: C:\\projects\\${s.dirName}`),
    ''
  ]
  for (let n = 0; n < 30 + i * 2; n++) {
    const k = n % 6
    if (k === 0)
      lines.push(`${cyan('>')} step ${n}: look at how ${s.dirName} handles request ${n * 7 + i}`)
    else if (k === 1)
      lines.push(`  ${green('Read')}   src/module${n}/index.ts ${dim(`(${40 + n} lines)`)}`)
    else if (k === 2)
      lines.push(`  ${green('Search')} "handler" in src/ ${dim(`(${n + 3} matches)`)}`)
    else if (k === 3)
      lines.push(
        `  ${yellow('Edit')}   src/module${n}/handler.ts ${green(`+${n + 4}`)} ${ESC}31m-${n % 5}${ESC}0m`
      )
    else if (k === 4) lines.push(dim(`  ${'-'.repeat(20 + ((n * 13) % 50))}`))
    else lines.push(`  Ran ${n * 3} tests: ${green(`${n * 3} passed`)}`)
  }
  const last = {
    waiting: yellow('  Run migration 0042_add_orders_customer_idx against dev?  [y] yes  [n] no'),
    working: cyan('  Running tests (41/96) ...'),
    finished: green('  Done. 6 files changed.'),
    idle: dim('  Waiting for a prompt.')
  }[s.status]
  lines.push(
    '',
    last,
    '',
    dim('-'.repeat(100)),
    `${bold('>')} `,
    dim('-'.repeat(100)),
    dim('  ? for shortcuts')
  )
  return lines.join('\r\n')
}

const DIRS = SESSIONS.slice(0, 3).map((s) => ({ id: s.id, name: s.dirName, path: s.dirPath }))

let dataCbs = []
const am = {
  listDirs: async () => DIRS,
  saveDirs: async () => {},
  pickFolder: async () => null,
  listSessions: async () => {
    setTimeout(
      () => SESSIONS.forEach((s, i) => dataCbs.forEach((cb) => cb(s.id, transcript(s, i)))),
      300
    )
    return SESSIONS
  },
  launch: async (dirId) => {
    const dir = DIRS.find((d) => d.id === dirId)
    return { ok: false, error: `Directory does not exist: ${dir ? dir.path : dirId}` }
  },
  write: () => {},
  resize: () => {},
  close: async () => true,
  notifyFocused: () => {},
  readClipboardText: async () => '',
  pathForFile: () => '',
  openExternal: () => {},
  onData: (cb) => {
    dataCbs.push(cb)
    return () => {
      dataCbs = dataCbs.filter((x) => x !== cb)
    }
  },
  onUpdated: () => () => {},
  onRemoved: () => () => {}
}

contextBridge.exposeInMainWorld('am', am)
