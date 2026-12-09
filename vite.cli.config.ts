import { readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig } from 'vite'

/**
 * The `neely` command (src/cli) as one CommonJS file, out/cli/cli.js. electron-builder ships it
 * outside the app archive (extraResources), next to the scripts that start it.
 */
const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }

export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared') } },
  define: { __APP_VERSION__: JSON.stringify(version) },
  ssr: { noExternal: true },
  build: {
    ssr: resolve('src/cli/index.ts'),
    outDir: 'out/cli',
    emptyOutDir: true,
    minify: false,
    target: 'node22',
    rollupOptions: { output: { format: 'cjs', entryFileNames: 'cli.js' } }
  }
})
