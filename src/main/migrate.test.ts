import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migrateUserData } from './migrate'

let base: string
let oldDir: string
let newDir: string

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'am-migrate-'))
  oldDir = path.join(base, 'agent-manager')
  newDir = path.join(base, 'neely')
  fs.mkdirSync(oldDir)
})
afterEach(() => fs.rmSync(base, { recursive: true, force: true }))

describe('migrateUserData', () => {
  it('copies the config and the session list into a new data folder, and keeps the old ones', () => {
    fs.writeFileSync(path.join(oldDir, 'config.json'), '{"directories":[]}')
    fs.writeFileSync(path.join(oldDir, 'sessions.json'), '{"sessions":[]}')
    fs.writeFileSync(path.join(oldDir, 'claude-hooks.json'), '{}')
    expect(migrateUserData(oldDir, newDir)).toEqual(['config.json', 'sessions.json'])
    expect(fs.readFileSync(path.join(newDir, 'config.json'), 'utf8')).toBe('{"directories":[]}')
    expect(fs.existsSync(path.join(newDir, 'claude-hooks.json'))).toBe(false)
    expect(fs.existsSync(path.join(oldDir, 'config.json'))).toBe(true)
  })

  it('does nothing once the new folder has a config', () => {
    fs.writeFileSync(path.join(oldDir, 'config.json'), 'old')
    fs.writeFileSync(path.join(oldDir, 'sessions.json'), 'old')
    fs.mkdirSync(newDir)
    fs.writeFileSync(path.join(newDir, 'config.json'), 'new')
    expect(migrateUserData(oldDir, newDir)).toEqual([])
    expect(fs.readFileSync(path.join(newDir, 'config.json'), 'utf8')).toBe('new')
    expect(fs.existsSync(path.join(newDir, 'sessions.json'))).toBe(false)
  })

  it('does nothing when there is no old folder, or it is the same folder', () => {
    expect(migrateUserData(path.join(base, 'missing'), newDir)).toEqual([])
    fs.writeFileSync(path.join(oldDir, 'config.json'), 'x')
    expect(migrateUserData(oldDir, oldDir)).toEqual([])
  })
})
