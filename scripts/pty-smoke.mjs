import { createRequire } from 'node:module'
import { app } from 'electron'

const require = createRequire(import.meta.url)
const pty = require('node-pty')

app.whenReady().then(() => {
  let out = ''
  const p = pty.spawn('powershell.exe', ['-NoLogo', '-Command', 'echo pty-ok'], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: process.cwd(),
    env: process.env
  })
  p.onData((d) => {
    out += d
  })
  p.onExit(() => {
    console.log(out)
    console.log(out.includes('pty-ok') ? 'SMOKE PASS' : 'SMOKE FAIL')
    app.exit(out.includes('pty-ok') ? 0 : 1)
  })
  setTimeout(() => app.exit(2), 15000)
})
