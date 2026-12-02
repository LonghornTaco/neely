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
})
