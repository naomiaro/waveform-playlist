import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { probeListeners } from './helpers/listener-probe';
import { CLIP_TIME_LIMIT_UNITS, clipTimeSeconds } from '@waveform-playlist/core';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

const flush = () => new Promise((r) => setTimeout(r, 0));

function makeTrack(): DawAnnotationTrackElement {
  const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
  track.innerHTML = `
    <daw-annotation id="a" start="0" end="2">First</daw-annotation>
    <daw-annotation id="b" start="2" end="4">Second</daw-annotation>
    <daw-annotation id="c" start="4" end="6">Third</daw-annotation>
  `;
  document.body.appendChild(track);
  return track;
}

describe('<daw-annotation-track>', () => {
  let track: DawAnnotationTrackElement;

  beforeEach(async () => {
    track = makeTrack();
    await flush();
  });

  afterEach(() => {
    track.remove();
  });

  it('exposes children as sorted AnnotationData', () => {
    expect(track.annotations.map((a) => a.id)).toEqual(['a', 'b', 'c']);
  });

  it('annotationElements: the track kind in the store order (grid ties by end), then the other kind (#960)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    // z starts with a on the clip-time grid (0.1 + 0.2 is 0.30000000000000004)
    // and is zero-length, so the store holds it first. t and p are tick-based
    // in a seconds track: refused, and placed after the track's kind, by their
    // ticks (compared with the others' grid units, t's 0 ticks would sort first).
    other.innerHTML = `
      <daw-annotation id="b" start="2" end="3">b</daw-annotation>
      <daw-annotation id="p" start-tick="9600" end-tick="10560">p</daw-annotation>
      <daw-annotation id="a" start="0.3" end="1">a</daw-annotation>
      <daw-annotation id="t" start-tick="0" end-tick="480">t</daw-annotation>
    `;
    const z = document.createElement('daw-annotation');
    z.id = 'z';
    z.setAttribute('start', String(0.1 + 0.2));
    z.setAttribute('end', String(0.1 + 0.2));
    other.appendChild(z);
    document.body.appendChild(other);
    await flush();
    expect(other.annotations.map((x) => x.id)).toEqual(['z', 'a', 'b']);
    expect(other.annotationElements.map((el) => el.id)).toEqual(['z', 'a', 'b', 't', 'p']);
    other.remove();
    warn.mockRestore();
  });

  it('annotationElements on a tick-based track: the tick children first, then a seconds child (#960)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    other.innerHTML = `
      <daw-annotation id="y" start-tick="1920" end-tick="2880">y</daw-annotation>
      <daw-annotation id="x" start-tick="0" end-tick="960">x</daw-annotation>
      <daw-annotation id="s" start="0" end="0.5">s</daw-annotation>
    `;
    document.body.appendChild(other);
    await flush();
    expect(other.annotations.map((a) => a.id)).toEqual(['x', 'y']);
    expect(other.annotationElements.map((el) => el.id)).toEqual(['x', 'y', 's']);
    other.remove();
    warn.mockRestore();
  });

  it('draws neither itself nor its <daw-annotation> children, and writes no style (#976)', () => {
    expect(getComputedStyle(track).display).toBe('none');
    expect(track.hasAttribute('style')).toBe(false);
    // No slot: the children are not in the flat tree, so they are not drawn
    // (Chromium gives them no computed style at all; happy-dom does).
    expect(track.shadowRoot!.querySelector('slot')).toBeNull();
    track.annotationElements.forEach((el) => {
      expect(el.hasAttribute('style')).toBe(false);
    });
  });

  it('boolean attributes map to properties', () => {
    track.setAttribute('editable', '');
    track.setAttribute('link-endpoints', '');
    expect(track.editable).toBe(true);
    expect(track.linkEndpoints).toBe(true);
    expect(track.continuousPlay).toBe(false);
  });

  it('selectNext wraps and starts from first with no selection', () => {
    track.selectNext();
    expect(track.activeAnnotationId).toBe('a');
    track.selectNext();
    expect(track.activeAnnotationId).toBe('b');
    track.activeAnnotationId = 'c';
    track.selectNext(); // wraps
    expect(track.activeAnnotationId).toBe('a');
  });

  it('selectPrevious with no selection selects last; wraps backward', () => {
    track.selectPrevious();
    expect(track.activeAnnotationId).toBe('c');
    track.selectPrevious();
    expect(track.activeAnnotationId).toBe('b');
  });

  it('selectFirst/selectLast/clearSelection', () => {
    track.selectLast();
    expect(track.activeAnnotationId).toBe('c');
    track.selectFirst();
    expect(track.activeAnnotationId).toBe('a');
    track.clearSelection();
    expect(track.activeAnnotationId).toBeNull();
  });

  it('setting an unknown activeAnnotationId warns and is ignored', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    track.activeAnnotationId = 'nope';
    expect(track.activeAnnotationId).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('dispatches daw-annotation-select on selection change (and null on clear)', () => {
    const events: Array<string | null> = [];
    track.addEventListener('daw-annotation-select', ((e: Event) => {
      events.push((e as CustomEvent).detail.annotation?.id ?? null);
    }) as EventListener);
    track.selectFirst();
    track.clearSelection();
    expect(events).toEqual(['a', null]);
  });

  it('clears selection when the active annotation element is removed', async () => {
    track.activeAnnotationId = 'b';
    track.querySelector('#b')!.remove();
    await flush();
    expect(track.activeAnnotationId).toBeNull();
  });

  it('moveStartBoundary requires editable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    track.activeAnnotationId = 'b';
    track.moveStartBoundary(100);
    expect(track.annotations[1].start).toBe(2); // unchanged
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('moveStartBoundary applies core boundary math with link-endpoints', () => {
    track.editable = true;
    track.linkEndpoints = true;
    track.activeAnnotationId = 'b';
    track.moveStartBoundary(-500); // b.start 2 → 1.5, linked a.end follows
    expect(track.annotations[1].start).toBeCloseTo(1.5);
    expect(track.annotations[0].end).toBeCloseTo(1.5);
  });

  it("moveEndBoundary with link-endpoints stops at the neighbour's minimum duration (#748)", () => {
    track.editable = true;
    track.linkEndpoints = true;
    track.activeAnnotationId = 'b';
    track.moveEndBoundary(5000); // b.end 4 → 9 asked; c (4–6) keeps 0.1 s
    expect(track.annotations[1].end).toBeCloseTo(5.9);
    expect(track.annotations[2].start).toBe(track.annotations[1].end);
    expect(track.annotations[2].end).toBe(6);
  });

  it("moveStartBoundary with link-endpoints stops at the previous annotation's minimum duration (#748)", () => {
    track.editable = true;
    track.linkEndpoints = true;
    track.activeAnnotationId = 'b';
    track.moveStartBoundary(-5000); // b.start 2 → -3 asked; a (0–2) keeps 0.1 s
    expect(track.annotations[1].start).toBeCloseTo(0.1);
    expect(track.annotations[0].end).toBe(track.annotations[1].start);
    expect(track.annotations[0].start).toBe(0);
  });

  it('moveStartBoundary without link-endpoints stops at the previous annotation (#748)', () => {
    track.editable = true;
    track.activeAnnotationId = 'b';
    track.moveStartBoundary(-500); // into a (0–2): a hard stop
    expect(track.annotations[1].start).toBe(2);
    expect(track.annotations[0]).toMatchObject({ start: 0, end: 2 });
    track.moveStartBoundary(500); // away from a
    expect(track.annotations[1].start).toBeCloseTo(2.5);
    expect(track.annotations[0].end).toBe(2);
  });

  it('moveEndBoundary moves the active end', () => {
    track.editable = true;
    track.activeAnnotationId = 'c';
    track.moveEndBoundary(250);
    expect(track.annotations[2].end).toBeCloseTo(6.25);
  });

  it('moveEndBoundary runs past the audio in an editor: the timeline has no end (#851)', () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    editor.appendChild(track);
    track.editable = true;
    track.activeAnnotationId = 'c'; // last annotation, end=6
    track.moveEndBoundary(100000); // +100s
    expect(track.annotations[2].end).toBe(106);
    editor.remove();
  });

  it('moveEndBoundary stops a seconds-based end at the last time below the clip-time limit (#1141)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    editor.appendChild(track);
    track.editable = true;
    track.activeAnnotationId = 'c'; // last annotation, end=6
    track.moveEndBoundary(2 ** 22 * 1000); // past the limit
    expect(track.annotations[2].end).toBe(clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1));
    expect(warn).not.toHaveBeenCalled();
    editor.remove();
    warn.mockRestore();
  });

  it('playActive asks the host editor to play the selected annotation, as the track holds it', () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    editor.appendChild(track);
    // The editor reads the track's continuous play (#1082): with it off this
    // is a play of the annotation, with it on a plain play from its start
    // (daw-editor-annotation-resume.test.ts).
    const play = vi.fn();
    (editor as unknown as { _playAnnotation: unknown })._playAnnotation = play;
    track.activeAnnotationId = 'b';
    track.playActive();
    expect(play).toHaveBeenCalledWith(
      track,
      expect.objectContaining({ id: 'b', start: 2, end: 4 })
    );
    editor.remove();
  });

  it('playActive without a host editor warns and no-ops', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    track.activeAnnotationId = 'a';
    track.playActive();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('dispatches deferred daw-annotation-track-connected', async () => {
    const spy = vi.fn();
    document.body.addEventListener('daw-annotation-track-connected', spy, { once: true });
    const t2 = document.createElement('daw-annotation-track');
    document.body.appendChild(t2);
    await flush();
    expect(spy).toHaveBeenCalled();
    t2.remove();
  });

  it('moveEndBoundary on a tick annotation has no limit in ticks: only its seconds are judged (#1141)', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    Object.assign(editor, {
      _annotationSecondsToTicks: (s: number) => Math.round(s * 960),
      _annotationTicksToSeconds: (t: number) => t / 960,
      ppqn: 960,
    });
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.editable = true;
    // Ticks above 2^22, at seconds far below the limit (5000 s).
    track2.innerHTML =
      '<daw-annotation id="ta" start-tick="4800000" end-tick="4800960" start="5000" end="5001"></daw-annotation>';
    editor.appendChild(track2);
    await flush();
    track2.activeAnnotationId = 'ta';
    track2.moveEndBoundary(500);
    const el = track2.querySelector('#ta') as HTMLElement & { endTick: number | null; end: number };
    expect(el.endTick).toBe(4801440);
    expect(el.end).toBeCloseTo(5001.5);
    editor.remove();
  });

  it('moveEndBoundary on a tick annotation edits in tick space and re-derives seconds', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    Object.assign(editor, {
      _annotationSecondsToTicks: (s: number) => Math.round(s * 960),
      _annotationTicksToSeconds: (t: number) => t / 960,
      ppqn: 960,
    });
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.editable = true;
    track2.innerHTML =
      '<daw-annotation id="ta" start-tick="0" end-tick="960" start="0" end="1"></daw-annotation>';
    editor.appendChild(track2);
    await flush();
    track2.activeAnnotationId = 'ta';
    track2.moveEndBoundary(500); // +0.5s at 60 BPM = +480 ticks
    const el = track2.querySelector('#ta') as HTMLElement & {
      endTick: number | null;
      end: number;
    };
    expect(el.endTick).toBe(1440);
    expect(el.end).toBeCloseTo(1.5); // derived cache updated in the same write
    editor.remove();
  });

  it('tick min duration (ppqn/32) clamps tick-space nudges', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    Object.assign(editor, {
      _annotationSecondsToTicks: (s: number) => Math.round(s * 960),
      _annotationTicksToSeconds: (t: number) => t / 960,
      ppqn: 960,
    });
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.editable = true;
    track2.innerHTML =
      '<daw-annotation id="tb" start-tick="0" end-tick="960" start="0" end="1"></daw-annotation>';
    editor.appendChild(track2);
    await flush();
    track2.activeAnnotationId = 'tb';
    track2.moveStartBoundary(100000); // way past the end → clamps to end - 30 ticks
    const el = track2.querySelector('#tb') as HTMLElement & { startTick: number | null };
    expect(el.startTick).toBe(930);
    editor.remove();
  });

  it('an edge carrying a linked neighbour moves both to one whole tick, and the edges meet', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    Object.assign(editor, {
      _annotationSecondsToTicks: (s: number) => s * 24,
      _annotationTicksToSeconds: (t: number) => t / 24,
      ppqn: 24,
    });
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.editable = true;
    track2.linkEndpoints = true;
    track2.innerHTML =
      '<daw-annotation id="first" start-tick="0" end-tick="24" start="0" end="1">s</daw-annotation>' +
      '<daw-annotation id="tick" start-tick="24" end-tick="48" start="1" end="2">t</daw-annotation>';
    editor.appendChild(track2);
    await flush();
    track2.activeAnnotationId = 'first';
    track2.moveEndBoundary(10); // 1.01 s is 24.24 ticks: the pair stays on tick 24
    const [first, tick] = track2.annotations;
    expect([first.endTick, tick.startTick]).toEqual([24, 24]);
    expect(first.end).toBe(tick.start);
    track2.moveEndBoundary(30); // 1.03 s is 24.72 ticks: tick 25
    const [first2, tick2] = track2.annotations;
    expect([first2.endTick, tick2.startTick]).toEqual([25, 25]);
    expect(tick2.start).toBe(25 / 24);
    expect(first2.end).toBe(tick2.start);
    expect(track2.querySelector('#tick')!.getAttribute('start-tick')).toBe('24');
    editor.remove();
  });

  it('tick-based boundary edits without a host editor warn and no-op', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.editable = true;
    track2.innerHTML = '<daw-annotation id="tc" start-tick="0" end-tick="960"></daw-annotation>';
    document.body.appendChild(track2);
    await flush();
    track2.activeAnnotationId = 'tc';
    track2.moveEndBoundary(100);
    const el = track2.querySelector('#tc') as HTMLElement & { endTick: number | null };
    expect(el.endTick).toBe(960);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    track2.remove();
  });
});

describe('<daw-annotation-track>: the store owns the annotations (#983)', () => {
  let track: DawAnnotationTrackElement;

  beforeEach(async () => {
    track = makeTrack();
    await flush();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const childEl = (id: string) =>
    track.querySelector('#' + id) as HTMLElement & { start: number; end: number };

  it('annotationStore exposes getAnnotations and subscribe only', () => {
    const store = track.annotationStore;
    expect(Object.keys(store).sort()).toEqual(['getAnnotations', 'subscribe']);
    const list = store.getAnnotations();
    expect(list.map((a) => a.id)).toEqual(['a', 'b', 'c']);
    expect(Object.isFrozen(list)).toBe(true);
    expect(Object.isFrozen(list[0])).toBe(true);
    expect(store.getAnnotations()).toBe(list);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    childEl('a').end = 1.5;
    // The set lands at the next read (or at the end of the task).
    expect(listener).not.toHaveBeenCalled();
    expect(store.getAnnotations()[0].end).toBe(1.5);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    childEl('a').end = 1;
    expect(store.getAnnotations()[0].end).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('annotations are mutable copies', () => {
    const list = track.annotations;
    expect(Object.isFrozen(list[0])).toBe(false);
    list[0].start = 99;
    list[0].lines.push('x');
    list.pop();
    expect(track.annotations).toEqual([
      { id: 'a', start: 0, end: 2, lines: ['First'] },
      { id: 'b', start: 2, end: 4, lines: ['Second'] },
      { id: 'c', start: 4, end: 6, lines: ['Third'] },
    ]);
  });

  it('boundary keys change the store, not the attributes', async () => {
    track.editable = true;
    track.linkEndpoints = true;
    track.activeAnnotationId = 'b';
    track.moveStartBoundary(-500);
    track.moveEndBoundary(250);
    // Lit would reflect at the update: wait for it before reading the attributes.
    for (const id of ['a', 'b']) {
      await (childEl(id) as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    }
    expect(track.annotations[1]).toMatchObject({ start: 1.5, end: 4.25 });
    expect(track.annotations[0].end).toBe(1.5); // the linked neighbour
    expect(childEl('b').getAttribute('start')).toBe('2');
    expect(childEl('b').getAttribute('end')).toBe('4');
    expect(childEl('a').getAttribute('end')).toBe('2');
    expect(childEl('b').start).toBe(1.5);
  });

  it('selection survives a re-render that replaces children with the same ids', () => {
    track.activeAnnotationId = 'b';
    const events: Array<string | null> = [];
    track.addEventListener('daw-annotation-select', ((e: CustomEvent) => {
      events.push(e.detail.annotation?.id ?? null);
    }) as EventListener);
    const old = childEl('b');
    track.innerHTML =
      '<daw-annotation id="a" start="0" end="2">First</daw-annotation>' +
      '<daw-annotation id="b" start="2" end="4">Second</daw-annotation>';
    expect(track.activeAnnotationId).toBe('b');
    expect(childEl('b')).not.toBe(old);
    expect(track.annotations.map((a) => a.id)).toEqual(['a', 'b']);
    expect(events).toEqual([]);
  });

  it('selection follows a true rename', () => {
    track.activeAnnotationId = 'b';
    const events: Array<string | null> = [];
    track.addEventListener('daw-annotation-select', ((e: CustomEvent) => {
      events.push(e.detail.annotation?.id ?? null);
    }) as EventListener);
    childEl('b').id = 'bb';
    expect(track.activeAnnotationId).toBe('bb');
    expect(events).toEqual(['bb']);
  });

  it('selection clears when its annotation is removed', () => {
    track.activeAnnotationId = 'b';
    const events: Array<string | null> = [];
    track.addEventListener('daw-annotation-select', ((e: CustomEvent) => {
      events.push(e.detail.annotation?.id ?? null);
    }) as EventListener);
    childEl('b').remove();
    expect(track.activeAnnotationId).toBeNull();
    expect(events).toEqual([null]);
  });

  it('an annotation added by appendChild is selectable at once', () => {
    const el = document.createElement('daw-annotation') as HTMLElement & {
      annotationId: string;
    };
    el.setAttribute('start', '7');
    el.setAttribute('end', '8');
    track.appendChild(el);
    track.activeAnnotationId = el.annotationId;
    expect(track.activeAnnotationId).toBe(el.annotationId);
    expect(track.annotations.map((a) => a.id)).toEqual(['a', 'b', 'c', el.annotationId]);
  });

  it('_isDrawnByEditor is an internal flag, false by default', () => {
    expect(track._isDrawnByEditor).toBe(false);
    expect(track.hasAttribute('is-drawn-by-editor')).toBe(false);
  });

  it('an editable or name change tells the lists through an internal event that does not bubble', async () => {
    const onTrack = vi.fn();
    const onDocument = vi.fn();
    track.addEventListener('daw-annotation-track-drawn-change', onTrack);
    document.addEventListener('daw-annotation-track-drawn-change', onDocument);
    try {
      track.editable = true;
      await track.updateComplete;
      expect(onTrack).toHaveBeenCalledTimes(1);
      expect(onDocument).not.toHaveBeenCalled();
      // The name is the lists' grid label (#723).
      track.name = 'Sections';
      await track.updateComplete;
      expect(onTrack).toHaveBeenCalledTimes(2);
      track.height = 40;
      await track.updateComplete;
      expect(onTrack).toHaveBeenCalledTimes(2);
    } finally {
      document.removeEventListener('daw-annotation-track-drawn-change', onDocument);
    }
  });
});

describe('<daw-annotation-track>: listeners of a connection (D8, #848)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('it adds no document listener: its keys come from its widgets (#723)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-annotation-track');
    const onDocument = probeListeners(document);
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(0);
    el.remove();
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(0);
    el.remove();
  });
});

describe('<daw-annotation-track>: page sets on live annotations are judged together (#960)', () => {
  type Probe = HTMLElement & {
    start: number;
    end: number;
    startTick: number | null;
    endTick: number | null;
  };
  let host: DawAnnotationTrackElement;
  let warn: ReturnType<typeof vi.spyOn>;

  function make(html: string): DawAnnotationTrackElement {
    const t = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    t.innerHTML = html;
    document.body.appendChild(t);
    return t;
  }
  const els = () => [...host.querySelectorAll('daw-annotation')] as Probe[];
  const times = () => host.annotations.map((a) => [a.id, a.start, a.end]);

  beforeEach(async () => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    host = make(
      '<daw-annotation id="a" start="0" end="1">A</daw-annotation>' +
        '<daw-annotation id="b" start="1" end="2">B</daw-annotation>' +
        '<daw-annotation id="c" start="2" end="3">C</daw-annotation>'
    );
    await flush();
    expect(host.annotations.map((a) => a.id)).toEqual(['a', 'b', 'c']);
  });

  afterEach(async () => {
    await flush(); // the end-of-task judgement of what a test left pending
    host.remove();
    warn.mockRestore();
  });

  it('a node-reusing re-key passes through overlaps and lands whole, with no warning', () => {
    const [n1, n2, n3] = els();
    n1.id = 'b';
    n1.start = 1;
    n1.end = 2;
    n1.textContent = 'B';
    n2.id = 'c';
    n2.start = 2;
    n2.end = 3;
    n2.textContent = 'C';
    n3.remove();
    expect(times()).toEqual([
      ['b', 1, 2],
      ['c', 2, 3],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a set is seen by a read in the same task, and lands at the end of the task without one', async () => {
    const [a, b] = els();
    b.end = 1.5;
    expect(b.end).toBe(1.5);
    const listener = vi.fn();
    const unsubscribe = host.annotationStore.subscribe(listener);
    a.end = 0.5;
    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve(); // no read: the end-of-task flush lands it
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(host.annotationStore.getAnnotations().map((x) => x.end)).toEqual([0.5, 1.5, 3]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('when the whole batch breaks a rule, each element is judged in document order and only the breaking one is refused', async () => {
    const [a, b] = els();
    b.end = 3.5; // overlaps c whatever a does
    a.end = 0.5;
    expect(times()).toEqual([
      ['a', 0, 0.5],
      ['b', 1, 2],
      ['c', 2, 3],
    ]);
    expect(warn).not.toHaveBeenCalled(); // refused only at the end of the task
    await flush();
    expect(warn.mock.calls.map((c: unknown[]) => String(c[0]))).toEqual([
      '[dawcore] daw-annotation "b": annotations "c" (2–3) and "b" (1–3.5) overlap; annotations may touch but not overlap. The change is refused.',
    ]);
  });

  it('a declared annotation with a time at the clip-time limit does not enter (#1141)', async () => {
    const other = make(
      '<daw-annotation id="x" start="0" end="1">X</daw-annotation>' +
        '<daw-annotation id="y" start="2" end="4194304">Y</daw-annotation>'
    );
    await flush();
    await flush(); // the end-of-task judgement, a task after the observer's flush
    expect(other.annotations.map((a) => a.id)).toEqual(['x']);
    expect(warn.mock.calls.map((x: unknown[]) => String(x[0]))).toEqual([
      expect.stringMatching(
        /daw-annotation "y".*has an end of 4194304; an annotation's times must be from 0/
      ),
    ]);
    other.remove();
  });

  it('an end at or past the clip-time limit is refused, as an overlap is (#1141)', async () => {
    const [, , c] = els();
    c.end = 2 ** 22;
    expect(times()).toEqual([
      ['a', 0, 1],
      ['b', 1, 2],
      ['c', 2, 3],
    ]);
    expect(warn).not.toHaveBeenCalled(); // refused only at the end of the task
    await flush();
    expect(warn.mock.calls.map((x: unknown[]) => String(x[0]))).toEqual([
      `[dawcore] daw-annotation "c": annotation "c" has an end of ${2 ** 22}; an annotation's times must be from 0 to less than ${2 ** 22} seconds (2^22, about 48 days). The change is refused.`,
    ]);
  });

  it('two sets that each fit alone but not together: the earlier element in the document lands', async () => {
    const [a, b] = els();
    b.start = 5.5;
    b.end = 6.5;
    a.start = 5;
    a.end = 6;
    expect(times()).toEqual([
      ['b', 1, 2],
      ['c', 2, 3],
      ['a', 5, 6],
    ]);
    await flush();
    expect(times()).toEqual([
      ['b', 1, 2],
      ['c', 2, 3],
      ['a', 5, 6],
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/^\[dawcore\] daw-annotation "b": .* overlap; /);
  });

  it('a set that does not fit at a read waits, and lands when a later microtask of the task makes room', async () => {
    const [, b, c] = els();
    b.end = 2.5; // overlaps c until c moves
    expect(times()).toEqual([
      ['a', 0, 1],
      ['b', 1, 2],
      ['c', 2, 3],
    ]);
    expect(b.end).toBe(2.5); // the element reads what the page set while it waits
    await Promise.resolve();
    c.start = 2.5;
    await flush();
    expect(times()).toEqual([
      ['a', 0, 1],
      ['b', 1, 2.5],
      ['c', 2.5, 3],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a track turns tick-based when every annotation gets its ticks in one task', () => {
    els().forEach((el, i) => {
      el.startTick = i * 960;
      el.endTick = (i + 1) * 960;
    });
    expect(host.annotations.map((a) => [a.id, a.startTick, a.endTick])).toEqual([
      ['a', 0, 960],
      ['b', 960, 1920],
      ['c', 1920, 2880],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a set after remove(), before the track has seen it, goes with the element and is judged when it enters again', async () => {
    const [, b] = els();
    b.remove();
    b.start = 6;
    b.end = 7; // overlaps nothing at 6–7; in the old place, 6–2 would end before it starts
    await flush();
    expect(times()).toEqual([
      ['a', 0, 1],
      ['c', 2, 3],
    ]);
    host.appendChild(b);
    expect(times()).toEqual([
      ['a', 0, 1],
      ['c', 2, 3],
      ['b', 6, 7],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a set the page makes after a store subscriber moved the element is not overwritten by the older one', async () => {
    const other = make('');
    await flush();
    const [, b, c] = els();
    let moved = false;
    const unsubscribe = host.annotationStore.subscribe(() => {
      if (moved) return;
      moved = true;
      other.appendChild(b);
      b.end = 1.75;
    });
    b.end = 1.5;
    c.remove();
    await flush();
    unsubscribe();
    expect(moved).toBe(true);
    expect(other.annotations.map((a) => [a.id, a.start, a.end])).toEqual([['b', 1, 1.75]]);
    expect(warn).not.toHaveBeenCalled();
    other.remove();
  });

  it('a set refused in one pass is judged again once another set has moved out of its way', async () => {
    const d = document.createElement('daw-annotation') as Probe;
    d.id = 'd';
    d.setAttribute('start', '3');
    d.setAttribute('end', '4');
    host.appendChild(d);
    expect(host.annotations.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
    const [a, b, c] = els();
    a.end = 1.5; // fits once b has gone
    b.start = 5;
    b.end = 6;
    c.start = 2.5; // overlaps d whatever else lands
    c.end = 3.5;
    expect(times()).toEqual([
      ['a', 0, 1.5],
      ['c', 2, 3],
      ['d', 3, 4],
      ['b', 5, 6],
    ]);
    expect(warn).not.toHaveBeenCalled(); // refused only at the end of the task
    await flush();
    expect(warn.mock.calls.map((call: unknown[]) => String(call[0]))).toEqual([
      '[dawcore] daw-annotation "c": annotations "d" (3–4) and "c" (2.5–3.5) overlap; annotations may touch but not overlap. The change is refused.',
    ]);
  });

  it("in an editor, the seconds of a tick-based annotation are judged with the task's tick sets, in either order", () => {
    for (const order of ['seconds first', 'tick first']) {
      const t = make(
        '<daw-annotation id="t" start="0" end="1" start-tick="0" end-tick="960">T</daw-annotation>'
      );
      (t as unknown as { _isDrawnByEditor: boolean })._isDrawnByEditor = true;
      const el = t.querySelector('daw-annotation') as Probe;
      if (order === 'seconds first') {
        el.start = 0.5;
        el.startTick = null;
      } else {
        el.startTick = null;
        el.start = 0.5;
      }
      expect([order, t.annotations[0].start, t.annotations[0].end]).toEqual([order, 0.5, 1]);
      t.remove();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('a set made just before a move into another track is carried and judged there', () => {
    const other = make('<daw-annotation id="x" start="10" end="11">X</daw-annotation>');
    const [, b] = els();
    b.end = 2.5; // overlaps c here, fits in the other track
    other.appendChild(b);
    expect(other.annotations.map((a) => [a.id, a.start, a.end])).toEqual([
      ['b', 1, 2.5],
      ['x', 10, 11],
    ]);
    expect(times()).toEqual([
      ['a', 0, 1],
      ['c', 2, 3],
    ]);
    expect(warn).not.toHaveBeenCalled();
    other.remove();
  });

  it('a set that breaks a rule in the track the element moves into is refused alone, in either order', async () => {
    const results: unknown[] = [];
    for (const order of ['set, then move', 'move, then set']) {
      document.body.innerHTML = '';
      warn.mockClear();
      host = make(
        '<daw-annotation id="a" start="0" end="1">A</daw-annotation>' +
          '<daw-annotation id="b" start="1" end="2">B</daw-annotation>'
      );
      const other = make('<daw-annotation id="x" start="2.25" end="4">X</daw-annotation>');
      await flush();
      const b = host.querySelector('#b') as Probe;
      if (order === 'set, then move') {
        b.end = 2.5; // overlaps x in the other track
        other.appendChild(b);
      } else {
        other.appendChild(b);
        b.end = 2.5;
      }
      await flush();
      await flush(); // the judgement's timer is queued by the end-of-task microtask
      results.push([
        order,
        other.annotations.map((x) => [x.id, x.start, x.end]),
        warn.mock.calls.map((call: unknown[]) => String(call[0]).replace(/:.*/, '')),
      ]);
    }
    const expected = (order: string) => [
      order,
      [
        ['b', 1, 2],
        ['x', 2.25, 4],
      ],
      ['[dawcore] daw-annotation "b"'],
    ];
    expect(results).toEqual([expected('set, then move'), expected('move, then set')]);
  });

  it('a same-id swap keeps a handed-over set while a selection listener reads the other track', async () => {
    const other = make('<daw-annotation id="b" start="5" end="6">B1</daw-annotation>');
    await flush();
    host.activeAnnotationId = 'b';
    await flush();
    let reads = 0;
    host.addEventListener('daw-annotation-select', () => {
      reads++;
      void other.annotations;
    });
    const [, b] = els();
    const b1 = other.querySelector('daw-annotation') as Probe;
    b.end = 1.5;
    b1.end = 5.5;
    other.appendChild(b);
    host.appendChild(b1);
    await flush();
    await flush();
    expect(reads).toBeGreaterThan(0);
    expect(other.annotations.map((x) => [x.id, x.start, x.end, x.lines[0]])).toEqual([
      ['b', 1, 1.5, 'B'],
    ]);
    expect(warn).not.toHaveBeenCalled();
    other.remove();
  });

  it('two elements of one id swapped between tracks each take their own pending set', async () => {
    const other = make('<daw-annotation id="b" start="5" end="6">B1</daw-annotation>');
    await flush();
    const [, b] = els();
    const b1 = other.querySelector('daw-annotation') as Probe;
    b.end = 1.5;
    b1.end = 5.5;
    other.appendChild(b);
    host.appendChild(b1);
    let reads = 0;
    const unsubscribe = other.annotationStore.subscribe(() => {
      reads++;
      void other.annotations; // a read while the swap is handed off
    });
    await flush();
    await flush();
    unsubscribe();
    expect(reads).toBeGreaterThan(0);
    expect(other.annotations.map((x) => [x.id, x.start, x.end, x.lines[0]])).toEqual([
      ['b', 1, 1.5, 'B'],
    ]);
    expect(times()).toEqual([
      ['a', 0, 1],
      ['c', 2, 3],
      ['b', 5, 5.5],
    ]);
    expect(warn).not.toHaveBeenCalled();
    other.remove();
  });

  it('a set that makes a move fit lets the annotation enter, in either order', async () => {
    const results: unknown[] = [];
    for (const order of ['set, then move', 'move, then set']) {
      document.body.innerHTML = '';
      warn.mockClear();
      host = make(
        '<daw-annotation id="a" start="0" end="1">A</daw-annotation>' +
          '<daw-annotation id="b" start="1" end="2">B</daw-annotation>'
      );
      const other = make('<daw-annotation id="x" start="1.5" end="3">X</daw-annotation>');
      await flush();
      const b = host.querySelector('#b') as Probe;
      if (order === 'set, then move') {
        b.end = 1.25; // b's stored 1–2 overlaps x; 1–1.25 fits
        other.appendChild(b);
      } else {
        other.appendChild(b);
        b.end = 1.25;
      }
      await flush();
      await flush();
      results.push([
        order,
        other.annotations.map((x) => [x.id, x.start, x.end]),
        warn.mock.calls.length,
      ]);
    }
    const expected = (order: string) => [
      order,
      [
        ['b', 1, 1.25],
        ['x', 1.5, 3],
      ],
      0,
    ];
    expect(results).toEqual([expected('set, then move'), expected('move, then set')]);
  });

  it('a moved annotation is judged on the page state at the end of the task, whatever the order of the steps', async () => {
    const orders = [
      ['remove x', 'add y', 'move b'],
      ['add y', 'move b', 'remove x'],
      ['move b', 'remove x', 'add y'],
    ];
    const results: unknown[] = [];
    for (const order of orders) {
      document.body.innerHTML = '';
      warn.mockClear();
      host = make(
        '<daw-annotation id="a" start="0" end="1">A</daw-annotation>' +
          '<daw-annotation id="b" start="1" end="2">B</daw-annotation>'
      );
      const other = make('<daw-annotation id="x" start="1.5" end="3">X</daw-annotation>');
      await flush();
      const b = host.querySelector('#b') as Probe;
      const x = other.querySelector('#x') as Probe;
      b.start = 5;
      b.end = 6;
      for (const step of order) {
        if (step === 'remove x') x.remove();
        else if (step === 'move b') other.appendChild(b);
        else
          other.insertAdjacentHTML(
            'afterbegin',
            '<daw-annotation id="y" start="5.5" end="6.5">Y</daw-annotation>'
          );
      }
      await flush();
      await flush();
      results.push([other.annotations.map((v) => [v.id, v.start, v.end]), warn.mock.calls.length]);
    }
    // y comes first in the DOM and fits; b's set then breaks a rule and is refused alone.
    const expected = [
      [
        ['b', 1, 2],
        ['y', 5.5, 6.5],
      ],
      1,
    ];
    expect(results).toEqual([expected, expected, expected]);
  });

  it('a moved annotation does not enter with a value the page held only in the middle of the task', async () => {
    const other = make('<daw-annotation id="x" start="1.5" end="3">X</daw-annotation>');
    await flush();
    const [, b] = els();
    b.end = 1.25;
    other.appendChild(b);
    b.end = 1.75; // 1–1.75 overlaps x at the end of the task
    await flush();
    await flush();
    expect(other.annotations.map((v) => v.id)).toEqual(['x']);
    expect(warn).toHaveBeenCalled();
  });

  it('a key edit on the old track while a move waits does not judge the moving element there', async () => {
    const other = make('<daw-annotation id="b" start="5" end="6">B1</daw-annotation>');
    host.editable = true;
    await flush();
    host.activeAnnotationId = 'a';
    await flush();
    const [, b] = els();
    b.end = 2.5; // overlaps c here; fits in the other track once its "b" is renamed
    other.appendChild(b); // waits: the other track holds the id
    host.moveStartBoundary(10);
    other.querySelector('daw-annotation')!.id = 'bx';
    await flush();
    await flush();
    expect(other.annotations.map((x) => [x.id, x.start, x.end])).toEqual([
      ['b', 1, 2.5],
      ['bx', 5, 6],
    ]);
    expect(warn).not.toHaveBeenCalled();
    other.remove();
  });

  it('a set carried into another track is not applied again when the element comes back', () => {
    const other = make('');
    const [, b] = els();
    b.end = 1.5;
    other.appendChild(b);
    expect(other.annotations.map((a) => [a.id, a.start, a.end])).toEqual([['b', 1, 1.5]]);
    b.end = 1.75;
    host.appendChild(b);
    expect(times()).toEqual([
      ['a', 0, 1],
      ['b', 1, 1.75],
      ['c', 2, 3],
    ]);
    expect(warn).not.toHaveBeenCalled();
    other.remove();
  });

  it('a set refused after several passes warns with the rule it broke last', async () => {
    const d = document.createElement('daw-annotation') as Probe;
    d.id = 'd';
    d.setAttribute('start', '2.25');
    d.setAttribute('end', '2.75');
    host.querySelector('#c')!.remove();
    host.appendChild(d);
    const [a, b] = els();
    a.end = 2.5; // overlaps b, then, once b has gone, d
    b.start = 6;
    b.end = 7;
    expect(times()).toEqual([
      ['a', 0, 1],
      ['d', 2.25, 2.75],
      ['b', 6, 7],
    ]);
    expect(warn).not.toHaveBeenCalled(); // refused only at the end of the task
    await flush();
    expect(warn.mock.calls.map((call: unknown[]) => String(call[0]))).toEqual([
      expect.stringContaining('"d" (2.25–2.75)'),
    ]);
  });

  it('a set on an element the track has seen removed goes with it when it comes back before the judgement', () => {
    const [, b] = els();
    b.remove();
    expect(host.annotations.map((x) => x.id)).toEqual(['a', 'c']);
    b.end = 1.5;
    host.appendChild(b);
    expect(times()).toEqual([
      ['a', 0, 1],
      ['b', 1, 1.5],
      ['c', 2, 3],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });
});
