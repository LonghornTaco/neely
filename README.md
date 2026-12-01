# Agent Manager

A small Windows desktop app that runs several Claude Code sessions at once and shows which one
needs you. Each session is a real terminal (xterm.js on node-pty/ConPTY) hosted in the app,
drawn as a live, status-colored tile. Click a tile to focus it full size, or dock two sessions
side by side.

- Needs input: amber. Working: blue. Finished: green. Idle: gray (ring only).
- Sessions use your normal Claude Code setup and history: no `CLAUDE_CONFIG_DIR`, no edits to
  your settings files. A session started in Windows Terminal can be resumed in the app with
  `/resume`, and the other way round.

## Requirements

- Windows 11 with the native Windows Claude Code install (`claude` on `PATH`, not WSL).
- PowerShell 7 (`pwsh`) is used when installed, otherwise Windows PowerShell.
- Node.js and npm.

## Run in development

```
npm install
npm run dev
```

`npm install` downloads Electron and the prebuilt node-pty binaries. `npm run rebuild`
(electron-rebuild of node-pty) is not needed: node-pty ships prebuilt binaries for this
Electron. It also needs the Visual Studio C++ build tools, which are not required otherwise.

## Build

```
npm run build        # typecheck, then build main, preload and renderer into out/
npm start            # run the built app (electron-vite preview)
npm run build:win    # build, then package an installer with electron-builder (untested)
```

`build:win` (and `electron-builder.yml`) has not been run or checked for v1; only the
development and `out/` builds are tested.

Checks: `npm test` (unit tests, vitest), `npm run typecheck`, `npm run lint`.

End-to-end run against real Claude Code (opens the app window, sends a few tiny prompts, see
`docs/acceptance-2026-12.md`):

```
npx electron-vite build
npx electron scripts/e2e.mjs                 # all steps; --no-prompts skips anything that costs a prompt
npx electron scripts/e2e.mjs --smoke         # no session, no prompt: preload API, keys reach the page, quit
node scripts/e2e.mjs --after-exit .superpowers/sdd/2026-12-01-agent-manager-v1/e2e/exit-state.json
```

The run uses a temp app-data folder and two temp project folders, never your real ones. After
the app quits it starts the second command detached: that checks no process the app started is
still alive, re-hashes `~/.claude/settings*.json` (read only) and deletes the temp folders. Run it
by hand only if `e2e/after-exit.json` does not appear.

## Where the config lives

`%APPDATA%\agent-manager\`:

- `config.json`: the launcher's directory list (`{ "version": 1, "directories": [{ id, name, path }] }`).
  Edit it in the app (plus button, "Edit directory list..."). A file that cannot be parsed is
  renamed to `config.json.bad` and the list starts empty. A file that exists but cannot be read
  (locked, no permission) is left alone: the app shows the error and saves no changes to the
  list until a later read (opening the launcher retries) succeeds.
- `claude-hooks.json`: generated at every app start; passed to each session as
  `claude --settings <file>`. Do not edit it.

## How status is derived

Each session's status is a small state machine in `src/shared/status.ts`, fed by two sources.

1. Claude Code hooks (primary). The generated `claude-hooks.json` adds HTTP hooks that post to a
   server in the app's main process, listening on `127.0.0.1` only. Each request carries the
   session id and a per-run secret (both passed to the session as environment variables);
   anything else is rejected. Hooks given with `--settings` merge with your own hooks and
   plugins' hooks, they do not replace them.
   - `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure` -> Working
   - `PermissionRequest`, `StopFailure`, and a `Notification` of type `permission_prompt`,
     `elicitation_dialog` or `agent_needs_input` -> Needs input (`idle_prompt` too, while Working)
   - `Stop` -> Finished
   - `SessionEnd` -> Idle
   - A Finished session turns Idle when it becomes a pane (opening it from a grid or strip tile)
     or, in split view, when you click into it while it is the inactive pane. Clicking inside
     a pane that is already open and active changes nothing.
2. What you type. Nothing fires a hook between answering a permission prompt and the tool
   finishing, so while a session shows Needs input because of a hook, sending Enter, a single
   digit 1-9 or Escape counts as the answer and the session shows Working. Other keys (arrows,
   typing) change nothing. If Claude is in fact still waiting, the quiet rule below or its next
   hook brings Needs input back.
3. Terminal output activity (fallback). Some moments fire no hook: pressing Escape mid-response,
   for example. So when a session is Working, outside a tool call, and its terminal has been
   quiet for 4 s (30 s inside a tool call), it shows Needs input; output resumes Working. A
   session that has seen no hooks at all (for example `claude` typed by hand after Claude
   exited) uses output only: output flowing = Working, quiet = Needs input. The same applies
   when hooks never arrive (disabled or blocked): if no hook has arrived 3 s after the first
   Enter you send, the session switches to output only until a hook does arrive.

When the two disagree the app leans to Needs input, because showing Working or Idle while
Claude is waiting for you is the failure that matters.

A new session starts Idle. Claude Code does not run HTTP hooks for `SessionStart`, so nothing
reports startup.

## Known limits

- A newly launched session shows Idle even while a startup dialog is open (for example the
  "trust this folder" question in a new directory, whose default choice is "No, exit"). A new
  session opens focused, so you see the dialog.
- Started from inside a Claude Code session (for example `npm run dev` run by Claude), the app
  inherits that session's markers (`CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, ...). It removes
  the exact list in `src/main/sessionEnv.ts` from every hosted session's environment, so hosted
  sessions still save their history for `/resume`. Other variables, including `CLAUDE_EFFORT`
  and `CLAUDE_CODE_*` settings such as `CLAUDE_CODE_USE_BEDROCK`, are passed through unchanged.
- Pressing Escape to interrupt Claude mid-response fires no hook, so the tile turns amber only
  through the quiet rule: measured at about 7.7 s, because Claude repaints its status line once
  about 3 s after the interrupt and that restarts the 4 s quiet timer.
- After Enter in a dialog that fires no hook (the "trust this folder" question, the `/resume`
  picker) a session that has not had any hook yet switches to output-only status 3 s later:
  it shows Working, then Needs input when quiet, until the first prompt's hooks arrive.
- Tiles are the same terminal drawn small. A pane's terminal is fitted with the WebGL renderer's
  cell size; tiles use the DOM renderer, whose cell is slightly wider, so a tile can crop a few
  columns at the right edge.
- Closing the app ends every session (history stays on disk; reopen from the launcher and use
  `/resume`). Sessions are not reopened on the next start.
- Only Claude Code is supported; only full and left/right split layouts exist.
- Windows only.
