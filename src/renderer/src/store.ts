import { create } from 'zustand'
import { initialLayout, reduceLayout, type Layout, type LayoutAction } from '@shared/layout'
import type { DirEntry, LaunchMode, SessionId, SessionInfo } from '@shared/types'
import { colsRowsFor, terminals } from './terminal/registry'
import { paneInnerSize, TITLE_BAR_H, TOOLBAR_H, type Area } from './geometry'

type Size = { width: number; height: number }

interface Store {
  sessions: Record<SessionId, SessionInfo>
  order: SessionId[]
  layout: Layout
  dirs: DirEntry[]
  launcherOpen: boolean
  error: string | null
  /** The stage (below the toolbar) in px; geometry is computed against it. */
  area: Area
  /** Size each terminal was last fitted to (its pty size), mirrored from the registry. */
  natural: Record<SessionId, Size>
  dispatchLayout(a: LayoutAction): void
  /** Upsert a session; a new one gets a terminal sized for the full pane. */
  addSession(info: SessionInfo): void
  removeSession(id: SessionId): void
  setArea(area: Area): void
  setLauncherOpen(open: boolean): void
  setError(error: string | null): void
  /** Replace the directory list and persist it. */
  saveDirs(dirs: DirEntry[]): void
  /** Start a session in a saved directory; on success it opens focused, on failure shows the error. */
  launch(dirId: string, mode: LaunchMode): Promise<void>
  /** Fit a terminal (and its pty) to a pane's inner size. No-op when already that size. */
  fitPane(id: SessionId, width: number, height: number): void
}

function initialArea(): Area {
  return { w: window.innerWidth, h: Math.max(1, window.innerHeight - TITLE_BAR_H - TOOLBAR_H) }
}

export const useStore = create<Store>()((set, get) => ({
  sessions: {},
  order: [],
  layout: initialLayout,
  dirs: [],
  launcherOpen: false,
  error: null,
  area: initialArea(),
  natural: {},

  dispatchLayout: (a) => set((s) => ({ layout: reduceLayout(s.layout, a) })),

  addSession: (info) => {
    const isNew = !(info.id in get().sessions)
    set((s) => ({
      sessions: { ...s.sessions, [info.id]: info },
      order: s.order.includes(info.id) ? s.order : [...s.order, info.id]
    }))
    if (!isNew) return
    const size = paneInnerSize('full', get().area)
    terminals.create(info.id, size)
    // Give the xterm the same grid as the pty from the start, so tiles draw correctly
    // before the session is ever focused. This is the full-pane size, never a tile size.
    get().fitPane(info.id, size.width, size.height)
  },

  removeSession: (id) => {
    set((s) => {
      const sessions = { ...s.sessions }
      delete sessions[id]
      const natural = { ...s.natural }
      delete natural[id]
      return {
        sessions,
        natural,
        order: s.order.filter((x) => x !== id),
        layout: reduceLayout(s.layout, { type: 'remove', id })
      }
    })
    terminals.dispose(id)
  },

  setArea: (area) => {
    const cur = get().area
    if (cur.w !== area.w || cur.h !== area.h) set({ area })
  },

  setLauncherOpen: (open) => set({ launcherOpen: open }),
  setError: (error) => set({ error }),

  saveDirs: (dirs) => {
    set({ dirs })
    window.am
      .saveDirs(dirs)
      .catch((e: unknown) => set({ error: `Could not save the directory list: ${String(e)}` }))
  },

  launch: async (dirId, mode) => {
    const { cols, rows } = colsRowsFor(paneInnerSize('full', get().area))
    let result: Awaited<ReturnType<typeof window.am.launch>>
    try {
      result = await window.am.launch(dirId, mode, cols, rows)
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

/** Wire the store to the preload API and load the initial state. Returns an unsubscribe. */
export function initStore(): () => void {
  const { addSession, removeSession } = useStore.getState()
  const offUpdated = window.am.onUpdated((info) => addSession(info))
  const offRemoved = window.am.onRemoved((id) => removeSession(id))
  void window.am.listSessions().then((list) => list.forEach((info) => addSession(info)))
  void window.am.listDirs().then((dirs) => useStore.setState({ dirs }))
  return () => {
    offUpdated()
    offRemoved()
  }
}
