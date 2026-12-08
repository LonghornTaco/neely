import { describe, it, expect } from 'vitest';
import { reduceLayout, initialLayout, paneIds, targetId, activeId, type Layout } from './layout';
import type { SessionId, Side } from './types';

const [a, b, c] = ['a', 'b', 'c'];
const g: Layout = { mode: 'grid' };
const full = (id: SessionId): Layout => ({ mode: 'full', id });
const split = (left: SessionId | null, right: SessionId | null, active: Side): Layout => ({
  mode: 'split', left, right, active
});

describe('reduceLayout', () => {
  it('reveal shows a session like a pick does', () => {
    expect(reduceLayout(g, { type: 'reveal', id: a })).toEqual(full(a));
    expect(reduceLayout(full(a), { type: 'reveal', id: b })).toEqual(full(b));
    expect(reduceLayout(split(a, b, 'left'), { type: 'reveal', id: c })).toEqual(split(c, b, 'left'));
  });
  it('reveal gives the keyboard to a session that is in the other split pane', () => {
    expect(reduceLayout(split(a, b, 'left'), { type: 'reveal', id: b })).toEqual(split(a, b, 'right'));
    expect(reduceLayout(split(a, b, 'right'), { type: 'reveal', id: b })).toEqual(split(a, b, 'right'));
  });
  it('pick on grid -> full', () => expect(reduceLayout(g, { type: 'pick', id: a })).toEqual(full(a)));
  it('pick on full -> full(other)', () => expect(reduceLayout(full(a), { type: 'pick', id: b })).toEqual(full(b)));
  it('pick fills empty active slot', () =>
    expect(reduceLayout(split(a, null, 'right'), { type: 'pick', id: c })).toEqual(split(a, c, 'right')));
  it('pick replaces active slot', () =>
    expect(reduceLayout(split(a, b, 'left'), { type: 'pick', id: c })).toEqual(split(c, b, 'left')));
  it('pick of a shown pane is unchanged (split)', () =>
    expect(reduceLayout(split(a, b, 'left'), { type: 'pick', id: b })).toEqual(split(a, b, 'left')));
  it('pick of the shown session is unchanged (full)', () =>
    expect(reduceLayout(full(a), { type: 'pick', id: a })).toEqual(full(a)));
  it('dock left on full', () =>
    expect(reduceLayout(full(a), { type: 'dock', side: 'left' })).toEqual(split(a, null, 'right')));
  it('dock right on full', () =>
    expect(reduceLayout(full(a), { type: 'dock', side: 'right' })).toEqual(split(null, a, 'left')));
  it('dock right on split swaps', () =>
    expect(reduceLayout(split(a, b, 'left'), { type: 'dock', side: 'right' })).toEqual(split(b, a, 'right')));
  it('dock left on split(a,b,left) unchanged', () =>
    expect(reduceLayout(split(a, b, 'left'), { type: 'dock', side: 'left' })).toEqual(split(a, b, 'left')));
  it('dock right on split(a,null,right) moves target a', () =>
    expect(reduceLayout(split(a, null, 'right'), { type: 'dock', side: 'right' })).toEqual(split(null, a, 'right')));
  it('full on split -> active', () =>
    expect(reduceLayout(split(a, b, 'right'), { type: 'full' })).toEqual(full(b)));
  it('full on split with empty active -> other', () =>
    expect(reduceLayout(split(a, null, 'right'), { type: 'full' })).toEqual(full(a)));
  it('activate', () =>
    expect(reduceLayout(split(a, b, 'left'), { type: 'activate', side: 'right' })).toEqual(split(a, b, 'right')));
  it('back on any -> grid', () => {
    for (const l of [g, full(a), split(a, b, 'left')]) expect(reduceLayout(l, { type: 'back' })).toEqual(g);
  });
  it('remove on full', () => expect(reduceLayout(full(a), { type: 'remove', id: a })).toEqual(g));
  it('remove on full of other is unchanged', () =>
    expect(reduceLayout(full(a), { type: 'remove', id: b })).toEqual(full(a)));
  it('remove a on split(a,b) -> full(b)', () =>
    expect(reduceLayout(split(a, b, 'left'), { type: 'remove', id: a })).toEqual(full(b)));
  it('remove only occupant of split -> grid', () =>
    expect(reduceLayout(split(a, null, 'right'), { type: 'remove', id: a })).toEqual(g));
  it('remove unknown on split unchanged', () =>
    expect(reduceLayout(split(a, b, 'left'), { type: 'remove', id: c })).toEqual(split(a, b, 'left')));
  it('dock / full / activate on grid unchanged', () => {
    expect(reduceLayout(g, { type: 'dock', side: 'left' })).toEqual(g);
    expect(reduceLayout(g, { type: 'full' })).toEqual(g);
    expect(reduceLayout(g, { type: 'activate', side: 'left' })).toEqual(g);
  });
  it('activate on full unchanged', () =>
    expect(reduceLayout(full(a), { type: 'activate', side: 'left' })).toEqual(full(a)));
});

describe('helpers', () => {
  it('initialLayout is grid', () => expect(initialLayout).toEqual(g));
  it('paneIds', () => {
    expect(paneIds(g)).toEqual([]);
    expect(paneIds(full(a))).toEqual([a]);
    expect(paneIds(split(null, b, 'left'))).toEqual([b]);
    expect(paneIds(split(a, b, 'left'))).toEqual([a, b]);
  });
  it('targetId', () => {
    expect(targetId(g)).toBeNull();
    expect(targetId(full(a))).toBe(a);
    expect(targetId(split(a, b, 'right'))).toBe(b);
    expect(targetId(split(a, null, 'right'))).toBe(a);
  });
  it('activeId', () => {
    expect(activeId(g)).toBeNull();
    expect(activeId(full(a))).toBe(a);
    expect(activeId(split(a, b, 'right'))).toBe(b);
    expect(activeId(split(a, null, 'right'))).toBeNull();
    expect(activeId(split(a, null, 'left'))).toBe(a);
  });
});
