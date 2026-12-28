import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import type { AnnotationData } from '@waveform-playlist/core';
import { ownerForHost, ownerOf } from '../annotations/track-annotations';
import { ann, ids, linkState, track, useTimers } from './helpers/track-annotations-stub';

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  warn.mockRestore();
});

describe('TrackAnnotations: entry and reads', () => {
  it('appendChild then list() includes the child synchronously', () => {
    const { host, owner } = track();
    expect(owner.list()).toEqual([]);
    const el = ann('a', 1, 2, 'one');
    host.appendChild(el);
    expect(owner.list()).toEqual([{ id: 'a', start: 1, end: 2, lines: ['one'] }]);
    expect(linkState(owner, el)).toBe('live');
    expect(ownerOf(el)).toBe(owner);
    expect(ownerForHost(host)).toBe(owner);
  });

  it('the first flush enters the children the host already has, in start order', () => {
    const { owner } = track(ann('b', 5, 6), ann('a', 1, 2));
    expect(ids(owner)).toEqual(['a', 'b']);
  });

  it('a child the parser may still be filling waits for the timer, re-scheduled while loading', () => {
    useTimers();
    let readyState: DocumentReadyState = 'loading';
    const spy = vi.spyOn(document, 'readyState', 'get').mockImplementation(() => readyState);
    try {
      const { host, owner } = track(ann('a', 0, 1));
      const last = ann('b', 1, 2, 'partial');
      host.append(last);
      // `a` is no longer the last node; `b` is, and the host has no following sibling.
      expect(ids(owner)).toEqual(['a']);
      const listener = vi.fn();
      owner.subscribe(listener);
      vi.advanceTimersByTime(0);
      expect(listener).not.toHaveBeenCalled();
      readyState = 'interactive';
      // The judgement re-scheduled itself; it enters the child with no read in between.
      vi.advanceTimersByTime(1);
      expect(listener).toHaveBeenCalledTimes(1);
      spy.mockRestore();
      expect(owner.list().map((x) => x.lines)).toEqual([['text'], ['partial']]);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('a <daw-annotation> under a wrapper stays pending', () => {
    const inner = ann('a', 1, 2);
    const wrapper = document.createElement('div');
    wrapper.append(inner);
    const { owner } = track(wrapper);
    expect(owner.list()).toEqual([]);
    expect(linkState(owner, inner)).toBe('pending');
    expect(ownerOf(inner)).toBeNull();
  });

  it('textContent change is a request at the next flush, and a read sees it', () => {
    const el = ann('a', 1, 2, 'one');
    const { owner } = track(el);
    owner.list();
    el.textContent = 'new';
    expect(owner.liveData(el)?.lines).toEqual(['new']);
    (el.firstChild as Text).data = 'y\nz';
    expect(owner.list()[0].lines).toEqual(['y', 'z']);
  });

  it('setting the same text is no request: a library edit of the lines stays', () => {
    const el = ann('a', 1, 2, 'one');
    const { owner } = track(el);
    owner.write((current) => current.map((a) => ({ ...a, lines: ['edited'] })));
    const before = owner.list();
    el.textContent = 'one';
    expect(owner.list()).toBe(before);
    expect(owner.list()[0].lines).toEqual(['edited']);
  });

  it('the view getAnnotations is frozen and stable until a change', () => {
    const el = ann('a', 1, 2, 'one');
    const { host, owner } = track(el);
    const first = owner.view.getAnnotations();
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first[0])).toBe(true);
    expect(Object.isFrozen(first[0].lines)).toBe(true);
    expect(owner.view.getAnnotations()).toBe(first);
    // Its own copy: core freezes its array outside production (here too, with no bundler).
    expect(first).not.toBe(owner.list());
    host.append(ann('b', 3, 4));
    const second = owner.view.getAnnotations();
    expect(second).not.toBe(first);
    expect(second.map((a) => a.id)).toEqual(['a', 'b']);
    owner.request(el, { start: 0.5 });
    expect(owner.view.getAnnotations()).not.toBe(second);
  });

  it('a flush inside a store subscriber does not nest', () => {
    const { host, owner } = track();
    owner.list();
    const seen: string[][] = [];
    owner.subscribe(() => seen.push(owner.list().map((a) => a.id)));
    host.append(ann('a', 1, 2), ann('b', 3, 4));
    expect(ids(owner)).toEqual(['a', 'b']);
    expect(seen).toEqual([['a', 'b']]);
  });

  it('observer keeps running while the host is disconnected', async () => {
    const { host, owner } = track();
    owner.list();
    const listener = vi.fn();
    owner.subscribe(listener);
    host.append(ann('a', 1, 2));
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);

    document.body.append(host);
    host.remove();
    host.append(ann('b', 3, 4));
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(ids(owner)).toEqual(['a', 'b']);
  });
});

describe('TrackAnnotations: requests and library writes', () => {
  it('request changes the linked annotation and keeps start order', () => {
    const a = ann('a', 1, 2);
    const b = ann('b', 3, 4);
    const { owner } = track(a, b);
    owner.list();
    // Both edges in one request: a moves past b without crossing it.
    owner.request(a, { start: 5, end: 6 });
    expect(owner.list()).toEqual([
      { id: 'b', start: 3, end: 4, lines: ['text'] },
      { id: 'a', start: 5, end: 6, lines: ['text'] },
    ]);
  });

  it('request sets and removes ticks; a null tick removes it', () => {
    const a = ann('a', 1, 2);
    const { owner } = track(a);
    owner.list();
    owner.request(a, { startBeat: 10 / 960, endBeat: 20 / 960 });
    expect(owner.list()).toEqual([
      { id: 'a', start: 1, end: 2, startBeat: 10 / 960, endBeat: 20 / 960, lines: ['text'] },
    ]);
    owner.request(a, { startBeat: null });
    expect('startBeat' in owner.list()[0]).toBe(false);
    expect(owner.list()[0].endBeat).toBe(20 / 960);
  });

  it('a request that would break a rule of the list changes nothing and warns at the end of the task (#960)', async () => {
    const a = ann('a', 1, 2);
    const b = ann('b', 3, 4);
    const { owner } = track(a, b);
    const before = owner.list();
    const task = () => new Promise((r) => setTimeout(r, 0));
    // Each request in a task of its own: a read keeps it waiting, the judgement refuses it.
    owner.request(a, { end: 3.5 });
    expect(owner.list()).toBe(before);
    expect(warn).not.toHaveBeenCalled();
    await task();
    owner.request(a, { start: 2.5 });
    await task();
    owner.request(b, { startBeat: 0, endBeat: 1 });
    await task();
    expect(owner.list()).toBe(before);
    expect(warn.mock.calls.map(([text]) => text)).toEqual([
      '[dawcore] daw-annotation "a": annotations "b" (3–4) and "a" (1–3.5) overlap; annotations may touch but not overlap. The change is refused.',
      '[dawcore] daw-annotation "a": annotation "a" ends before it starts (2.5–2). The change is refused.',
      '[dawcore] daw-annotation "b": annotation "b" is beat-based and "a" is seconds-based; the annotations of a list are all beat-based (startBeat and endBeat) or all seconds-based. The change is refused.',
    ]);
  });

  it('request does not flush, and is a no-op for an element that is not live here', () => {
    const a = ann('a', 1, 2);
    const { host, owner } = track(a);
    owner.list();
    const pending = ann('p', 0, 1);
    host.append(pending);
    owner.request(pending, { start: 9 });
    const other = track().owner;
    other.request(a, { start: 9 });
    expect(owner.list()).toEqual([
      { id: 'p', start: 0, end: 1, lines: ['text'] },
      { id: 'a', start: 1, end: 2, lines: ['text'] },
    ]);
  });

  it('an equal request commits nothing', () => {
    const a = ann('a', 1, 2);
    const { owner } = track(a);
    const before = owner.list();
    const listener = vi.fn();
    owner.subscribe(listener);
    owner.request(a, { start: 1, end: 2 });
    expect(listener).not.toHaveBeenCalled();
    expect(owner.list()).toBe(before);
  });

  it('write flushes first and keeps the list in start order', () => {
    const { host, owner } = track(ann('a', 1, 2));
    owner.list();
    host.append(ann('b', 3, 4));
    let seen: string[] = [];
    owner.write((current) => {
      seen = current.map((a) => a.id);
      return current.map((a) => (a.id === 'a' ? { ...a, start: 7, end: 8 } : a));
    });
    expect(seen).toEqual(['a', 'b']);
    expect(ids(owner)).toEqual(['b', 'a']);
  });
});

describe('TrackAnnotations: ids and the judgement', () => {
  it('replace-then-remove with a read in between enters the new element; no warning', () => {
    useTimers();
    const old = ann('x', 1, 2, 'old');
    const { host, owner } = track(old);
    owner.list();
    const fresh = ann('x', 3, 4, 'new');
    host.append(fresh);
    owner.list();
    expect(linkState(owner, fresh)).toBe('pending');
    old.remove();
    expect(owner.list()).toEqual([{ id: 'x', start: 3, end: 4, lines: ['new'] }]);
    vi.runAllTimers();
    expect(warn).not.toHaveBeenCalled();
    expect(fresh.detachedFlag).toBe(false);
    expect(linkState(owner, fresh)).toBe('live');
  });

  it('duplicate id is refused only at the judgement timer, with a warning naming the holder', () => {
    useTimers();
    const holder = ann('x', 1, 2, 'one');
    const { host, owner } = track(holder);
    owner.list();
    const dup = ann('x', 5, 6, 'two');
    host.append(dup);
    expect(ids(owner)).toEqual(['x']);
    expect(linkState(owner, dup)).toBe('pending');
    expect(warn).not.toHaveBeenCalled();
    expect(dup.detachedFlag).toBe(false);

    vi.runAllTimers();
    expect(dup.detachedFlag).toBe(true);
    expect(linkState(owner, dup)).toBe('detached');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      '[dawcore] daw-annotation "x": another <daw-annotation> in this track holds the id ("x") — not entered'
    );
    expect(owner.list()).toEqual([{ id: 'x', start: 1, end: 2, lines: ['one'] }]);

    // A detached element does not enter by itself when the id frees.
    holder.remove();
    expect(owner.list()).toEqual([]);
    vi.runAllTimers();
    expect(linkState(owner, dup)).toBe('detached');
    // Leaving the track clears the flag; coming back enters it.
    dup.remove();
    expect(linkState(owner, dup)).toBe('pending');
    expect(dup.detachedFlag).toBe(false);
    host.append(dup);
    expect(owner.list()).toEqual([{ id: 'x', start: 5, end: 6, lines: ['two'] }]);
  });

  it('a holder without an id attribute is named by its position', () => {
    useTimers();
    const holder = ann(null, 1, 2);
    const { host, owner } = track(ann('first', 0, 1), holder);
    owner.list();
    host.append(ann(holder.generatedId, 5, 6));
    owner.list();
    vi.runAllTimers();
    expect(warn).toHaveBeenCalledWith(
      `[dawcore] daw-annotation "${holder.generatedId}": another <daw-annotation> in this track holds the id ("position 2") — not entered`
    );
  });

  it('node reuse in one task re-keys without warning', () => {
    useTimers();
    const n1 = ann('a', 0, 1, 'A');
    const n2 = ann('b', 2, 3, 'B');
    const n3 = ann('c', 4, 5, 'C');
    const { owner } = track(n1, n2, n3);
    owner.list();
    owner.selectedId = 'b';
    const before: string[][] = [];
    owner.onBeforeRemove((removed) => before.push([...removed]));

    n1.id = 'b';
    owner.request(n1, { start: 1, end: 2 });
    n1.textContent = 'B';
    n2.id = 'c';
    // Into gaps: a request is judged against the list as it stands (#960).
    owner.request(n2, { end: 4 });
    owner.request(n2, { start: 3 });
    n2.textContent = 'C';
    n3.remove();

    expect(owner.list()).toEqual([
      { id: 'b', start: 1, end: 2, lines: ['B'] },
      { id: 'c', start: 3, end: 4, lines: ['C'] },
    ]);
    expect(owner.liveData(n1)?.id).toBe('b');
    expect(ownerOf(n3)).toBeNull();
    // The link of n3 ended (onBeforeRemove gets its old id), although 'c' is listed again.
    expect(before).toEqual([['c']]);
    // The selection stays on the id the final list still holds.
    expect(owner.selectedId).toBe('b');
    vi.runAllTimers();
    expect(warn).not.toHaveBeenCalled();
  });

  it('ids swapped in one task: the selection stays on its id (core rule, as in React)', () => {
    const n1 = ann('a', 0, 1, 'A');
    const n2 = ann('b', 2, 3, 'B');
    const { owner } = track(n1, n2);
    owner.list();
    owner.selectedId = 'a';
    n1.id = 'b';
    n2.id = 'a';
    expect(ids(owner)).toEqual(['b', 'a']);
    expect(owner.selectedId).toBe('a');
  });

  it('node reuse: the Tab stop memory stays on the id the final list still holds, as the selection does', () => {
    const n1 = ann('a', 0, 1, 'A');
    const n2 = ann('b', 2, 3, 'B');
    const n3 = ann('c', 4, 5, 'C');
    const { owner } = track(n1, n2, n3);
    owner.selectedId = 'b';
    owner.selectedId = null;
    expect(owner.lastSelectedId).toBe('b');
    n1.id = 'b';
    owner.request(n1, { start: 1, end: 2 });
    n2.id = 'c';
    owner.request(n2, { end: 4 });
    owner.request(n2, { start: 3 });
    n3.remove();
    expect(ids(owner)).toEqual(['b', 'c']);
    // renamed {a→b, b→c}: 'b' is still listed, so the memory keeps it.
    expect(owner.lastSelectedId).toBe('b');
  });

  it('a refused re-key warns at the judgement and succeeds once the id is free', () => {
    useTimers();
    const a = ann('a', 0, 1);
    const b = ann('b', 1, 2);
    const { owner } = track(a, b);
    owner.list();
    a.id = 'b';
    expect(ids(owner)).toEqual(['a', 'b']);
    expect(warn).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"b"');
    expect(owner.liveData(a)?.id).toBe('a');
    b.remove();
    expect(ids(owner)).toEqual(['b']);
    expect(owner.liveData(a)?.id).toBe('b');
  });

  it('onIdsChanged reports renames and removals after the flush', () => {
    const a = ann('a', 0, 1);
    const b = ann('b', 1, 2);
    const { owner } = track(a, b);
    owner.list();
    const changes: Array<{ renamed: [string, string][]; removed: string[] }> = [];
    owner.onIdsChanged(({ renamed, removed }) =>
      changes.push({ renamed: [...renamed], removed: [...removed] })
    );
    a.id = 'z';
    b.remove();
    owner.list();
    expect(changes).toEqual([{ renamed: [['a', 'z']], removed: ['b'] }]);
  });
});

describe('TrackAnnotations: selection', () => {
  it('the setter validates, dispatches a fresh copy on the host, and ignores an unknown id', () => {
    const { host, owner } = track(ann('a', 1, 2, 'one'));
    const events: CustomEvent[] = [];
    host.addEventListener('daw-annotation-select', (e) => events.push(e as CustomEvent));
    owner.selectedId = 'nope';
    expect(warn).toHaveBeenCalledWith(
      '[dawcore] daw-annotation-track: unknown annotation id "nope" — selection ignored'
    );
    expect(owner.selectedId).toBeNull();
    owner.selectedId = 'a';
    expect(owner.selectedId).toBe('a');
    expect(events).toHaveLength(1);
    expect(events[0].bubbles).toBe(true);
    expect(events[0].composed).toBe(true);
    const copy = events[0].detail.annotation as AnnotationData;
    expect(copy).toEqual({ id: 'a', start: 1, end: 2, lines: ['one'] });
    expect(Object.isFrozen(copy)).toBe(false);
    expect(copy).not.toBe(owner.list()[0]);
    owner.selectedId = 'a';
    expect(events).toHaveLength(1);
  });

  it('a true rename moves the selection; a removal clears it', () => {
    const a = ann('a', 1, 2);
    const { host, owner } = track(a);
    owner.selectedId = 'a';
    const events: Array<AnnotationData | null> = [];
    host.addEventListener('daw-annotation-select', (e) =>
      events.push((e as CustomEvent).detail.annotation)
    );
    a.id = 'renamed';
    expect(owner.selectedId).toBe('renamed');
    expect(events.map((e) => e?.id ?? null)).toEqual(['renamed']);
    a.remove();
    expect(owner.selectedId).toBeNull();
    expect(events.map((e) => e?.id ?? null)).toEqual(['renamed', null]);
  });

  it('a return to the track before the judgement selects again', () => {
    const el = ann('m', 1, 2);
    const { host, owner } = track(el);
    owner.selectedId = 'm';
    const holder = document.createDocumentFragment();
    holder.append(el);
    expect(owner.selectedId).toBeNull();
    host.append(el);
    expect(ids(owner)).toEqual(['m']);
    expect(owner.selectedId).toBe('m');
  });
});

describe('TrackAnnotations: removals and moves', () => {
  it('onBeforeRemove fires before the commit, with the old id', () => {
    const el = ann('a', 1, 2);
    const { host, owner } = track(el, ann('w', 3, 4));
    owner.list();
    // A waiting duplicate keeps every read flush busy: a nested read must still not flush.
    host.append(ann('w', 5, 6));
    owner.list();
    const seen: Array<{ ids: string[]; listed: string[] }> = [];
    owner.onBeforeRemove((removed) =>
      seen.push({ ids: [...removed], listed: owner.list().map((a) => a.id) })
    );
    el.remove();
    expect(ids(owner)).toEqual(['w']);
    expect(seen).toEqual([{ ids: ['a'], listed: ['a', 'w'] }]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a removal applied by a read keeps the values for a same-task move', () => {
    const el = ann('m', 1, 2, 'one');
    const a = track(el);
    a.owner.list();
    a.owner.request(el, { start: 5, end: 6 });
    const fragment = document.createDocumentFragment();
    fragment.append(el);
    expect(a.owner.list()).toEqual([]);
    const b = track();
    b.owner.list();
    b.host.append(fragment);
    expect(b.owner.list()).toEqual([{ id: 'm', start: 5, end: 6, lines: ['one'] }]);
    expect(ownerOf(el)).toBe(b.owner);
  });

  it('while a stashed element waits in another track, its reads and requests use the stash', () => {
    const el = ann('m', 1, 2, 'one');
    const a = track(el);
    a.owner.list();
    a.owner.request(el, { start: 5, end: 6 });
    const fragment = document.createDocumentFragment();
    fragment.append(el);
    a.owner.list();
    const holder = ann('m', 0, 1, 'holder');
    const b = track(holder);
    b.owner.list();
    b.host.append(el);
    expect(linkState(b.owner, el)).toBe('live');
    expect(ownerOf(el)).toBe(a.owner);
    a.owner.request(el, { start: 7, end: 8 });
    expect(b.owner.liveData(el)?.start).toBe(7);
    holder.remove();
    expect(b.owner.list()).toEqual([{ id: 'm', start: 7, end: 8, lines: ['one'] }]);
  });

  it('after the judgement a removed element enters from its declaration', () => {
    useTimers();
    const el = ann('m', 1, 2, 'one');
    const a = track(el);
    a.owner.list();
    a.owner.request(el, { start: 5, end: 6 });
    el.remove();
    expect(a.owner.list()).toEqual([]);
    vi.runAllTimers();
    const b = track();
    b.host.append(el);
    expect(b.owner.list()).toEqual([{ id: 'm', start: 1, end: 2, lines: ['one'] }]);
  });

  it.each([
    ['the new track reads first', 'new'],
    ['the old track reads first', 'old'],
  ])(
    'moving into another host moves the annotation as it is; the old store loses it; commit order new then old (%s)',
    (_name, first) => {
      const el = ann('m', 1, 2, 'one');
      const a = track(el, ann('k', 9, 10));
      const b = track();
      a.owner.list();
      a.owner.request(el, { start: 5, end: 6 });
      el.textContent = 'moved text';
      b.owner.list();
      const order: string[] = [];
      a.owner.onBeforeRemove((removed) => order.push('before ' + [...removed].join()));
      a.owner.subscribe(() => order.push('old'));
      b.owner.subscribe(() => order.push('new'));

      b.host.append(el);
      if (first === 'old') a.owner.list();
      expect(b.owner.list()).toEqual([{ id: 'm', start: 5, end: 6, lines: ['moved text'] }]);
      expect(a.owner.list().map((x) => x.id)).toEqual(['k']);
      // The entry (stored values), the old track's removal, then the set made before
      // the move, judged as a set in the new track.
      expect(order).toEqual(['before m', 'new', 'old', 'new']);
      expect(ownerOf(el)).toBe(b.owner);
      expect(linkState(b.owner, el)).toBe('live');
    }
  );

  it('takeOver moves a live element synchronously', () => {
    const el = ann('m', 1, 2);
    const a = track(el);
    a.owner.list();
    const b = track();
    b.host.append(el);
    b.owner.takeOver(el);
    expect(ownerOf(el)).toBe(b.owner);
    expect(b.owner.view.getAnnotations().map((x) => x.id)).toEqual(['m']);
  });

  it('a refused move drops the annotation from the old store', () => {
    useTimers();
    const el = ann('x', 1, 2, 'mover');
    const a = track(el);
    const b = track(ann('x', 3, 4, 'holder'));
    a.owner.list();
    b.owner.list();
    b.host.append(el);
    // Until the judgement the move waits: the annotation stays in the old store.
    expect(b.owner.list()).toEqual([{ id: 'x', start: 3, end: 4, lines: ['holder'] }]);
    expect(a.owner.list()).toEqual([{ id: 'x', start: 1, end: 2, lines: ['mover'] }]);
    expect(linkState(b.owner, el)).toBe('live');
    expect(b.owner.liveData(el)?.start).toBe(1);
    // The new track sees the text record; the old track, which holds the annotation, applies it.
    el.textContent = 'edited';
    expect(b.owner.liveData(el)?.lines).toEqual(['edited']);

    vi.runAllTimers();
    expect(a.owner.list()).toEqual([]);
    expect(el.detachedFlag).toBe(true);
    expect(linkState(b.owner, el)).toBe('detached');
    expect(ownerOf(el)).toBeNull();
    expect(b.owner.list()).toEqual([{ id: 'x', start: 3, end: 4, lines: ['holder'] }]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('the judgement completes waiting moves before it judges re-keys', () => {
    useTimers();
    const mover = ann('x', 1, 2);
    const stayer = ann('y', 3, 4);
    const a = track(mover, stayer);
    const b = track(ann('x', 5, 6));
    a.owner.list();
    b.owner.list();
    b.host.append(mover);
    stayer.id = 'x';
    expect(a.owner.list().map((x) => x.id)).toEqual(['x', 'y']);
    const listener = vi.fn();
    a.owner.subscribe(listener);
    // The old track's timer runs first; it has the new track decide before it judges.
    vi.advanceTimersToNextTimer();
    expect(mover.detachedFlag).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    vi.runAllTimers();
    expect(a.owner.list()).toEqual([{ id: 'x', start: 3, end: 4, lines: ['text'] }]);
    // One warning: the refused move. The re-key was applied, not refused.
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('not entered');
  });
});

describe('TrackAnnotations: daw-annotation-update', () => {
  it('daw-annotation-update fires once per task per changed annotation, not on entry, not for equal values', async () => {
    const a = ann('a', 1, 2);
    const b = ann('b', 3, 4);
    const { host, owner } = track(a, b);
    owner.list();
    await nextTask();
    const events: Array<{ id: string; target: EventTarget | null }> = [];
    host.addEventListener('daw-annotation-update', (e) =>
      events.push({ id: (e as CustomEvent).detail.annotationId, target: e.target })
    );

    owner.request(a, { start: 1.5 });
    owner.request(a, { end: 2.5 });
    await nextTask();
    expect(events).toEqual([{ id: 'a', target: a }]);

    events.length = 0;
    host.append(ann('c', 5, 6));
    owner.list();
    await nextTask();
    expect(events).toEqual([]);

    owner.request(b, { start: 9 });
    owner.request(b, { start: 3 });
    owner.write((current) => current.map((x) => ({ ...x })));
    await nextTask();
    expect(events).toEqual([]);

    b.textContent = 'changed';
    owner.list();
    await nextTask();
    expect(events).toEqual([{ id: 'b', target: b }]);
  });
});
