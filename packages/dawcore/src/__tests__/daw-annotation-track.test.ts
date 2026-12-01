import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { probeListeners } from './helpers/listener-probe';
import '../elements/daw-annotation';
import { applyBoundaryResults } from '../elements/daw-annotation-track';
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

  it('moveEndBoundary is unclamped past the natural duration when the host editor reports Infinity (indefinite-playback)', () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    // Shadow the accessor for this instance only — emulates
    // indefinite-playback without exercising the full editor lifecycle.
    Object.defineProperty(editor, '_annotationClampDuration', {
      value: Infinity,
      configurable: true,
    });
    editor.appendChild(track);
    track.editable = true;
    track.activeAnnotationId = 'c'; // last annotation, end=6
    track.moveEndBoundary(100000); // +100s
    expect(track.annotations[2].end).toBeCloseTo(106);
    editor.remove();
  });

  it('playActive with continuous-play off plays the annotation range on the host editor', () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    editor.appendChild(track);
    const play = vi.fn();
    (editor as unknown as { play: unknown }).play = play;
    track.activeAnnotationId = 'b';
    track.playActive();
    expect(play).toHaveBeenCalledWith(2, 4);
    track.continuousPlay = true;
    track.playActive();
    expect(play).toHaveBeenCalledWith(2, undefined);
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

  it('moveEndBoundary on a tick annotation edits in tick space and re-derives seconds', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    Object.assign(editor, {
      _secondsToTicks: (s: number) => Math.round(s * 960),
      _ticksToSeconds: (t: number) => t / 960,
      ppqn: 960,
    });
    Object.defineProperty(editor, '_annotationClampDuration', { get: () => Infinity });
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
      _secondsToTicks: (s: number) => Math.round(s * 960),
      _ticksToSeconds: (t: number) => t / 960,
      ppqn: 960,
    });
    Object.defineProperty(editor, '_annotationClampDuration', { get: () => Infinity });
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

  it('mixed track: tick-space edit converts a seconds neighbor for link math and writes it back in seconds', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    Object.assign(editor, {
      _secondsToTicks: (s: number) => Math.round(s * 960),
      _ticksToSeconds: (t: number) => t / 960,
      ppqn: 960,
    });
    Object.defineProperty(editor, '_annotationClampDuration', { get: () => Infinity });
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.editable = true;
    track2.linkEndpoints = true;
    track2.innerHTML =
      '<daw-annotation id="sec" start="0" end="1">s</daw-annotation>' +
      '<daw-annotation id="tick" start-tick="960" end-tick="1920" start="1" end="2">t</daw-annotation>';
    editor.appendChild(track2);
    await flush();
    track2.activeAnnotationId = 'tick';
    track2.moveStartBoundary(-500); // tick.start 960→480; linked neighbor sec.end follows
    const tickEl = track2.querySelector('#tick') as HTMLElement & { startTick: number | null };
    const secEl = track2.querySelector('#sec') as HTMLElement & {
      end: number;
      startTick: number | null;
    };
    expect(tickEl.startTick).toBe(480);
    expect(secEl.end).toBeCloseTo(0.5); // written back in ITS unit (seconds)
    expect(secEl.startTick).toBeNull(); // never gained tick attrs
    editor.remove();
  });

  it('a seconds edge carrying a linked tick-based neighbour writes its ticks, and the edges meet', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    Object.assign(editor, {
      _secondsToTicks: (s: number) => s * 24,
      _ticksToSeconds: (t: number) => t / 24,
      ppqn: 24,
    });
    Object.defineProperty(editor, '_annotationClampDuration', { get: () => Infinity });
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.editable = true;
    track2.linkEndpoints = true;
    track2.innerHTML =
      '<daw-annotation id="sec" start="0" end="1">s</daw-annotation>' +
      '<daw-annotation id="tick" start-tick="24" end-tick="48" start="1" end="2">t</daw-annotation>';
    editor.appendChild(track2);
    await flush();
    track2.activeAnnotationId = 'sec';
    track2.moveEndBoundary(10); // 1.01 s is 24.24 ticks: the pair meets on tick 24
    const [sec, tick] = track2.annotations;
    expect(tick.startTick).toBe(24);
    expect(sec.end).toBe(tick.start);
    track2.moveEndBoundary(30); // 1.03 s is 24.72 ticks: tick 25
    const [sec2, tick2] = track2.annotations;
    expect(tick2.startTick).toBe(25);
    expect(tick2.start).toBe(25 / 24);
    expect(sec2.end).toBe(tick2.start);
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

  it('boundary write-back diffs against live element values, not snapshot pairing (#609)', async () => {
    // Directly exercise the helper with a mismatched-order after array whose
    // values collide with a DIFFERENT element's current values under index
    // pairing. Elements: a(start 1, end 2), b(start 3, end 4).
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.innerHTML =
      '<daw-annotation id="a" start="1" end="2">a</daw-annotation>' +
      '<daw-annotation id="b" start="3" end="4">b</daw-annotation>';
    document.body.appendChild(track2);
    await flush();
    const elements = track2.annotationElements;
    // after: b first (order differs from elements' sorted order), and b's new
    // end (2) equals a's CURRENT end — under the old before/after index
    // pairing (before[0] = a, live-sorted order) the b-entry compared 2 === 2
    // and skipped the write, leaving b.end stuck at its stale value (4).
    const after = [
      { id: 'b', start: 3, end: 2, lines: ['b'] },
      { id: 'a', start: 1, end: 2, lines: ['a'] },
    ];
    applyBoundaryResults(elements, after);
    const bEl = track2.querySelector('#b') as HTMLElement & { end: number };
    expect(bEl.end).toBe(2); // written — id-resolved diff sees live 4 !== 2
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
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getAnnotations()[0].end).toBe(1.5);
    unsubscribe();
    childEl('a').end = 1;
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

  it('isDrawnByEditor is an internal flag, false by default', () => {
    expect(track.isDrawnByEditor).toBe(false);
    expect(track.hasAttribute('is-drawn-by-editor')).toBe(false);
  });

  it('an editable change tells the lists through an internal event that does not bubble', async () => {
    const onTrack = vi.fn();
    const onDocument = vi.fn();
    track.addEventListener('daw-annotation-track-drawn-change', onTrack);
    document.addEventListener('daw-annotation-track-drawn-change', onDocument);
    try {
      track.editable = true;
      await track.updateComplete;
      expect(onTrack).toHaveBeenCalledTimes(1);
      expect(onDocument).not.toHaveBeenCalled();
      track.name = 'Sections';
      await track.updateComplete;
      expect(onTrack).toHaveBeenCalledTimes(1);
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

  it('its listeners go when it disconnects and come back on a reconnect', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-annotation-track');
    const onDocument = probeListeners(document);
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(1);
    el.remove();
    expect(onDocument.live()).toBe(0);
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(1);
    el.remove();
    expect(onDocument.live()).toBe(0);
  });
});
