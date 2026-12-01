import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import { ownerOf } from '../annotations/track-annotations';
import { registerJudgementPort } from '../annotations/track-judgement';
import { ann, ids, linkState, track, useTimers } from './helpers/track-annotations-stub';

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  useTimers();
});

afterEach(() => {
  vi.useRealTimers();
  warn.mockRestore();
});

describe('TrackAnnotations: moves between tracks', () => {
  it('two crossing waiting moves settle without recursion; both are refused and dropped', () => {
    const mx = ann('x', 1, 2, 'mx');
    const hy = ann('y', 3, 4, 'hy');
    const my = ann('y', 5, 6, 'my');
    const hx = ann('x', 7, 8, 'hx');
    const a = track(mx, hy);
    const b = track(my, hx);
    a.owner.list();
    b.owner.list();
    b.host.append(mx);
    a.host.append(my);
    expect(() => a.owner.list()).not.toThrow();
    expect(ids(a.owner)).toEqual(['x', 'y']);
    vi.runAllTimers();
    expect(vi.getTimerCount()).toBe(0);
    expect(a.owner.list()).toEqual([{ id: 'y', start: 3, end: 4, lines: ['hy'] }]);
    expect(b.owner.list()).toEqual([{ id: 'x', start: 7, end: 8, lines: ['hx'] }]);
    expect([mx.detachedFlag, my.detachedFlag]).toEqual([true, true]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('a swap of two same-id elements between two tracks completes at the judgement (R12)', () => {
    const ea = ann('x', 1, 2, 'A');
    const eb = ann('x', 3, 4, 'B');
    const a = track(ea);
    const b = track(eb);
    a.owner.list();
    b.owner.list();
    b.host.append(ea);
    a.host.append(eb);
    // Until the judgement each move waits: each store keeps its annotation.
    expect(a.owner.list()).toEqual([{ id: 'x', start: 1, end: 2, lines: ['A'] }]);
    vi.runAllTimers();
    expect(a.owner.list()).toEqual([{ id: 'x', start: 3, end: 4, lines: ['B'] }]);
    expect(b.owner.list()).toEqual([{ id: 'x', start: 1, end: 2, lines: ['A'] }]);
    expect(ownerOf(ea)).toBe(b.owner);
    expect(ownerOf(eb)).toBe(a.owner);
    expect(warn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an id change made before a move is applied in the new track, in one commit (R1)', () => {
    const el = ann('x', 1, 2);
    const a = track(el);
    const b = track();
    a.owner.list();
    b.owner.list();
    const commits: string[][] = [];
    b.owner.subscribe(() => commits.push(b.owner.list().map((x) => x.id)));
    const renames: Array<[string, string][]> = [];
    b.owner.onIdsChanged(({ renamed }) => renames.push([...renamed]));
    el.id = 'b';
    b.host.append(el);
    expect(ids(b.owner)).toEqual(['b']);
    expect(commits).toEqual([['b']]);
    // `x` was never this track's id: no rename to report.
    expect(renames).toEqual([]);
    expect(b.owner.liveData(el)?.id).toBe('b');
    expect(a.owner.list()).toEqual([]);
  });

  it('a removed id that an entering element took and gave up is reported removed, not renamed', () => {
    const own = ann('x', 1, 2, 'own');
    const a = track(own, ann('k', 5, 6));
    const moved = ann('x', 3, 4, 'moved');
    const b = track(moved);
    a.owner.list();
    b.owner.list();
    a.owner.selectedId = 'x';
    const changes: Array<{ renamed: [string, string][]; removed: string[] }> = [];
    a.owner.onIdsChanged(({ renamed, removed }) =>
      changes.push({ renamed: [...renamed], removed: [...removed] })
    );
    own.remove();
    moved.id = 'b';
    a.host.append(moved);
    expect(a.owner.list().map((x) => x.id + ':' + x.lines[0])).toEqual(['b:moved', 'k:text']);
    expect(changes).toEqual([{ renamed: [], removed: ['x'] }]);
    // The holder rule: the selected annotation left; the one that moved in is not it.
    expect(a.owner.selectedId).toBeNull();
  });

  it('a track registers its judgement port once', () => {
    const { owner } = track();
    expect(() =>
      registerJudgementPort(owner, {} as Parameters<typeof registerJudgementPort>[1])
    ).toThrow(/once/);
  });

  it('a move carries the values the old track puts back in onBeforeRemove (a drag cancel)', () => {
    const el = ann('m', 1, 2);
    const a = track(el);
    const b = track();
    a.owner.list();
    b.owner.list();
    // A drag moved the edge to 1.5; the cancel in onBeforeRemove puts it back to 1.
    a.owner.request(el, { start: 1.5 });
    a.owner.onBeforeRemove(() =>
      a.owner.write((current) => current.map((x) => (x.id === 'm' ? { ...x, start: 1 } : x)))
    );
    b.host.append(el);
    expect(b.owner.list()).toEqual([{ id: 'm', start: 1, end: 2, lines: ['text'] }]);
  });

  it('a take-over a page subscriber makes possible during the dry run is still released', () => {
    // B's own `x` waits to move into D; B's child e2 (live in A as x) waits behind it.
    const e1 = ann('k', 1, 2, 'e1');
    const e2 = ann('x', 3, 4, 'e2');
    const a = track(e1, e2);
    const mover = ann('x', 5, 6, 'mover');
    const b = track(mover);
    const holder = ann('x', 7, 8, 'holder');
    const d = track(holder);
    a.owner.list();
    b.owner.list();
    d.owner.list();
    d.host.append(mover);
    b.owner.list();
    // A drag on e2 moved its start; A's drag handler puts edges back in onBeforeRemove.
    a.owner.request(e2, { start: 3.5 });
    const released: string[][] = [];
    a.owner.onBeforeRemove((removed) => {
      released.push([...removed]);
      if (removed.has('x')) {
        a.owner.write((current) => current.map((n) => (n.id === 'x' ? { ...n, start: 3 } : n)));
      }
      if (removed.has('k')) {
        a.owner.write((current) => current.map((n) => (n.id === 'k' ? { ...n, end: 2 } : n)));
      }
    });
    // During the cancel's notification a page subscriber frees `x` in D and reads D:
    // D takes B's mover, and B's `x` leaves while B is still flushing.
    let done = false;
    a.owner.subscribe(() => {
      if (done) return;
      done = true;
      holder.remove();
      d.owner.list();
    });
    b.host.append(e1, e2);
    expect(b.owner.list().map((n) => `${n.id}:${n.lines[0]}:${n.start}`)).toEqual([
      'k:e1:1',
      'x:e2:3',
    ]);
    expect(released).toEqual([['k'], ['x']]);
    expect(a.owner.list()).toEqual([]);
    expect(d.owner.list().map((n) => n.lines[0])).toEqual(['mover']);
    expect(ownerOf(e2)).toBe(b.owner);
    expect(ownerOf(mover)).toBe(d.owner);
    // B does not keep the taken mover as a move of its own: its judgement settles.
    vi.runAllTimers();
    expect(vi.getTimerCount()).toBe(0);
    expect(b.owner.list().map((n) => n.id)).toEqual(['k', 'x']);
  });

  it('an old-track onBeforeRemove write to the new store survives the take-over (fix 6)', () => {
    const el = ann('m', 1, 2);
    const a = track(el);
    const b = track(ann('k', 5, 6));
    a.owner.list();
    b.owner.list();
    a.owner.onBeforeRemove(() =>
      b.owner.write((current) => current.map((x) => (x.id === 'k' ? { ...x, end: 9 } : x)))
    );
    b.host.append(el);
    expect(b.owner.list()).toEqual([
      { id: 'm', start: 1, end: 2, lines: ['text'] },
      { id: 'k', start: 5, end: 9, lines: ['text'] },
    ]);
  });

  it('a subscriber that moves the element back during a take-over leaves one link', async () => {
    const el = ann('x', 1, 2);
    const a = track(el);
    const b = track();
    a.owner.list();
    b.owner.list();
    let done = false;
    b.owner.subscribe(() => {
      if (done) return;
      done = true;
      a.host.append(el);
      a.owner.list();
    });
    b.host.append(el);
    b.owner.list();
    await Promise.resolve();
    expect(ids(a.owner)).toEqual(['x']);
    expect(ids(b.owner)).toEqual([]);
    expect(ownerOf(el)).toBe(a.owner);
  });

  it('a re-key waiting on an annotation that moved away is applied without a read', async () => {
    const mover = ann('a', 1, 2);
    const stayer = ann('b', 3, 4, 'stayer');
    const a = track(mover, stayer);
    const b = track();
    a.owner.list();
    b.owner.list();
    // The read sees the move out first: `a` still waits for the other track then.
    stayer.id = 'a';
    b.host.append(mover);
    a.owner.list();
    const listener = vi.fn();
    a.owner.subscribe(listener);
    await Promise.resolve();
    await Promise.resolve();
    expect(listener).toHaveBeenCalled();
    expect(a.owner.list()).toEqual([{ id: 'a', start: 3, end: 4, lines: ['stayer'] }]);
  });

  it('a waiting move that then leaves every track is a removal from the old track', async () => {
    const el = ann('x', 1, 2);
    const a = track(el);
    const b = track(ann('x', 5, 6));
    a.owner.list();
    b.owner.list();
    b.host.append(el);
    a.owner.list();
    expect(ids(a.owner)).toEqual(['x']);
    el.remove();
    // The new track's observer sees it leave and tells the old one; its next read applies it.
    await Promise.resolve();
    expect(a.owner.list()).toEqual([]);
    expect(ownerOf(el)).toBeNull();
  });

  it('an element refused in one track and entered in another is no longer detached there', () => {
    const holder = ann('c', 0, 1);
    const dup = ann('c', 2, 3);
    const a = track(holder, dup);
    const b = track();
    a.owner.list();
    b.owner.list();
    vi.runAllTimers();
    expect(dup.detachedFlag).toBe(true);
    b.host.append(dup);
    expect(ids(b.owner)).toEqual(['c']);
    expect(dup.detachedFlag).toBe(false);
    // Back in the first track before it read: a move, judged again, not a reorder.
    a.host.append(dup);
    a.owner.list();
    vi.runAllTimers();
    expect(vi.getTimerCount()).toBe(0);
    expect(b.owner.list()).toEqual([]);
    expect(linkState(a.owner, dup)).toBe('detached');
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('TrackAnnotations: text after a stash', () => {
  it('a text change after a removal a read applied is kept on a return (same track)', () => {
    const el = ann('m', 1, 2, 'old');
    const { host, owner } = track(el);
    owner.list();
    el.remove();
    owner.list();
    host.append(el);
    el.textContent = 'new';
    expect(owner.list()[0].lines).toEqual(['new']);
  });

  it('a text change while stashed in a fragment enters with the element, read or not', () => {
    for (const withRead of [false, true]) {
      const el = ann('m', 1, 2, 'old');
      const a = track(el);
      const b = track();
      a.owner.list();
      b.owner.list();
      const fragment = document.createDocumentFragment();
      fragment.append(el);
      if (withRead) a.owner.list();
      el.textContent = 'new';
      b.host.append(fragment);
      expect(b.owner.list()).toEqual([{ id: 'm', start: 1, end: 2, lines: ['new'] }]);
    }
  });

  it('a stashed element waiting in another track reads its new text', () => {
    const el = ann('m', 1, 2, 'old');
    const a = track(el);
    const b = track(ann('m', 5, 6));
    a.owner.list();
    b.owner.list();
    el.remove();
    a.owner.list();
    b.host.append(el);
    el.textContent = 'new';
    expect(b.owner.liveData(el)?.lines).toEqual(['new']);
  });

  it('a text change made while the element was in another track is applied on its return', () => {
    const el = ann('m', 1, 2, 'old');
    const a = track(el);
    const b = track();
    a.owner.list();
    b.host.append(el);
    el.textContent = 'new';
    a.host.append(el);
    expect(a.owner.list()[0].lines).toEqual(['new']);
  });
});

describe('TrackAnnotations: the judgement', () => {
  it('a replacement made during the judgement is judged in a later task, not refused (fix 5)', async () => {
    let readyState: DocumentReadyState = 'loading';
    const spy = vi.spyOn(document, 'readyState', 'get').mockImplementation(() => readyState);
    try {
      const holder = ann('h', 0, 1, 'holder');
      const { host, owner } = track(holder, ann('z', 5, 6, 'last'));
      owner.list();
      readyState = 'interactive';
      const fresh = ann('h', 7, 8, 'fresh');
      let done = false;
      owner.subscribe(() => {
        if (done) return;
        done = true;
        host.append(fresh);
        queueMicrotask(() => holder.remove());
      });
      vi.advanceTimersByTime(0);
      await Promise.resolve();
      await Promise.resolve();
      vi.runAllTimers();
      expect(fresh.detachedFlag).toBe(false);
      expect(owner.list().map((a) => a.lines[0])).toEqual(['last', 'fresh']);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('a change made during the judgement in a track that joins it is judged later', async () => {
    let readyState: DocumentReadyState = 'complete';
    const spy = vi.spyOn(document, 'readyState', 'get').mockImplementation(() => readyState);
    try {
      const b = track(ann('x', 0, 1, 'hx'), ann('y', 2, 3, 'hy'));
      const mover = ann('y', 4, 5, 'mover');
      const c = track(mover);
      b.owner.list();
      c.owner.list();
      // C: a child the parser may still fill, and a move waiting in B; C's judgement joins B.
      readyState = 'loading';
      c.host.append(ann('p', 6, 7, 'p'));
      b.host.append(mover);
      c.owner.list();
      b.owner.list();
      readyState = 'interactive';
      const dup = ann('x', 8, 9, 'dup');
      let done = false;
      c.owner.subscribe(() => {
        if (done) return;
        done = true;
        b.host.append(dup);
        b.owner.list();
      });
      vi.advanceTimersToNextTimer();
      // The judgement's task: the page's change waits, no refusal, no warning about it.
      expect(linkState(b.owner, dup)).toBe('pending');
      expect(warn.mock.calls.filter(([m]) => String(m).includes('"x"'))).toEqual([]);
      await Promise.resolve();
      vi.runAllTimers();
      expect(linkState(b.owner, dup)).toBe('detached');
      expect(dup.detachedFlag).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('an element refused in two tracks in turn keeps its flag with the track it is in', () => {
    const dup = ann('x', 8, 9, 'dup');
    const a = track(ann('x', 0, 1), dup);
    const b = track(ann('x', 2, 3));
    a.owner.list();
    b.owner.list();
    vi.runAllTimers();
    b.host.append(dup);
    b.owner.list();
    vi.runAllTimers();
    expect(linkState(b.owner, dup)).toBe('detached');
    // Back in the first track: refused there again, not skipped as a stale refusal.
    a.host.append(dup);
    a.owner.list();
    b.owner.list();
    vi.runAllTimers();
    expect(linkState(a.owner, dup)).toBe('detached');
    expect(dup.detachedFlag).toBe(true);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('a detached element reordered within its track stays detached, with no second warning (R13)', () => {
    const holder = ann('x', 1, 2);
    const dup = ann('x', 3, 4);
    const other = ann('o', 5, 6);
    const { host, owner } = track(holder, other);
    owner.list();
    host.insertBefore(dup, other);
    owner.list();
    vi.runAllTimers();
    expect(warn).toHaveBeenCalledTimes(1);
    host.appendChild(dup);
    owner.list();
    vi.runAllTimers();
    expect(linkState(owner, dup)).toBe('detached');
    expect(dup.detachedFlag).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a commit that throws puts links and selection back and is tried again (fix 8)', () => {
    const a = ann('a', 1, 2);
    const { host, owner } = track(a);
    owner.selectedId = 'a';
    const selections: Array<string | null> = [];
    host.addEventListener('daw-annotation-select', (e) =>
      selections.push((e as CustomEvent).detail.annotation?.id ?? null)
    );
    const bad = ann('bad', 0, 1);
    bad.setAttribute('start', 'not a number');
    host.append(bad);
    a.remove();
    expect(() => owner.list()).toThrow(TypeError);
    // Nothing of the failed flush stays: `a` is still linked, `bad` is not, no event.
    expect(ownerOf(a)).toBe(owner);
    expect(ownerOf(bad)).toBeNull();
    expect(selections).toEqual([]);
    bad.remove();
    expect(owner.list()).toEqual([]);
    expect(ownerOf(a)).toBeNull();
    expect(owner.selectedId).toBeNull();
    expect(selections).toEqual([null]);
  });
});
