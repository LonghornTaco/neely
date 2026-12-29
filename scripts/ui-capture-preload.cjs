// Stub preload for scripts/ui-capture.mjs: a fake window.am with 8 sessions and canned output.
const { contextBridge } = require('electron')

const now = Date.now()
const kid = (id, type, description, status, age, took) => ({
  id,
  type,
  description,
  status,
  startedAt: now - age,
  ...(status === 'finished' ? { endedAt: now - age + took } : {})
})
// subagents by session index: three (one finished), none, one running, two finished
const SUBAGENTS = {
  0: [
    kid('k1', 'Explore', 'Find every order lookup by customer', 'finished', 4 * 60e3, 48e3),
    kid('k2', 'test-runner', 'Run the order service tests', 'working', 61e3),
    kid('k3', 'code-reviewer', 'Review the migration diff', 'working', 22e3)
  ],
  2: [
    kid('k4', 'Plan', 'Design the staging queue layout', 'working', 40e3),
    // a command left running in the background is listed with the subagents
    { ...kid('bshell001', 'shell', 'Run every check file', 'working', 30e3), kind: 'shell' }
  ],
  3: [
    kid('k5', 'Explore', 'List pages that mention v2', 'finished', 9 * 60e3, 60e3),
    kid('k6', 'general-purpose', 'Rewrite the install guide', 'finished', 8 * 60e3, 3 * 60e3)
  ]
}
const KID_TRANSCRIPT = [
  { kind: 'task', text: 'Run the order service tests and report which ones fail and why.' },
  { kind: 'read', text: 'src/orders/OrderRepository.ts' },
  { kind: 'search', text: '"findByCustomer" in src/' },
  { kind: 'bash', text: 'npm test -- orders' },
  { kind: 'out', text: 'Tests: 41 passed, 2 failed, 96 total\n(12 more lines)' },
  { kind: 'note', text: 'Two failures are in the pagination path, not the index change.' },
  { kind: 'edit', text: 'src/orders/pagination.test.ts' },
  { kind: 'tool', text: 'WebFetch: https://example.com/docs/pagination' }
]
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
  agentId: ['claude', 'codex', 'copilot', 'cursor', 'grok', 'hermes'][i % 6],
  agentLabel: ['Claude Code', 'Codex', 'Copilot', 'Cursor', 'Grok', 'Hermes'][i % 6],
  status,
  statusSince: now - age,
  ended: i === 7,
  // context meter samples: low, mid, amber, red, and none yet
  context: [
    { tokens: 41000, model: 'claude-sonnet-5-5' },
    { tokens: 477703, model: 'claude-fable-5-2' },
    { tokens: 158000, model: 'claude-sonnet-5-5' },
    { tokens: 930000, model: 'claude-fable-5-2' },
    undefined,
    { tokens: 12000, model: 'claude-fable-5-2' },
    { tokens: 96000, model: 'claude-opus-5-5' },
    undefined
  ][i],
  subagents: SUBAGENTS[i],
  git: [
    { branch: 'feat/order-index', detached: false, changes: 3, ahead: 2, behind: 0 },
    {
      branch: 'fix/cart-drawer-keyboard-accessibility',
      detached: false,
      changes: 7,
      ahead: 1,
      behind: 4
    },
    { branch: 'main', detached: false, changes: 0, ahead: 0, behind: 0 },
    { branch: 'docs/install-v3', detached: false, changes: 0, ahead: 3, behind: 0 },
    { branch: 'feat/profile-client', detached: false, changes: 12, ahead: 0, behind: 0 },
    { branch: 'main', detached: false, changes: 1, ahead: 0, behind: 2 },
    { branch: 'a1b2c3d', detached: true, changes: 0, ahead: 0, behind: 0 },
    null
  ][i]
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
let confirmListener = null
const confirmAnswers = []
let updateListener = null
let updateView = { supported: true, state: { kind: 'idle' }, result: null }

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
  setOrder: () => {},
  readClipboardText: async () => '',
  pathForFile: () => '',
  openExternal: () => {},
  subagentTranscript: async () => ({ entries: KID_TRANSCRIPT, context: null }),
  restoreSessions: async () => ({ sessions: [], skipped: [] }),
  installedAgents: async () => ['claude', 'codex'],
  getSettings: async () => ({
    restoreSessions: false,
    notifyNeedsInput: true,
    notifyFinished: true,
    notifySound: true,
    closeToTray: true,
    warnBeforeClose: true,
    autoUpdate: true,
    terminalFontSize: 13
  }),
  onReveal: () => () => {},
  saveSettings: async (s) => s,
  onData: (cb) => {
    dataCbs.push(cb)
    return () => {
      dataCbs = dataCbs.filter((x) => x !== cb)
    }
  },
  getUsage: async () => ({
    fiveHour: { percent: 38, resetsAt: Date.now() + 2.4 * 3600_000 },
    sevenDay: { percent: 81, resetsAt: Date.now() + 52 * 3600_000 }
  }),
  onUsage: () => () => {},
  onUpdated: () => () => {},
  onRemoved: () => () => {},
  onConfirm: (cb) => {
    confirmListener = cb
    return () => {}
  },
  answerConfirm: (id, ok) => {
    confirmAnswers.push({ id, ok })
  },
  reopen: async () => ({ ok: false, error: 'not in the capture' }),
  onShutdown: () => () => {},
  onCliOpen: () => () => {},
  takeOpens: async () => [],
  getUpdate: async () => updateView,
  onUpdate: (cb) => {
    updateListener = cb
    return () => {}
  },
  onShowUpdates: () => () => {},
  checkUpdate: () => {},
  restartToUpdate: () => {},
  // capture-only helpers: raise a confirm dialog and read back the answers
  __ask: (req) => confirmListener && confirmListener(req),
  __answers: () => confirmAnswers.slice(),
  // capture-only helper: show an update state (UpdateView) as main would push it
  __setUpdate: (view) => {
    updateView = view
    if (updateListener) updateListener(view)
  }
}

contextBridge.exposeInMainWorld('am', am)
