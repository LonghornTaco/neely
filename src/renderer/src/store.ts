import { create } from 'zustand'
import {
  activeId,
  cycleTarget,
  initialLayout,
  reduceLayout,
  type Layout,
  type LayoutAction
} from '@shared/layout'
import { agentToLaunch, DEFAULT_AGENT, isAgentKind, type AgentKind } from '@shared/agents'
import { addDir, hasDirPath } from '@shared/dirs'
import {
  emptyDock,
  newArrivals,
  reduceDock,
  shownKids,
  type Dock,
  type DockAction,
  type PaneLayout
} from '@shared/dock'
import { moveTo, placeAt } from '@shared/order'
import { sameSubagents } from '@shared/subagents'
import type {
  ConfirmRequest,
  DirEntry,
  LaunchMode,
  LaunchResult,
  OpenRequest,
  SessionId,
  SessionInfo,
  ShutdownProgress,
  Side,
  UpdateView
} from '@shared/types'
import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import type { AccountUsage } from '@shared/usage'
import { colsRowsFor, terminals } from './terminal/registry'
import { sessionCycleStep } from './terminal/keys'
import { paneInnerSize, TITLE_BAR_H, TOOLBAR_H, type Area } from './geometry'
import { createSettingsSaver } from './settingsSaver'
import { singleFlight } from './singleFlight'

/** The tabs of the settings. */
export type SettingsTab = 'general' | 'notifications' | 'updates'

type Size = { width: number; height: number }

interface Store {
  sessions: Record<SessionId, SessionInfo>
  order: SessionId[]
  layout: Layout
  dirs: DirEntry[]
  /** false until the directory list has been read once; saving is refused until then */
  dirsLoaded: boolean
  launcherOpen: boolean
  /** The agent the launcher starts; remembered between runs. */
  launchAgent: AgentKind
  /** The docked subagent panes of each parent session; a missing entry is `emptyDock`. */
  docks: Record<SessionId, Dock>
  /** The layout offered for three children; remembered between runs. */
  dockThree: PaneLayout
  /** The agents found on PATH; null until main has answered. */
  installedAgents: AgentKind[] | null
  settings: Settings
  /** The Claude account's rate limits; null until a session has reported them. */
  usage: AccountUsage | null
  settingsOpen: boolean
  /** The settings' tab shown: kept while the app runs, so the settings open where they were left. */
  settingsTab: SettingsTab
  /** The updater's state, as main last told it (the Updates tab of the settings). */
  update: UpdateView
  error: string | null
  /** The question main is waiting on, shown as the app's confirm dialog. */
  confirm: ConfirmRequest | null
  /**
   * The family the user has opened: `parent`'s subagents are listed (grid panel) and `child`,
   * if set, is the subagent whose read-only transcript is shown.
   */
  family: { parent: SessionId; child: string | null } | null
  /**
   * The session closed last, while that can still be undone: its name, and the place it had
   * among the tiles. `reopening` is set while the undo is under way.
   */
  closed: { id: SessionId; dirName: string; index: number; reopening?: boolean } | null
  /** Set once the app is quitting: how far ending the sessions has got. */
  shutdown: ShutdownProgress | null
  /** The stage (below the toolbar) in px; geometry is computed against it. */
  area: Area
  /** Size each terminal was last fitted to (its pty size), mirrored from the registry. */
  natural: Record<SessionId, Size>
  dispatchLayout(a: LayoutAction): void
  /** Split view: make the pane on `side` the active one; a finished session there turns idle. */
  activatePane(side: Side): void
  /** Upsert a session; a new one gets a terminal sized for the full pane. */
  addSession(info: SessionInfo): void
  /** A session was closed: its tile goes, and the close is offered for undo. */
  removeSession(id: SessionId): void
  /** Undo the last close: the session comes back in its place among the tiles. */
  reopenClosed(): Promise<void>
  /** Stop offering the undo. */
  dismissClosed(): void
  setArea(area: Area): void
  /** Move a tile to the place of another; grid and strip share the one order. */
  moveSession(id: SessionId, over: SessionId): void
  /** Tell main the tile order, so it is the order sessions are saved and reopened in. */
  commitOrder(): void
  /** Grid: show or hide the subagents of a session. */
  toggleFamily(parent: SessionId): void
  /** Show a subagent's transcript; picking the one already shown (or null) closes it. */
  pickChild(parent: SessionId, child: string | null): void
  setLauncherOpen(open: boolean): void
  setLaunchAgent(agent: AgentKind): void
  /** Run a dock action on a parent's dock. */
  dockAct(parent: SessionId, a: DockAction): void
  setDockThree(l: PaneLayout): void
  /** Open or close the settings; `tab` opens them on that tab. */
  setSettingsOpen(open: boolean, tab?: SettingsTab): void
  setSettingsTab(tab: SettingsTab): void
  /** Change settings and persist them; on failure show the error and keep the old values. */
  updateSettings(patch: Partial<Settings>): void
  setError(error: string | null): void
  /** Show a question from main. One at a time: a question already open is answered "no". */
  askConfirm(req: ConfirmRequest): void
  /** Answer the open question and close the dialog. */
  answerConfirm(ok: boolean): void
  /** Read the directory list from main; on failure show the error and keep dirsLoaded false. */
  loadDirs(): Promise<void>
  /** Replace the directory list and persist it. Refused while the list could not be read. */
  saveDirs(dirs: DirEntry[]): void
  /**
   * Start a session in a saved directory; on success it opens focused, on failure shows the error.
   * Ignored while another launch is pending. `agent` overrides the launcher's choice.
   */
  launch(dirId: string, mode: LaunchMode, agent?: AgentKind): Promise<void>
  /**
   * Start the session the `neely` command asked for. Its folder is added to the list first if it
   * is not there yet.
   */
  openRequested(req: OpenRequest): Promise<void>
  /** Fit a terminal (and its pty) to a pane's inner size. No-op when already that size. */
  fitPane(id: SessionId, width: number, height: number): void
}

const LAUNCH_AGENT_KEY = 'launchAgent'

/** The agent picked last time; storage can be unavailable, so this never throws. */
function storedLaunchAgent(): AgentKind {
  try {
    const v = localStorage.getItem(LAUNCH_AGENT_KEY)
    return isAgentKind(v) ? v : DEFAULT_AGENT
  } catch {
    return DEFAULT_AGENT
  }
}

const DOCK_THREE_KEY = 'neely.dock.three'
const SETTLE_MS = 1000

/** The layout chosen last time for three children; storage can be unavailable, so this never throws. */
function storedDockThree(): PaneLayout {
  try {
    const v = localStorage.getItem(DOCK_THREE_KEY)
    return v === 'wideTop' || v === 'quad' ? v : 'wideTop'
  } catch {
    return 'wideTop'
  }
}

/** One pending settle per parent: arrivals stay highlighted until it fires. */
const settleTimers = new Map<SessionId, ReturnType<typeof setTimeout>>()
/** Saves the settings to main; what it reports goes into the store (see updateSettings). */
const settingsSaver = createSettingsSaver<Settings>(
  (settings) => window.am.saveSettings(settings),
  DEFAULT_SETTINGS,
  {
    stored: (settings) => useStore.setState({ settings }),
    failed: (confirmed, e) =>
      useStore.setState({
        settings: confirmed,
        settingsOpen: false,
        error: `Could not save settings: ${String(e)}`
      })
  }
)

function clearSettle(id: SessionId): void {
  const t = settleTimers.get(id)
  if (t !== undefined) clearTimeout(t)
  settleTimers.delete(id)
}

function initialArea(): Area {
  return { w: window.innerWidth, h: Math.max(1, window.innerHeight - TITLE_BAR_H - TOOLBAR_H) }
}

export const useStore = create<Store>()((set, get) => ({
  sessions: {},
  order: [],
  layout: initialLayout,
  dirs: [],
  dirsLoaded: false,
  launcherOpen: false,
  launchAgent: storedLaunchAgent(),
  docks: {},
  dockThree: storedDockThree(),
  installedAgents: null,
  settings: DEFAULT_SETTINGS,
  usage: null,
  settingsOpen: false,
  settingsTab: 'general',
  update: { supported: false, state: { kind: 'idle' }, result: null },
  error: null,
  confirm: null,
  family: null,
  closed: null,
  shutdown: null,
  area: initialArea(),
  natural: {},

  dispatchLayout: (a) => set((s) => ({ layout: reduceLayout(s.layout, a) })),

  activatePane: (side) => {
    const l = get().layout
    if (l.mode !== 'split' || l.active === side) return
    get().dispatchLayout({ type: 'activate', side })
    const id = l[side]
    if (id) window.am.notifyFocused(id) // a finished session the user clicks into turns idle
  },

  addSession: (info) => {
    const prev = get().sessions[info.id]
    const isNew = !prev
    set((s) => ({
      sessions: { ...s.sessions, [info.id]: info },
      order: s.order.includes(info.id) ? s.order : [...s.order, info.id]
    }))
    if (!sameSubagents(prev?.subagents, info.subagents ?? [])) {
      const before = get().docks[info.id] ?? emptyDock
      get().dockAct(info.id, { type: 'sync', kids: info.subagents ?? [], now: Date.now() })
      // The wait restarts with each new child only, not when a child already waiting changes.
      if (newArrivals(before, get().docks[info.id] ?? emptyDock)) {
        clearSettle(info.id)
        settleTimers.set(
          info.id,
          setTimeout(() => {
            settleTimers.delete(info.id)
            get().dockAct(info.id, { type: 'settle' })
          }, SETTLE_MS)
        )
      }
    }
    if (!isNew) return
    const size = paneInnerSize('full', get().area)
    terminals.create(info.id, size)
    // Give the xterm the same grid as the pty from the start, so tiles draw correctly
    // before the session is ever focused. This is the full-pane size, never a tile size.
    get().fitPane(info.id, size.width, size.height)
  },

  removeSession: (id) => {
    clearSettle(id)
    set((s) => {
      const sessions = { ...s.sessions }
      delete sessions[id]
      const natural = { ...s.natural }
      delete natural[id]
      const docks = { ...s.docks }
      delete docks[id]
      const gone = s.sessions[id]
      return {
        sessions,
        natural,
        docks,
        // quitting closes everything: that is not a close to offer undoing
        closed: s.shutdown
          ? null
          : gone
            ? { id, dirName: gone.dirName, index: s.order.indexOf(id) }
            : s.closed,
        family: s.family?.parent === id ? null : s.family,
        order: s.order.filter((x) => x !== id),
        layout: reduceLayout(s.layout, { type: 'remove', id })
      }
    })
    terminals.dispose(id)
  },

  reopenClosed: async () => {
    const closed = get().closed
    if (!closed || closed.reopening) return
    set({ closed: { ...closed, reopening: true } })
    const { cols, rows } = colsRowsFor(paneInnerSize('full', get().area))
    let result: LaunchResult
    try {
      result = await window.am.reopen(closed.id, cols, rows)
    } catch (e) {
      result = { ok: false, error: String(e) }
    }
    // another session may have been closed meanwhile: that offer stays
    if (get().closed?.id === closed.id) set({ closed: null })
    if (!result.ok) {
      set({ error: `Could not reopen ${closed.dirName}: ${result.error}` })
      return
    }
    get().addSession(result.session)
    set((s) => ({ order: placeAt(s.order, result.session.id, closed.index) }))
    get().commitOrder()
  },

  dismissClosed: () => set({ closed: null }),

  setArea: (area) => {
    const cur = get().area
    if (cur.w !== area.w || cur.h !== area.h) set({ area })
  },

  moveSession: (id, over) => set((s) => ({ order: moveTo(s.order, id, over) })),

  commitOrder: () => window.am.setOrder(get().order),

  setLaunchAgent: (agent) => {
    set({ launchAgent: agent })
    try {
      localStorage.setItem(LAUNCH_AGENT_KEY, agent)
    } catch {
      // not remembered; the choice still holds for this run
    }
  },

  dockAct: (parent, a) => {
    const before = get().docks[parent]
    const dock = before ?? emptyDock
    const count = Math.min(4, shownKids(dock).length)
    const next = reduceDock(dock, a)
    if (a.type === 'choose' && count === 3 && (a.layout === 'wideTop' || a.layout === 'quad')) {
      get().setDockThree(a.layout)
    }
    if (next === dock) return
    set((s) => ({ docks: { ...s.docks, [parent]: next } }))
  },

  setDockThree: (l) => {
    set({ dockThree: l })
    try {
      localStorage.setItem(DOCK_THREE_KEY, l)
    } catch {
      // not remembered; the choice still holds for this run
    }
  },

  toggleFamily: (parent) =>
    set((s) => ({ family: s.family?.parent === parent ? null : { parent, child: null } })),

  pickChild: (parent, child) =>
    set((s) => ({
      family: {
        parent,
        child: s.family?.parent === parent && s.family.child === child ? null : child
      }
    })),

  setLauncherOpen: (open) => {
    set({ launcherOpen: open })
    if (open) refreshInstalledAgents()
    // the list could not be read earlier: try again when the user opens the launcher
    if (open && !get().dirsLoaded) void get().loadDirs()
  },
  setError: (error) => set({ error }),

  setSettingsOpen: (open, tab) =>
    set({
      settingsOpen: open,
      ...(open ? { launcherOpen: false } : {}),
      ...(tab ? { settingsTab: tab } : {})
    }),

  setSettingsTab: (tab) => set({ settingsTab: tab }),

  updateSettings: (patch) => {
    const next = { ...get().settings, ...patch }
    set({ settings: next })
    settingsSaver.save(next)
  },

  askConfirm: (req) => {
    const open = get().confirm
    if (open) window.am.answerConfirm(open.id, false)
    set({ confirm: req })
  },

  answerConfirm: (ok) => {
    const open = get().confirm
    if (!open) return
    window.am.answerConfirm(open.id, ok)
    set({ confirm: null })
  },

  loadDirs: async () => {
    try {
      const dirs = await window.am.listDirs()
      set({ dirs, dirsLoaded: true })
    } catch (e) {
      // close the launcher so the banner and its dismiss button are not covered
      set({ error: `Could not read the directory list: ${String(e)}`, launcherOpen: false })
    }
  },

  saveDirs: (dirs) => {
    if (!get().dirsLoaded) {
      // never write over a config file that exists but could not be read
      set({
        error: 'The directory list could not be read, so changes are not saved.',
        launcherOpen: false
      })
      return
    }
    set({ dirs })
    window.am
      .saveDirs(dirs)
      .catch((e: unknown) => set({ error: `Could not save the directory list: ${String(e)}` }))
  },

  // a second click while a launch is still pending is ignored, so one click makes one session
  launch: singleFlight(async (dirId, mode, asked) => {
    const pick = agentToLaunch(asked, get().launchAgent, get().installedAgents, mode)
    if (!pick.ok) {
      set({ error: pick.error, launcherOpen: false })
      return
    }
    const { agent } = pick
    const { cols, rows } = colsRowsFor(paneInnerSize('full', get().area))
    let result: Awaited<ReturnType<typeof window.am.launch>>
    try {
      result = await window.am.launch(dirId, mode, cols, rows, agent)
    } catch (e) {
      result = { ok: false, error: String(e) }
    }
    if (!result.ok) {
      // close the launcher so the banner and its dismiss button are not covered
      set({ error: result.error, launcherOpen: false })
      return
    }
    // addSession creates the terminal (idempotent), so it is not created separately here.
    get().addSession(result.session)
    set({ launcherOpen: false, error: null })
    get().dispatchLayout({ type: 'pick', id: result.session.id })
  }),

  openRequested: async (req) => {
    if (!get().dirsLoaded) await get().loadDirs()
    // could not read the list: loadDirs has said so
    if (!get().dirsLoaded) return
    if (!hasDirPath(get().dirs, req.path))
      get().saveDirs(addDir(get().dirs, req.path, crypto.randomUUID()))
    const dir = get().dirs.find((d) => hasDirPath([d], req.path))
    if (dir) await get().launch(dir.id, req.mode, req.agent)
  },

  fitPane: (id, width, height) => {
    const w = Math.floor(width)
    const h = Math.floor(height)
    const cur = get().natural[id]
    if (cur && cur.width === w && cur.height === h) return
    terminals.fitTo(id, w, h)
    set((s) => ({ natural: { ...s.natural, [id]: { width: w, height: h } } }))
  }
}))

/** Asks main which agents are installed (again each time the launcher opens). */
function refreshInstalledAgents(): void {
  void window.am.installedAgents().then(
    (installedAgents) => useStore.setState({ installedAgents }),
    () => undefined
  )
}

/** Wire the store to the preload API and load the initial state. Returns an unsubscribe. */
export function initStore(): () => void {
  refreshInstalledAgents()
  const { addSession, removeSession, askConfirm } = useStore.getState()
  const offUpdated = window.am.onUpdated((info) => addSession(info))
  const offRemoved = window.am.onRemoved((id) => removeSession(id))
  const offConfirm = window.am.onConfirm((req) => askConfirm(req))
  const offShutdown = window.am.onShutdown((shutdown) => useStore.setState({ shutdown }))
  // Sessions the `neely` command asked for are started one after another, and only once last
  // run's sessions are back (a command that started the app comes in before that).
  let restored = false
  let opening = Promise.resolve()
  const openRequested = (): void => {
    if (!restored) return
    opening = opening
      .then(async () => {
        for (const req of await window.am.takeOpens()) await useStore.getState().openRequested(req)
      })
      .catch((e: unknown) => console.error('could not open the requested session', e))
  }
  const offCliOpen = window.am.onCliOpen(openRequested)
  const offReveal = window.am.onReveal((id) => {
    const s = useStore.getState()
    if (!(id in s.sessions)) return
    const wasActive = activeId(s.layout) === id
    s.dispatchLayout({ type: 'reveal', id })
    // like a click into its pane: a finished session the user comes to turns idle
    if (!wasActive) window.am.notifyFocused(id)
  })
  // The terminals follow the font size setting, whoever changes it.
  const offFontSize = useStore.subscribe((s, prev) => {
    if (s.settings.terminalFontSize !== prev.settings.terminalFontSize)
      terminals.setFontSize(s.settings.terminalFontSize)
  })
  const settingsLoaded = window.am.getSettings().then(
    (settings) => {
      settingsSaver.confirm(settings)
      useStore.setState({ settings })
    },
    () => undefined
  )
  const offUsage = window.am.onUsage((usage) => useStore.setState({ usage }))
  const offUpdate = window.am.onUpdate((update) => useStore.setState({ update }))
  // the tray menu or a notification: main has started the check, the settings show it
  const offShowUpdates = window.am.onShowUpdates(() =>
    useStore.getState().setSettingsOpen(true, 'updates')
  )
  void window.am.getUpdate().then(
    (update) => useStore.setState({ update }),
    () => undefined
  )
  void window.am.getUsage().then(
    // a figure pushed while this was on its way is the newer one
    (usage) => useStore.setState((s) => ({ usage: s.usage ?? usage })),
    () => undefined
  )
  void window.am
    .listSessions()
    .then(async (list) => {
      list.forEach((info) => addSession(info))
      // The sessions are started at the grid of the font size set, so that is needed first.
      await settingsLoaded
      // Reopen last run's sessions (main does this once per run, and only if the setting is on).
      const { cols, rows } = colsRowsFor(paneInnerSize('full', useStore.getState().area))
      return window.am.restoreSessions(cols, rows)
    })
    .then((restored) => {
      restored.sessions.forEach((info) => addSession(info))
      if (restored.skipped.length > 0)
        useStore.setState({
          error: `Could not reopen ${restored.skipped.length === 1 ? 'a session' : `${restored.skipped.length} sessions`}: folder not found (${restored.skipped.join(', ')})`
        })
    })
    .catch((e: unknown) => console.error('could not load sessions', e))
    .finally(() => {
      restored = true
      openRequested()
    })
  void useStore.getState().loadDirs()
  // Ctrl+Tab and Ctrl+Shift+Tab step through the sessions like tabs. The key is taken before
  // the terminal sees it. While a dialog is open nothing is stepped and the key is the
  // dialog's, unless the keyboard has wandered into a terminal: the agent never gets it.
  const onCycleKey = (e: KeyboardEvent): void => {
    const step = sessionCycleStep(e)
    if (step === null) return
    const s = useStore.getState()
    const dialog = !!(s.confirm || s.shutdown || s.settingsOpen || s.launcherOpen)
    const inTerminal = e.target instanceof Element && e.target.closest('.xterm') !== null
    if (dialog && !inTerminal) return
    e.preventDefault()
    e.stopPropagation()
    if (dialog) return
    const id = cycleTarget(s.layout, s.order, step)
    if (id) s.dispatchLayout({ type: 'pick', id })
  }
  window.addEventListener('keydown', onCycleKey, true)
  return () => {
    window.removeEventListener('keydown', onCycleKey, true)
    offFontSize()
    offUpdated()
    offRemoved()
    offConfirm()
    offShutdown()
    offCliOpen()
    offReveal()
    offUsage()
    offUpdate()
    offShowUpdates()
  }
}
