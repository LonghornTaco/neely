import { DEFAULT_SETTINGS } from '@shared/settings'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  loadDirs,
  loadSavedSessions,
  loadSettings,
  saveDirs,
  saveSavedSessions,
  saveSettings
} from './config'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-config-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

const file = (): string => path.join(dir, 'config.json')
const a = { id: 'a', name: 'Alpha', path: 'C:\\alpha' }
const b = { id: 'b', name: 'Beta', path: 'C:\\beta' }
const on = { ...DEFAULT_SETTINGS, restoreSessions: true }

describe('config', () => {
  it('returns [] when the file is missing', () => {
    expect(loadDirs(dir)).toEqual([])
  })

  it('throws on a read error other than a missing file, and leaves the file alone', () => {
    fs.mkdirSync(file()) // a directory where the file should be: EISDIR, not ENOENT
    expect(() => loadDirs(dir)).toThrow()
    expect(fs.statSync(file()).isDirectory()).toBe(true)
    expect(fs.existsSync(file() + '.bad')).toBe(false)
  })

  it('round-trips saved entries', () => {
    saveDirs(dir, [a, b])
    expect(loadDirs(dir)).toEqual([a, b])
    expect(JSON.parse(fs.readFileSync(file(), 'utf8')).version).toBe(1)
  })

  it('creates the config dir if missing', () => {
    const nested = path.join(dir, 'x', 'y')
    saveDirs(nested, [a])
    expect(loadDirs(nested)).toEqual([a])
  })

  it('renames a corrupt file to config.json.bad and returns []', () => {
    fs.writeFileSync(file(), '{not json')
    expect(loadDirs(dir)).toEqual([])
    expect(fs.existsSync(file())).toBe(false)
    expect(fs.readFileSync(file() + '.bad', 'utf8')).toBe('{not json')
  })

  it('overwrites an existing config.json.bad', () => {
    fs.writeFileSync(file() + '.bad', 'old')
    fs.writeFileSync(file(), '{not json')
    expect(loadDirs(dir)).toEqual([])
    expect(fs.readFileSync(file() + '.bad', 'utf8')).toBe('{not json')
  })

  it('treats valid JSON of the wrong shape as corrupt', () => {
    fs.writeFileSync(file(), '{"directories": 5}')
    expect(loadDirs(dir)).toEqual([])
    expect(fs.existsSync(file() + '.bad')).toBe(true)
  })

  it('drops entries missing id, name or path, keeps the valid ones', () => {
    const raw = { version: 1, directories: [a, { name: 'x', path: 'p' }, { id: 'i', path: 'p' }, { id: 'i', name: 'n' }, { id: '', name: 'n', path: 'p' }, null, 3, b] }
    fs.writeFileSync(file(), JSON.stringify(raw))
    expect(loadDirs(dir)).toEqual([a, b])
  })

  it('saveDirs writes atomically: replaces an existing file and leaves no temp files', () => {
    saveDirs(dir, [a])
    saveDirs(dir, [b])
    expect(loadDirs(dir)).toEqual([b])
    expect(fs.readdirSync(dir)).toEqual(['config.json'])
  })

  it('settings default to off and are kept when the directory list is saved', () => {
    expect(loadSettings(dir)).toEqual(DEFAULT_SETTINGS)
    saveSettings(dir, on)
    expect(loadDirs(dir)).toEqual([])
    saveDirs(dir, [a])
    expect(loadSettings(dir)).toEqual(on)
  })

  it('saving settings keeps the directory list, and bad settings fall back to defaults', () => {
    saveDirs(dir, [a, b])
    saveSettings(dir, on)
    expect(loadDirs(dir)).toEqual([a, b])
    fs.writeFileSync(file(), JSON.stringify({ version: 1, directories: [a], settings: 'yes' }))
    expect(loadSettings(dir)).toEqual(DEFAULT_SETTINGS)
    expect(loadDirs(dir)).toEqual([a])
  })

  it('does not write settings over a config file it cannot read', () => {
    fs.mkdirSync(file())
    expect(() => saveSettings(dir, on)).toThrow()
    expect(fs.statSync(file()).isDirectory()).toBe(true)
  })

  it('saved sessions round-trip, drop bad entries, and are empty when missing or corrupt', () => {
    expect(loadSavedSessions(dir)).toEqual([])
    const id = '5c991203-bf36-446f-8051-5245bb9d2662'
    saveSavedSessions(dir, [
      { dirName: 'Alpha', dirPath: 'C:\\alpha', conversationId: id },
      { dirName: 'Beta', dirPath: 'C:\\beta' }
    ])
    expect(loadSavedSessions(dir)).toEqual([
      { dirName: 'Alpha', dirPath: 'C:\\alpha', conversationId: id },
      { dirName: 'Beta', dirPath: 'C:\\beta' }
    ])
    const sessions = path.join(dir, 'sessions.json')
    fs.writeFileSync(
      sessions,
      JSON.stringify({
        sessions: [{ dirName: 'A', dirPath: 'C:\\a', conversationId: 'x; rm' }, { dirName: 'B' }, 7]
      })
    )
    expect(loadSavedSessions(dir)).toEqual([{ dirName: 'A', dirPath: 'C:\\a' }])
    fs.writeFileSync(sessions, '{nope')
    expect(loadSavedSessions(dir)).toEqual([])
  })
})
