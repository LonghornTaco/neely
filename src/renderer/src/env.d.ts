/// <reference types="vite/client" />

/** Version from package.json, set in electron.vite.config.ts (for example "1.0.0"). */
declare const __APP_VERSION__: string
/** Number of git commits in this build, with a "+" for uncommitted changes; empty when unknown. */
declare const __APP_BUILD__: string
/** Short git hash the build was made from; empty when unknown. */
declare const __APP_COMMIT__: string
