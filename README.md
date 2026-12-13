# neely

A small Windows desktop app that runs several Claude Code sessions at once and shows which one
needs you. Each session is a real terminal (xterm.js on node-pty/ConPTY) hosted in the app,
drawn as a live, status-colored tile. Click a tile to focus it full size, or dock two sessions
side by side.

![The grid view: eight agent sessions as live tiles, each ringed in its status color](docs/screenshots/grid.png)

- Needs input: amber. Working: blue. Finished: green. Idle: gray (ring only).
- Sessions use your normal Claude Code setup and history: no `CLAUDE_CONFIG_DIR`, no edits to
  your settings files. A session started in Windows Terminal can be resumed in the app with
  `/resume`, and the other way round.

The launcher lists your project folders, with "Continue last" and "Resume" for each:

![The launcher: a list of project folders, with Continue last and Resume for each, and a dropdown for the agent](docs/screenshots/launcher.png)

A focused session at full size, with the other sessions in the strip along the bottom:

![A focused session at full size, with the other sessions in a strip along the bottom](docs/screenshots/focus.png)

Split view, two sessions side by side:

![Split view: one session working on the left, another waiting on a yes/no on the right](docs/screenshots/split.png)

## Install

Windows: download `neely-<version>-setup.exe` from the
[latest release](https://github.com/LonghornTaco/neely/releases/latest) and run it. It installs
for the current user, without administrator rights, and adds a Start Menu and a desktop shortcut.

- The installer is not code-signed yet, so Windows SmartScreen may say "Windows protected your
  PC". Choose "More info", then "Run anyway".
- The app keeps itself up to date (see Updates).
- To remove it, use "Installed apps" in Windows Settings. Your settings in `%APPDATA%` are kept.

macOS (Apple Silicon), with [Homebrew](https://brew.sh):

```
brew install --cask longhorntaco/tap/neely
```

Or download `neely-<version>-arm64.dmg` from the same page, open it and drag neely to
Applications. The app is signed and notarized by Apple.

- The app keeps itself up to date (see Updates), so `brew upgrade` leaves it alone.
- To remove it: `brew uninstall --cask neely` (add `--zap` to also delete its settings), or drag
  it from Applications to the Trash.

## The neely command

The Windows installer and the Homebrew cask also put a `neely` command on your PATH (open a
new terminal after installing). It works whether or not the app is already running.

```
neely                     open neely, or bring it forward
neely .                   start a session in this folder
neely ~/code/api -c       ... continuing the folder's last conversation (--continue)
neely ~/code/api -r       ... choosing from its past conversations (--resume)
neely . --agent codex     ... with that agent instead of the one selected in neely
neely status              list the open sessions: number, status, for how long, agent, folder
neely status --json       the same, as JSON
neely focus 2             bring neely forward on session 2 (or a folder name, or a path)
neely --version
```

- A folder that is not in the launcher yet is added to it.
- `status` and `focus` need the app to be running; they talk to it over a local server on
  127.0.0.1 that answers only requests carrying a token, which the app writes to `cli.json` in its
  data folder (readable by you only) and removes when it quits. They can list the sessions and
  switch between them, nothing else.
- The command is `cli.js` in the app's `resources/cli` folder, run on the app's own executable in
  Node mode by `neely.cmd` (Windows) or `neely` (macOS); see `src/cli`. On Windows the installer
  adds that folder to your user PATH and the uninstaller takes it off (`build/installer.nsh`).
  With the macOS dmg instead of Homebrew, link it yourself:
  `ln -s /Applications/neely.app/Contents/Resources/cli/neely /usr/local/bin/neely`.

## Requirements

- Windows 11 with the native Windows Claude Code install (`claude` on `PATH`, not WSL), or
  another supported agent on `PATH` (Codex, Copilot, Cursor, Grok or Hermes).
- PowerShell 7 (`pwsh`) is used when installed, otherwise Windows PowerShell.
- Node.js and npm, only to run or build it from source.

### macOS

The app also runs on macOS, from source or as a packaged app (see Build). It needs `claude`
(or another supported agent) on the `PATH` of your login shell; Node.js and npm are only needed
to build it. What is different there:

- Sessions run in your own shell (`$SHELL`, zsh by default), started as a login shell so your
  profile applies.
- At startup the app asks your login shell for its `PATH`, because an app started from the
  Finder or the Dock does not get the one your terminal has.
- The window buttons are on the left, Cmd+Q quits (after the same question about busy
  sessions), and Cmd+C and Cmd+V copy and paste. The status color is shown on the Dock icon
  and on the menu bar icon.
- Closing the window quits, unless "Keep running in the tray" hides it; the menu bar icon or
  the Dock icon brings it back.
- macOS may show "Data Access Blocked: neely tried to access your data from other apps". That
  is the agent, not neely: Claude Code reads files that belong to other apps, and macOS holds
  the app that started it responsible. Sessions work without that access. To allow it, turn
  neely on under System Settings, Privacy & Security, App Data (or Files & Folders), as you
  would have for Terminal.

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
npm run build:win    # build, then package dist/neely-<version>-setup.exe with electron-builder
npm run build:mac    # build, then package dist/mac-arm64/neely.app and a .dmg
```

`build:mac` signs the app with the "Developer ID Application" certificate in your keychain and,
when these three variables are set, has Apple notarize it, which is what lets other people open
it without a warning:

```
export APPLE_ID="you@example.com"                 # the Apple ID of the developer account
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"  # made at account.apple.com
export APPLE_TEAM_ID="XXXXXXXXXX"                 # on the Membership page of the account
```

Without the certificate or the variables it still builds, for this machine only: such an app is
not meant to be handed to other people and does not update itself. To install the result, copy
`dist/mac-arm64/neely.app` to `/Applications` (or open the `.dmg` and drag it there).
The packaged app and `npm run dev` share one settings folder and only one copy runs at a time,
so quit one before starting the other.

Checks: `npm test` (unit tests, vitest), `npm run typecheck`, `npm run lint`.

End-to-end run against real Claude Code (opens the app window, sends a few tiny prompts):

```
npx electron-vite build
npx electron scripts/e2e.mjs                 # all steps; --no-prompts skips anything that costs a prompt
npx electron scripts/e2e.mjs --smoke         # no session, no prompt: preload API, keys reach the page, quit
node scripts/e2e.mjs --after-exit .superpowers/e2e/exit-state.json
```

The run uses a temp app-data folder and two temp project folders, never your real ones. After
the app quits it starts the second command detached: that checks no process the app started is
still alive, re-hashes `~/.claude/settings*.json` (read only) and deletes the temp folders. Run it
by hand only if `e2e/after-exit.json` does not appear.

## Where the config lives

`%APPDATA%\neely\`:

- `config.json`: the launcher's directory list and the settings
  (`{ "version": 1, "directories": [{ id, name, path }], "settings": { ... } }`).
  Edit the list in the app (plus button, "Edit directory list...") and the settings with the
  gear button. A file that cannot be parsed is
  renamed to `config.json.bad` and the list starts empty. A file that exists but cannot be read
  (locked, no permission) is left alone: the app shows the error and saves no changes to the
  list until a later read (opening the launcher retries) succeeds.
- `claude-hooks.json`: generated at every app start; passed to each session as
  `claude --settings <file>`. Do not edit it.
- `sessions.json`: the sessions that are open right now (folder, and the Claude conversation id
  once the session has reported one). Rewritten whenever a session opens, closes, ends or
  changes conversation, but not while the app is shutting down, so after a quit or a crash it
  holds what was open.

## Updates

![The Updates tab in Settings, with a new version downloaded and a Restart to Update button](docs/screenshots/settings-updates.png)

The installed app keeps itself up to date ("Install updates automatically" in the
settings, on by default). It looks at this repository's GitHub releases a moment after it starts
and every six hours, downloads a newer version in the background, and installs it the next time
you quit. It never restarts by itself, because a restart ends every open session; a notification
says when a version is ready, and "Restart to Update" (the Updates tab of the settings, or the
tray menu) installs it right away and opens the app again. "Check for Updates" looks now instead
of waiting. With the setting off it does not look on its own. Not when run from source,
and not for a macOS app you built without a Developer ID certificate: macOS only lets a signed
app replace itself.

On Windows every install and update makes the Start menu and desktop shortcuts again if they are
missing (electron-builder's update keeps only the ones still there), and adds a line to
`%LOCALAPPDATA%\neely-updater\install.log`: the time, the version, whether it was an update, and
whether each shortcut was present or created. Uninstalls add a line too. See
`build/installer.nsh`.

A release that installed copies can find needs these files from `dist/` attached to it. For
Windows: `neely-<version>-setup.exe`, its `.blockmap` and `latest.yml`. For macOS:
`neely-<version>-arm64-mac.zip`, its `.blockmap` and `latest-mac.yml` (and the `.dmg`, for people
to download). The release must not be a draft or a pre-release, and the repository must be
public.

### Releasing

GitHub Actions builds a release when a version tag is pushed:

1. `npm version <x.y.z> --no-git-tag-version`, commit "chore: version x.y.z", push `main`, then
   tag `vX.Y.Z` and push the tag.
2. `.github/workflows/release.yml` makes a draft release and builds into it: the Windows
   installer on a GitHub-hosted runner, and the signed, notarized Mac app on a self-hosted
   runner (label `neely-release`) on the maintainer's Mac, where the Developer ID certificate
   and the notarization settings stay. Run it again for an existing tag with
   `gh workflow run release.yml -f tag=vX.Y.Z`.
3. Write the release notes on the draft, then `gh workflow run publish.yml -f tag=vX.Y.Z`. It
   checks that all eight files and the notes are there, publishes, and moves the Homebrew cask
   (`LonghornTaco/homebrew-tap`) to the new version.

The workflows never run on pull requests, and the repository asks for approval before an
outside contributor's workflow runs, because the Mac runner runs what a workflow tells it to.

## Settings and session restore

The gear button opens the settings, in three tabs: General (session restore, the tray, the
warning before quitting), Notifications, and Updates. Updates shows the installed version, the
"Install updates automatically" setting, and the updater at work: Check for Updates, the
download's progress, and Restart to Update once a new version is ready. "Check for Updates..." in
the tray menu (and the app menu on macOS) opens that tab and starts a check.

- Reopen sessions on start (off by default). When on, the app reads `sessions.json` at start and
  reopens each session in its folder with `claude --resume <conversation id>`, in the same tile
  order, on the grid. A session that never reported a conversation reopens as a new session. A
  folder that no longer exists is skipped and named in the error banner. Sessions you closed, or
  that had ended, are not in the file and do not come back.
- Each restored session starts a Claude process at launch; nothing is sent to it until you type.

## Running in the tray

With "Keep running in the tray" on (the default), closing the window while sessions are open
hides it instead of quitting. The sessions keep running and notifications still arrive.

- The tray icon brings the window back (click, or "Open" in its menu). Its tooltip shows how many
  sessions are open and how many need input. Starting the app again also just shows the window:
  only one copy runs at a time.
- "Quit" in the tray menu ends every session, after the warning below.
- With no session open, or with the setting off, closing the window quits as before.
- The sessions live in the app's process: they do not survive the app crashing, an update or a
  reboot. Session restore covers those by resuming the conversations.

## Warning before quitting

With "Warn before quitting" on (the default), quitting while any session is open first asks in
the app's own dialog: it says how many sessions are open and how many are still busy, and that
quitting ends them. Escape or "Cancel" keeps everything running. This covers every way of quitting: the tray menu,
closing the window when it does not hide, and Cmd+Q on macOS. With no session open there is
nothing to lose and the app quits at once. With the setting off, the app quits without asking,
busy sessions included.

## Notifications

When a session turns to Needs input or Finished while the app window is not focused, the app
shows a Windows notification ("checkout-api needs input") and flashes its taskbar button.
Clicking the notification brings the window forward and opens that session.

- Nothing is shown while the window is focused: the tiles already show it.
- The status has to hold for 1 s first, and the same session is not announced for the same
  status again within 60 s, so a status that flickers does not flood the notification center.
- Settings: "Notify when a session needs input", "Notify when a session finishes" and
  "Notification sound", all on by default. Windows' own notification settings and Do Not Disturb
  still apply.

The logic is in `src/main/notifier.ts`.

The title bar shows the version from `package.json`, for example `1.0.0`. Hovering it shows the
build number and the commit hash, for example "Build 50, commit 6f8ab6e". The build number is
the number of git commits, so each commit is one build higher; a `+` after it means the build
included uncommitted changes.

## The strip under a focused session

While a session is focused, every session has a slot in the strip along the bottom, in tile
order, including the one being viewed. The others are small live tiles. The viewed session's
slot has no preview (its terminal is the pane above): it says "Viewing" under a white bar, a
color no status uses, and keeps the session's status ring without the glow. In split view the
two slots say "Left pane" and "Right pane"; the active pane's bar is white, and clicking the
other one makes it the active pane.

Ctrl+Tab goes to the next session in the strip and Ctrl+Shift+Tab to the previous one, going
round at the ends, like tabs in a browser (Ctrl on macOS too). In split view the active pane
changes, and the session in the other pane is passed over. The keys do nothing in the grid or
while a dialog is open, and they never reach the terminal. Shift+Tab alone stays with the
agent: Claude Code uses it to change modes. See `cycleTarget` in `src/shared/layout.ts`.

Because the viewed session keeps its slot, picking another session moves no tile: each one stays
where it was. A viewed slot has no close button; the viewed session is closed from the header.
See `ViewingTile.tsx` and `computePlacements` in `src/renderer/src/geometry.ts`.

## Reordering tiles

Drag a tile in the grid, or a tile in the strip under a focused session, to a new place; the
other tiles make room. A press that moves less than 5 px is still a click and opens the tile.
With the keyboard, Alt+Left and Alt+Right move the focused tile one place.

The grid and the strip share one order. It is sent to the main process when the tile is let
go, so it is also the order in `sessions.json` and the order sessions are reopened in. See
`src/renderer/src/components/useTileDrag.ts` and `src/shared/order.ts`.

## Codex

The launcher's heading has a dropdown to pick the agent, Claude Code or Codex; the choice is
remembered. A Codex
session is the `codex` CLI in a hosted terminal, exactly like a Claude Code one, and its tile
says which agent it runs. Needs Codex CLI 0.173 or later on `PATH`.

- Status comes from Codex's own hooks (`SessionStart`, `UserPromptSubmit`, `PreToolUse`,
  `PostToolUse`, `PermissionRequest`, `Stop`, `Interrupt`, `SessionEnd`), sent to the same hook
  server. `Interrupt` (Escape during a turn) shows Needs input.
- The hooks are given on the command line (`codex -c hooks.<Event>=...`), so they apply to that
  session only and are added to your own hooks. Nothing in `~/.codex` is edited.
- Codex only runs hooks it has been told to trust, and hooks given on the command line cannot be
  trusted ahead of time, so sessions are started with `--dangerously-bypass-hook-trust`. In a
  session started by the app, every enabled hook therefore runs without Codex's review step:
  yours in `~/.codex/hooks.json` and those of projects you marked as trusted. Sessions you start
  yourself in a terminal are not affected.
- Context usage is read from the session's rollout file under `~/.codex/sessions`, which records
  the model's real window size, so the percentage is not an estimate.
- "Continue last" runs `codex resume --last`, "Resume..." opens Codex's own picker, and session
  restore reopens a Codex session with `codex resume <id>`.
- Not for Codex: subagent tiles. The approval prompt and Escape hooks have not been exercised
  yet; if one does not arrive, the quiet rule below still turns the tile to Needs input.

The adapter is `src/main/adapters/codex.ts`; what an agent has to provide is in
`src/main/adapters/types.ts`.

## Copilot, Cursor, Grok and Hermes

The launcher's dropdown lists only the agents whose program is found on `PATH` (`claude`,
`codex`, `copilot`, `cursor-agent`, `grok`, `hermes`, as an `.exe` or a `.cmd`/`.ps1` shim).
`PATH` is read when the app starts, so restart the app from a new terminal after installing one.
With none installed the launcher says so.

Copilot (GitHub Copilot CLI), Cursor (Cursor CLI), Grok (xAI Grok Build) and Hermes (Nous
Research Hermes Agent) are only started, with nothing attached:

- Status comes from terminal output alone: output flowing is Working, quiet for 4 s is Needs
  input. There is no Finished, no context meter and no subagent tiles.
- "Continue last" runs the tool with `--continue`. "Resume..." (`--resume`, a picker) is offered
  for Copilot and Cursor; Grok and Hermes pick a past session from inside the tool.
- Cursor is started as `cursor-agent`: its other name, `agent`, is also the name of a program
  Grok installs.
- Session restore reopens them as new sessions: without hooks the app does not learn which
  conversation a session holds.
- The flags were checked against each tool's `--help`; no session of these four has been run in
  the app yet. They are in `src/main/adapters/plain.ts`.

Copilot, Grok and Hermes have hook systems of their own (configured in files, not per launch), so hook-based
status is possible later.

## App icon

The icon in the title bar, the taskbar and the tray is colored by the sessions' overall status:
Needs input (amber) if any session needs input, otherwise Working (blue) if any is working,
otherwise Finished (green) if any has finished, otherwise Idle (gray), also with no session open.

The icon is described once, in `src/shared/appIcon.ts`. The title bar draws it as SVG; the main
process rasterizes the same description into PNGs for the tray and the window
(`src/main/appIcons.ts`). The files in `build/` (white tile, used for the packaged executable)
are written from it by `npm run icons`.

## How status is derived

Each session's status is a small state machine in `src/shared/status.ts`, fed by two sources.

1. Claude Code hooks (primary). The generated `claude-hooks.json` adds HTTP hooks that post to a
   server in the app's main process, listening on `127.0.0.1` only. Each request carries the
   session id and that session's secret (both passed to the session as environment variables;
   the secret is derived from a per-run secret and is good for that session only);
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
   session that has seen no hooks at all uses output only: output flowing = Working, quiet = Needs input. The same applies
   when hooks never arrive (disabled or blocked): if no hook has arrived 3 s after the first
   Enter you send, the session switches to output only until a hook does arrive.

On top of that, a session with a subagent or background shell still running is shown and counted
as Working, even between its own turns: on its tile, in the header counts, on the app icon, and
as "busy" when closing it or quitting. Needs input still comes first. Notifications follow the
session's own status, so "finished" is still announced when its turn ends. See `displayStatus`
in `src/shared/statusColors.ts`.

When the two disagree the app leans to Needs input, because showing Working or Idle while
Claude is waiting for you is the failure that matters.

A new session starts Idle. Claude Code does not run HTTP hooks for `SessionStart`, so that one is
a command hook: a PowerShell one-liner that forwards the hook's JSON to the same server with
`curl.exe`. It is what tells the app which transcript a started or resumed session uses.

## How context usage is derived

Each tile and the focus header show how full the session's context window is, for example
`478k · 48%`. The meter turns amber at 75% and red at 90%.

- The token count is read from the session's own transcript (the `.jsonl` file under
  `~/.claude/projects/`, whose path Claude Code sends with every hook). It is the input side of
  the latest main-thread reply: fresh, cache-written and cache-read tokens. Subagent replies are
  ignored. The file is only read, and only if it is a `.jsonl` inside Claude's data folder.
- It refreshes about 0.3 s after a session starts or is resumed, after a tool call and at the end
  of a turn. A brand new session shows nothing until its first reply.
- The window size comes from Claude Code's status line. Claude Code hands its status line
  command the session's real figures (window size and latest usage), and nothing else states the
  window. So the app's sessions get a status line of the app's own: `curl.exe` posts that input
  to the hook server, which replies with the same input, and the reply is piped into the status
  line command from your `~/.claude/settings.json`. Your bar looks the same, and the tile shows
  the same percentage it does. Nothing is written to your settings, and sessions started outside
  the app are not affected.
- Limits of that: a status line set in a project's own settings is replaced by this one in the
  app's sessions (only the user-level one is passed on); only the first command of a compound
  status line (`a && b`) receives the input; a change to your status line applies to sessions
  started after it; and it needs curl 8.3 or later, which current Windows ships.
- Until the first status line update, and without the relay, the percentage is an estimate:
  transcripts do not record the window size, so the app assumes 200k tokens unless the model is
  known to run with a 1M window, its name carries `[1m]`, or the usage is already above 200k.
  See `src/shared/context.ts`.

## Claude usage

The toolbar shows, left of the settings button, how much of the Claude account's limits is used:
`5h` for the 5-hour limit and `Week` for the weekly one, each with a bar and a percentage.
A weekly limit that counts one model only follows them under the model's name, for example
`Fable` (at most three are shown). Hovering one says when it resets. The bar turns amber at 75%
and red at 90%.

- The figures come from the same status line input as the context window (`rate_limits`), so
  they need the relay described above. Claude Code only reports them for subscription accounts
  (Pro, Max, Ultra), and only after a session's first reply; until then nothing is shown.
- They are as fresh as the last status line update of any Claude Code session in the app. With
  no session active they do not change, and a window that has passed its reset time is hidden
  until a session reports it again.
- The per-model weekly limits are not in the status line input. For them the app asks the
  account itself, at the address Claude Code's own usage screen reads
  (`api.anthropic.com/api/oauth/usage`), using the sign-in Claude Code stored: this user's
  `Claude Code-credentials` item in the macOS Keychain, or `.credentials.json` in the default
  Claude config directory (`~/.claude`) elsewhere. It asks only while a session is reporting,
  at most once every five minutes. The token is read each time, never stored or renewed by the
  app, and sent nowhere but Anthropic. This address is not a documented API: if it changes, or
  the sign-in cannot be read or has expired, the per-model figures are simply left out. When
  the Keychain refuses (access denied, locked, or the question left unanswered), it is not
  asked again until the app is restarted.
- The figures belong to the sign-in they were asked with. The app looks at the stored sign-in
  at most every 30 seconds; when it has become another one, the earlier figures are withdrawn
  and the account is asked again at once.
- The stored sign-in is only used for a session that uses it too. Each session says so when it
  starts, through its SessionStart hook: whether anything in its environment makes Claude Code
  sign in some other way (`CLAUDE_CONFIG_DIR`, a token or API key handed over in a variable or
  file descriptor, `ANTHROPIC_BASE_URL`, Bedrock, Vertex or Foundry, or
  `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`, which hides those from the hook), and whether its home
  folder is the app's. Only that much is reported, never a variable's value. The figures of a
  session that signs in some other way are shown without the per-model ones.
- Limits: there is one set of figures, the latest reported, so sessions signed in to different
  accounts overwrite each other. Other agents report nothing.

See `src/shared/usage.ts` and `src/main/claudeUsage.ts`.

## Git branch

Each grid tile and the focus header show the git state of the session's folder: the branch (or
the short commit id on a detached HEAD), an amber chip with the number of uncommitted changes
(untracked files included), and `↑n ↓n` for commits ahead of and behind the upstream. A folder
that is not a repository says so.

It comes from `git --no-optional-locks status --porcelain=v2 --branch` run in the folder: when
the session starts, after a tool call or the end of a turn, and every 15 s. Nothing is fetched,
so "behind" is as of your last fetch, and the command never takes the index lock an agent's own
git command needs. See `src/shared/git.ts` and `src/main/git.ts`.

## Subagents

When a session starts subagents, they show as read-only children of its tile for as long as they
run. A subagent only takes instructions from its parent, so there is nowhere to type. When a
subagent finishes its tile goes away, and its transcript view closes with it.

![A focused session on the left with four subagents docked beside it in quadrants, each showing its own transcript and model](docs/screenshots/subagents.png)

The Layout menu arranges the docked subagent panes:

![The Layout menu, offering Single, Top / bottom, Wide top, and Quadrants](docs/screenshots/layout-menu.png)

- Grid: the tile looks like a stack and gets a count button. The button opens a panel under that
  row with a small tile per subagent; clicking one shows its transcript in the panel.
- Focus (full width): the pane gives up a narrow column of child tiles on the right. Clicking one
  docks its transcript beside the pane. Strip tiles show a count badge. A session without
  subagents keeps the full width.
- Focus (split): each pane whose session has children gets a row of compact child tiles (type and
  status; hover for the task) above its footer, and its terminal gives up 64 px of height for
  as long as the row is there. Clicking one shows its transcript over that pane's terminal;
  clicking it again, or the X, brings the terminal back. The other pane is not affected, and
  the session keeps running underneath.
- The transcript view lists the task, what the subagent said, the tools it ran and the first
  lines of each command's output (the latest 300 entries). It refreshes while the subagent runs.

Where it comes from: Claude Code writes each subagent next to the session's transcript, as
`<session>/subagents/agent-<id>.jsonl` with a `.meta.json` (type, description, finished). The app
lists that folder after a `SubagentStart` or `SubagentStop` hook, a tool call or the end of a
turn, and every 2 s while a subagent is running. One whose `.meta.json` says it has finished is
no longer listed, with one exception. Claude Code also marks a background subagent finished when
it stops only to wait on background work of its own (a test run it started, say), and resumes it
when that work reports. Such a subagent stays listed as working, so the session keeps showing
Working, until it reports again or Claude stops it. The app tells the two apart by the notice
Claude Code writes to the session's transcript ("stopped with background work of its own still
running"); if Claude Code rewords that notice, a waiting subagent is treated as finished. A
waiting subagent that Claude then stops (TaskStop) is finished: the app sees the result of that
call in the transcript ("Successfully stopped task" with the subagent's id) and drops it from
the list. A stop that failed changes nothing. A subagent whose own background work ends without
it reporting again, and which Claude never stops, stays listed until the session ends or changes
conversation. Only subagents started after the app launched the session are listed, so resuming
an old session does not bring back its earlier ones. The files are only read. See
`src/shared/subagents.ts`, `src/shared/shells.ts` and `src/main/subagents.ts`.

### Background shells

A command a Claude Code session leaves running in the background (what its status bar counts as
"1 shell") is listed with the session's subagents, as a child of type `shell`, for as long as it
runs. Its tile shows the command's description and how long it has been running. Clicking it
shows the command and the end of its output (the last 32 KB), refreshed while it runs. When the
command ends (or Claude stops it) its tile goes away, and its output view closes with it. The
count on a tile includes shells; hovering it says how many of each.

Where it comes from: the session's transcript. A command's result line carries a
`backgroundTaskId` when the command was put in the background, and a task notification with the
same id (or Claude stopping it) marks its end, which removes it from the list. The app reads only what the transcript has gained
since its last look, at the same moments it looks for subagents. The output is read from the
file Claude Code writes it to, and only if that is `<id>.output` in a `tasks` folder under
Claude Code's temp folder. Limits: only shells started after the app launched the session are
listed; shells started by a subagent are not; and a shell that Claude Code never reports as
ended stays "running" until the session ends. See `src/shared/shells.ts` and
`src/main/shells.ts`.

## Closing a session

When the agent quits by itself (`/exit`, or Ctrl+C at its prompt), its tile closes too, just as
if you had closed it, and the same "Reopen" notice is offered. No shell is left behind: a
`claude` typed into one would run without the hooks and settings neely starts it with, so its
status, subagents and context would go unseen. An agent that exits with an error stays on
screen as Ended, so its last output can be read.

Closing a tile removes it at once. Behind it the agent is first asked to quit (Ctrl+C three
times, 150 ms apart), given 3 s to leave, and then whatever is left of its process tree is
killed. A Claude Code session at its prompt quits on its own in about 2 s, which lets it release
Remote Control and its entry in Claude's session registry; one that does not quit in time is
killed as before. Quitting the app does the same for every session: they are all asked to quit
together, then killed one at a time, each after the one before has exited, so it takes about 3 s
plus a moment per session. One at a time is deliberate: node-pty 1.1.0 crashes the app when two
terminals exit in the same instant ("Assertion failed ... remove_pty_baton"). That is fixed in
node-pty 1.2.0, which is still in beta; see `killing` in `src/main/sessionManager.ts`.

For 10 s after a close, a notice ("Closed mcc", at the bottom of the grid or under the header of
a focused session) offers "Reopen". It
starts the session again in the same folder with the same agent, resuming its conversation, and
puts the tile back in the place it had. It first waits for the closed session's processes to
end, so it can take up to about 3 s. Limits: only the session closed last can be reopened; it
comes back as a resumed conversation, so anything the agent was in the middle of is not
continued, and the terminal's earlier output is not shown again; a session whose conversation
the app never learned (Copilot, Cursor, Grok, Hermes, or one closed before its first hook)
comes back as a new session. See `reopen` in `src/main/sessionManager.ts`.

## Known limits

- Subagent tiles are not live terminals: Claude Code runs subagents inside the parent's process,
  so there is no terminal to show, only the transcript. One transcript is open at a time, across
  both panes of a split.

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
- Quitting the app ends every session (history stays on disk; reopen from the launcher and use
  `/resume`). They are reopened on the next start only if "Reopen sessions on start" is on.
- Only full and left/right split layouts exist.
- Windows, and macOS on Apple Silicon. No Intel Mac or Linux build has been tried.
