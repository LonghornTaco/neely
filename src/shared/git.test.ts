import { describe, expect, it } from 'vitest'
import { parseGitStatus, sameGit, syncText } from './git'

const header = (head: string, extra = ''): string =>
  `# branch.oid 5aa69954c1d2e3f4a5b6c7d8e9f00112233445566\n# branch.head ${head}\n${extra}`

describe('parseGitStatus', () => {
  it('reads the branch, ahead/behind and the number of changed paths', () => {
    const out =
      header('feat/order-index', '# branch.upstream origin/feat/order-index\n# branch.ab +2 -1\n') +
      '1 .M N... 100644 100644 100644 aaa bbb src/a.ts\r\n' +
      '2 R. N... 100644 100644 100644 aaa bbb R100 new.ts\told.ts\n' +
      'u UU N... 100644 100644 100644 100644 a b c conflict.ts\n' +
      '? notes.txt\n' +
      '! ignored.log\n'
    expect(parseGitStatus(out)).toEqual({
      branch: 'feat/order-index',
      detached: false,
      changes: 4,
      ahead: 2,
      behind: 1
    })
  })

  it('a clean branch without an upstream has no counts', () => {
    expect(parseGitStatus(header('main'))).toEqual({
      branch: 'main',
      detached: false,
      changes: 0,
      ahead: 0,
      behind: 0
    })
  })

  it('a detached HEAD is named by its short commit id', () => {
    expect(parseGitStatus(header('(detached)'))).toMatchObject({
      branch: '5aa6995',
      detached: true
    })
  })

  it('a repository with no commits yet still has a branch', () => {
    expect(parseGitStatus('# branch.oid (initial)\n# branch.head main\n? a.txt\n')).toMatchObject({
      branch: 'main',
      changes: 1
    })
  })

  it('is null for output without a branch header', () => {
    expect(parseGitStatus('')).toBeNull()
    expect(parseGitStatus('fatal: not a git repository')).toBeNull()
  })
})

describe('sameGit and syncText', () => {
  const g = { branch: 'main', detached: false, changes: 1, ahead: 0, behind: 0 }
  it('compares states, treating "not read yet" as different from everything', () => {
    expect(sameGit(g, { ...g })).toBe(true)
    expect(sameGit(g, { ...g, changes: 2 })).toBe(false)
    expect(sameGit(null, null)).toBe(true)
    expect(sameGit(g, null)).toBe(false)
    expect(sameGit(undefined, null)).toBe(false)
  })
  it('formats ahead and behind', () => {
    expect(syncText({ ahead: 2, behind: 1 })).toBe('↑2 ↓1')
    expect(syncText({ ahead: 0, behind: 3 })).toBe('↓3')
    expect(syncText({ ahead: 0, behind: 0 })).toBe('')
  })
})
