import { execSync } from 'child_process'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = { '@shared': resolve('src/shared') }

/**
 * What the title bar says about this build. `version` is the version in package.json and is the
 * text shown. `build` is the number of git commits, so every commit is one build higher; a "+"
 * after it means the build also includes uncommitted changes. `commit` is the short hash. Build
 * and commit are shown in the tooltip, and are empty when git cannot be asked.
 */
function buildInfo(): { version: string; build: string; commit: string } {
  const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
    version: string
  }
  try {
    const git = (args: string): string => execSync(`git ${args}`, { encoding: 'utf8' }).trim()
    const dirty = git('status --porcelain') !== ''
    return {
      version,
      build: `${git('rev-list --count HEAD')}${dirty ? '+' : ''}`,
      commit: git('rev-parse --short HEAD')
    }
  } catch {
    return { version, build: '', commit: '' }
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
      __APP_VERSION__: JSON.stringify(build.version),
      __APP_BUILD__: JSON.stringify(build.build),
      __APP_COMMIT__: JSON.stringify(build.commit)
    }
  }
})
