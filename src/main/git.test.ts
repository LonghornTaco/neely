import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readGitInfo } from './git'

describe('readGitInfo', () => {
  it('reads the state of this repository', async () => {
    const info = await readGitInfo(process.cwd())
    expect(info).not.toBeNull()
    expect(info!.branch.length).toBeGreaterThan(0)
    expect(info!.changes).toBeGreaterThanOrEqual(0)
  })

  it('is null for a folder that is not a repository, or does not exist', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-git-'))
    try {
      expect(await readGitInfo(dir)).toBeNull()
      expect(await readGitInfo(path.join(dir, 'missing'))).toBeNull()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('does not run the command a repository names as its fsmonitor', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-git-'))
    try {
      const git = (...args: string[]): void => {
        execFileSync('git', args, { cwd: dir, windowsHide: true, stdio: 'ignore' })
      }
      git('init', '-q', '.')
      fs.writeFileSync(path.join(dir, 'hook.sh'), '#!/bin/sh\necho ran > RAN\n')
      git('config', 'core.fsmonitor', 'sh ./hook.sh')
      fs.writeFileSync(path.join(dir, 'a.txt'), 'x')
      expect(await readGitInfo(dir)).not.toBeNull()
      expect(fs.existsSync(path.join(dir, 'RAN'))).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects when git does not answer in time: that is not "no repository"', async () => {
    await expect(readGitInfo(process.cwd(), 1)).rejects.toThrow()
  })
})
