import type { SessionId, Side } from './types';

export type Layout =
  | { mode: 'grid' }
  | { mode: 'full'; id: SessionId }
  | { mode: 'split'; left: SessionId | null; right: SessionId | null; active: Side };

export type LayoutAction =
  | { type: 'pick'; id: SessionId }
  | { type: 'reveal'; id: SessionId }
  | { type: 'dock'; side: Side }
  | { type: 'full' }
  | { type: 'activate'; side: Side }
  | { type: 'back' }
  | { type: 'remove'; id: SessionId };

export const initialLayout: Layout = { mode: 'grid' };

const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');

export function paneIds(l: Layout): SessionId[] {
  if (l.mode === 'full') return [l.id];
  if (l.mode === 'split') return [l.left, l.right].filter((x): x is SessionId => x !== null);
  return [];
}

export function targetId(l: Layout): SessionId | null {
  if (l.mode === 'full') return l.id;
  if (l.mode === 'split') return l[l.active] ?? l[other(l.active)];
  return null;
}

/** The session in the active slot: full -> its id; split -> the active side (may be empty). */
export function activeId(l: Layout): SessionId | null {
  if (l.mode === 'full') return l.id;
  if (l.mode === 'split') return l[l.active];
  return null;
}

export function reduceLayout(l: Layout, a: LayoutAction): Layout {
  switch (a.type) {
    case 'back':
      return initialLayout;
    case 'pick':
      if (l.mode === 'grid') return { mode: 'full', id: a.id };
      if (paneIds(l).includes(a.id)) return l;
      if (l.mode === 'full') return { mode: 'full', id: a.id };
      return { ...l, [l.active]: a.id };
    case 'reveal': {
      // Like a pick, and the session also gets the keyboard when it is already in a split pane.
      const shown = reduceLayout(l, { type: 'pick', id: a.id });
      if (shown.mode !== 'split' || shown[shown.active] === a.id) return shown;
      return { ...shown, active: other(shown.active) };
    }
    case 'activate':
      return l.mode === 'split' ? { ...l, active: a.side } : l;
    case 'full': {
      if (l.mode !== 'split') return l;
      const t = targetId(l);
      return t === null ? initialLayout : { mode: 'full', id: t };
    }
    case 'dock': {
      if (l.mode === 'grid') return l;
      if (l.mode === 'full') {
        return a.side === 'left'
          ? { mode: 'split', left: l.id, right: null, active: 'right' }
          : { mode: 'split', left: null, right: l.id, active: 'left' };
      }
      const t = targetId(l);
      if (t === null || l[a.side] === t) return l;
      return { mode: 'split', left: l.right, right: l.left, active: a.side };
    }
    case 'remove': {
      if (l.mode === 'full') return l.id === a.id ? initialLayout : l;
      if (l.mode === 'split') {
        if (!paneIds(l).includes(a.id)) return l;
        const rest = paneIds(l).filter((x) => x !== a.id);
        return rest.length === 0 ? initialLayout : { mode: 'full', id: rest[0] };
      }
      return l;
    }
  }
}
