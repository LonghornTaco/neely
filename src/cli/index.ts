/**
 * The `neely` command. It runs on the app's own executable in Node mode (ELECTRON_RUN_AS_NODE,
 * set by the neely / neely.cmd script next to this file), so it needs no Node of its own.
 */
import { spawn } from 'child_process'
import fs from 'fs'
import http from 'http'
import { homedir } from 'os'
import path from 'path'
import { APP_NAME } from '@shared/appName'
import {
  CLI_ROUTES,
  CLI_TOKEN_HEADER,
  cliStateFile,
  formatStatus,
  isCliState,
  openArg,
  type CliSession,
  type CliState
} from '../main/cliProtocol'
import { parseArgs, USAGE } from './args'

declare const __APP_VERSION__: string

const NOT_RUNNING = 'the app is not running.'

function fail(message: string): never {
  process.stderr.write(`${APP_NAME}: ${message}\n`)
  process.exit(1)
}

/**
 * Starts the app with these arguments, detached from this terminal. If it is running already,
 * the new copy hands them to it and quits. From a development build (the bare Electron
 * executable) the app is the repository this file was built into.
 */
function startApp(args: string[]): void {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const exe = process.execPath
  const dev = /^electron(\.exe)?$/i.test(path.basename(exe))
  const child = spawn(exe, dev ? [path.resolve(__dirname, '..', '..'), ...args] : args, {
    detached: true,
    stdio: 'ignore',
    env
  })
  child.unref()
}

function readState(): CliState | null {
  try {
    const v: unknown = JSON.parse(
      fs.readFileSync(cliStateFile(process.platform, process.env, homedir()), 'utf8')
    )
    return isCliState(v) ? v : null
  } catch {
    return null
  }
}

/** Asks the running app; null when it is not running (no state file, or nothing listening). */
function ask(route: string, body: unknown): Promise<{ status: number; value: unknown } | null> {
  const state = readState()
  if (!state) return Promise.resolve(null)
  const data = JSON.stringify(body)
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: state.port,
        method: 'POST',
        path: route,
        timeout: 5000,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          [CLI_TOKEN_HEADER]: state.token
        }
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (c: string) => (text += c))
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, value: JSON.parse(text) })
          } catch {
            resolve({ status: res.statusCode ?? 0, value: null })
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('timed out')))
    req.on('error', () => resolve(null))
    req.end(data)
  })
}

function errorOf(value: unknown): string {
  const e = (value as { error?: unknown } | null)?.error
  return typeof e === 'string' ? e : 'unexpected answer'
}

async function main(): Promise<void> {
  const cmd = parseArgs(process.argv.slice(2))
  switch (cmd.kind) {
    case 'help':
      process.stdout.write(`${USAGE}\n`)
      return
    case 'version':
      process.stdout.write(`${APP_NAME} ${__APP_VERSION__}\n`)
      return
    case 'error':
      fail(`${cmd.message}\nRun "${APP_NAME} --help" for usage.`)
      break
    case 'open': {
      if (cmd.folder === undefined) {
        startApp([])
        return
      }
      const folder = path.resolve(cmd.folder)
      let isDir = false
      try {
        isDir = fs.statSync(folder).isDirectory()
      } catch {
        // reported below
      }
      if (!isDir) fail(`${folder} is not a folder.`)
      startApp([
        openArg({ path: folder, mode: cmd.mode, ...(cmd.agent ? { agent: cmd.agent } : {}) })
      ])
      return
    }
    case 'status': {
      const r = await ask(CLI_ROUTES.status, {})
      if (!r) fail(NOT_RUNNING)
      if (r.status !== 200) fail(errorOf(r.value))
      const sessions = (r.value as { sessions?: CliSession[] }).sessions ?? []
      process.stdout.write(
        `${cmd.json ? JSON.stringify(sessions, null, 2) : formatStatus(sessions)}\n`
      )
      return
    }
    case 'focus': {
      const r = await ask(CLI_ROUTES.focus, { which: cmd.which })
      if (!r) fail(NOT_RUNNING)
      if (r.status !== 200) fail(errorOf(r.value))
      return
    }
  }
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)))
