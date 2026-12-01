import { execSync } from 'child_process'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = { '@shared': resolve('src/shared') }

/**
 * The build number shown in the title bar: major.minor from package.json, then the number of
 * git commits, so every commit is one build higher (0.0.34, 0.0.35, ...). A "+" means the build
 * also includes uncommitted changes. `commit` is the short hash, shown as the tooltip.
 */
function buildInfo(): { label: string; commit: string } {
  const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
    version: string
  }
  const [major, minor] = version.split('.')
  try {
    const git = (args: string): string => execSync(`git ${args}`, { encoding: 'utf8' }).trim()
    const dirty = git('status --porcelain') !== ''
    return {
      label: `${major}.${minor}.${git('rev-list --count HEAD')}${dirty ? '+' : ''}`,
      commit: git('rev-parse --short HEAD')
    }
  } catch {
    return { label: version, commit: '' }
  }
}
const build = buildInfo()

export default defineConfig({
  main: { resolve: { alias: shared } },
  preload: { resolve: { alias: shared } },
  renderer: {
    resolve: { alias: { '@renderer': resolve('src/renderer/src'), ...shared } },
    plugins: [react()],
    define: {
      __APP_BUILD__: JSON.stringify(build.label),
      __APP_COMMIT__: JSON.stringify(build.commit)
    }
  }
})
