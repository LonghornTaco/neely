import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  MAX_TERMINAL_FONT_SIZE,
  MIN_TERMINAL_FONT_SIZE,
  clampTerminalFontSize,
  conversationIdOf,
  isConversationId,
  normalizeSavedSessions,
  normalizeSettings
} from './settings'

const id = '5c991203-bf36-446f-8051-5245bb9d2662'

describe('normalizeSettings', () => {
  it('falls back to defaults for anything that is not a known, well-typed option', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS).toMatchObject({ restoreSessions: false, notifyNeedsInput: true })
    expect(normalizeSettings({ restoreSessions: 'yes', notifySound: 0, other: 1 })).toEqual(
      DEFAULT_SETTINGS
    )
    expect(normalizeSettings({ restoreSessions: true, notifyFinished: false })).toEqual({
      ...DEFAULT_SETTINGS,
      restoreSessions: true,
      notifyFinished: false
    })
  })
})

describe('terminal font size', () => {
  it('defaults to 13 px', () => {
    expect(DEFAULT_SETTINGS.terminalFontSize).toBe(13)
    expect(normalizeSettings({}).terminalFontSize).toBe(13)
  })

  it('keeps a size in range', () => {
    expect(normalizeSettings({ terminalFontSize: 16 }).terminalFontSize).toBe(16)
  })

  it('pulls a size out of range back to the nearest allowed one, in whole pixels', () => {
    expect(clampTerminalFontSize(MIN_TERMINAL_FONT_SIZE - 1)).toBe(MIN_TERMINAL_FONT_SIZE)
    expect(clampTerminalFontSize(MAX_TERMINAL_FONT_SIZE + 1)).toBe(MAX_TERMINAL_FONT_SIZE)
    expect(clampTerminalFontSize(14.6)).toBe(15)
    expect(normalizeSettings({ terminalFontSize: 400 }).terminalFontSize).toBe(
      MAX_TERMINAL_FONT_SIZE
    )
  })

  it('falls back to the default for anything that is not a number', () => {
    for (const bad of ['16', true, null, NaN, Infinity])
      expect(normalizeSettings({ terminalFontSize: bad }).terminalFontSize).toBe(13)
  })

  it('does not take a number for a switch, or a switch for the size', () => {
    expect(normalizeSettings({ notifySound: 16, terminalFontSize: false })).toEqual(
      DEFAULT_SETTINGS
    )
  })
})

describe('conversation ids', () => {
  it('accepts only the UUID form', () => {
    expect(isConversationId(id)).toBe(true)
    expect(isConversationId(`${id}'; calc`)).toBe(false)
    expect(isConversationId('latest')).toBe(false)
    expect(isConversationId(undefined)).toBe(false)
  })

  it('reads the id from a transcript path', () => {
    expect(conversationIdOf(`C:\\Users\\x\\.claude\\projects\\p\\${id}.jsonl`)).toBe(id)
    expect(conversationIdOf(`/home/x/.claude/projects/p/${id}.jsonl`)).toBe(id)
    expect(conversationIdOf(`C:\\p\\${id}.txt`)).toBeUndefined()
    expect(conversationIdOf('C:\\p\\notes.jsonl')).toBeUndefined()
  })

  it('reads the id at the end of a Codex rollout file name', () => {
    const rollout = `C:\\Users\\x\\.codex\\sessions\\2026\\12\\01\\rollout-2026-12-01T21-23-02-${id}.jsonl`
    expect(conversationIdOf(rollout)).toBe(id)
    expect(conversationIdOf(`C:\\p\\other-${id}.jsonl`)).toBeUndefined()
  })
})

describe('normalizeSavedSessions', () => {
  it('keeps well-formed entries and drops a bad conversation id', () => {
    expect(
      normalizeSavedSessions([
        { dirName: 'A', dirPath: 'C:\\a', conversationId: id, extra: 1 },
        { dirName: 'B', dirPath: 'C:\\b', conversationId: 'nope', agent: 'codex' },
        { dirName: 'D', dirPath: 'C:\\d', agent: 'other' },
        { dirName: '', dirPath: 'C:\\c' },
        null
      ])
    ).toEqual([
      { dirName: 'A', dirPath: 'C:\\a', conversationId: id },
      { dirName: 'B', dirPath: 'C:\\b', agent: 'codex' },
      { dirName: 'D', dirPath: 'C:\\d' }
    ])
    expect(normalizeSavedSessions('x')).toEqual([])
  })
})
