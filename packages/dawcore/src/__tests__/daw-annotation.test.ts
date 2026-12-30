/**
 * <daw-annotation>: its attributes and text are the page's declaration; while
 * it is live (entered in its track's store) its properties read the store and
 * a set is a request to it (#983).
 *
 * happy-dom 21 has no `attachInternals`: it is stubbed with a set of states
 * before the elements are imported (notes/testing.md).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import type { DawAnnotationElement } from '../elements/daw-annotation';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

const states = new WeakMap<HTMLElement, Set<string>>();
const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const original = proto.attachInternals;

beforeAll(async () => {
  proto.attachInternals = function (this: HTMLElement) {
    const set = new Set<string>();
    states.set(this, set);
    return { states: set };
  };
  await import('../elements/daw-annotation');
  await import('../elements/daw-annotation-track');
});

afterAll(() => {
  proto.attachInternals = original;
});

const flush = () => new Promise((r) => setTimeout(r, 0));

type Updating = { updateComplete: Promise<unknown> };

function makeAnnotation(): DawAnnotationElement {
  return document.createElement('daw-annotation') as DawAnnotationElement;
}

/** A connected track built from `markup`, with the children entered. */
async function makeTrack(markup: string): Promise<DawAnnotationTrackElement> {
  const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
  track.innerHTML = markup;
  document.body.appendChild(track);
  await flush();
  return track;
}

const child = (track: Element, id: string) =>
  track.querySelector('#' + id) as unknown as DawAnnotationElement;

describe('<daw-annotation> pending (not in a track)', () => {
  let el: DawAnnotationElement;

  beforeEach(() => {
    el = makeAnnotation();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('parses start/end attributes and text content into AnnotationData', async () => {
    el.setAttribute('start', '1.5');
    el.setAttribute('end', '3');
    el.textContent = 'First line';
    document.body.appendChild(el);
    await flush();
    expect(el.toAnnotationData()).toEqual({
      id: el.annotationId,
      start: 1.5,
      end: 3,
      lines: ['First line'],
    });
  });

  it('draws nothing on connect and writes no style (#976)', async () => {
    document.body.appendChild(el);
    await flush();
    expect(getComputedStyle(el).display).toBe('none');
    expect(el.hasAttribute('style')).toBe(false);
  });

  it('uses the id attribute as annotationId when present', () => {
    el.id = 'a1';
    expect(el.annotationId).toBe('a1');
  });

  it('generates a stable annotationId when no id attribute', () => {
    const generated = el.annotationId;
    expect(generated).toBeTruthy();
    expect(el.annotationId).toBe(generated);
  });

  it('rejects invalid start values with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.appendChild(el);
    await flush();
    el.start = 5;
    el.start = -1; // rejected
    el.start = NaN; // rejected
    expect(el.start).toBe(5);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('dispatches deferred daw-annotation-connected on mount', async () => {
    const events: string[] = [];
    document.body.addEventListener('daw-annotation-connected', () => events.push('connected'), {
      once: true,
    });
    document.body.appendChild(el);
    expect(events).toHaveLength(0); // deferred
    await flush();
    expect(events).toEqual(['connected']);
  });

  it('parses start-beat/end-beat and reports isBeatBased', async () => {
    el.setAttribute('start-beat', '1');
    el.setAttribute('end-beat', '2');
    document.body.appendChild(el);
    await flush();
    expect(el.startBeat).toBe(1);
    expect(el.endBeat).toBe(2);
    expect(el.isBeatBased).toBe(true);
    expect(el.toAnnotationData().startBeat).toBe(1);
    expect(el.toAnnotationData().endBeat).toBe(2);
  });

  it('is not beat-based without beat attributes, and omits the beats', async () => {
    document.body.appendChild(el);
    await flush();
    expect(el.isBeatBased).toBe(false);
    expect('startBeat' in el.toAnnotationData()).toBe(false);
  });

  it('rejects invalid beats with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.appendChild(el);
    await flush();
    el.startBeat = 1;
    el.endBeat = 2;
    el.startBeat = -5; // rejected
    el.startBeat = Infinity; // rejected
    el.startBeat = NaN; // rejected
    expect(el.startBeat).toBe(1);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('warns once when exactly one beat attribute is set', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.setAttribute('start-beat', '1');
    document.body.appendChild(el);
    await flush();
    await (el as unknown as Updating).updateComplete;
    expect(el.isBeatBased).toBe(false);
    expect('startBeat' in el.toAnnotationData()).toBe(false); // seconds-based until both
    expect(warn).toHaveBeenCalledTimes(1);
    // Setting the second beat clears the half-configured state; no repeat warn.
    el.endBeat = 2;
    await (el as unknown as Updating).updateComplete;
    expect(el.isBeatBased).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('pending element reads and changes its declaration', async () => {
    el.id = 'p';
    el.setAttribute('start', '1');
    el.setAttribute('end', '2');
    el.textContent = 'one';
    const wrapper = document.createElement('div');
    wrapper.appendChild(el);
    document.body.appendChild(wrapper);
    await flush();
    vi.spyOn(console, 'warn').mockImplementation(() => {}); // a lone tick
    el.start = 4;
    el.end = 5;
    el.startBeat = 10 / 960;
    await (el as unknown as Updating).updateComplete;
    expect(el.start).toBe(4);
    expect(el.end).toBe(5);
    expect(el.startBeat).toBe(10 / 960);
    // The declaration changed, the markup did not.
    expect(el.getAttribute('start')).toBe('1');
    expect(el.getAttribute('end')).toBe('2');
    expect(el.hasAttribute('start-beat')).toBe(false);
    // It enters with what it declares now.
    const track = await makeTrack('');
    track.appendChild(el);
    expect(track.annotations).toEqual([
      { id: 'p', start: 4, end: 5, startBeat: 10 / 960, lines: ['one'] },
    ]);
  });
});

describe('<daw-annotation> live (entered in its track)', () => {
  let track: DawAnnotationTrackElement;
  /** A beat-based track: a track's annotations are all of one kind (#960). */
  let ticks: DawAnnotationTrackElement;
  let a: DawAnnotationElement;
  let warn: MockInstance<typeof console.warn>;

  beforeEach(async () => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    track = await makeTrack(
      '<daw-annotation id="a" start="1" end="2">one</daw-annotation>' +
        '<daw-annotation id="s" start="3" end="4">second</daw-annotation>'
    );
    ticks = await makeTrack(
      '<daw-annotation id="t" start="3" end="4" start-beat="3" end-beat="4">tick</daw-annotation>'
    );
    a = child(track, 'a');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('a property set on a live element writes no attribute', async () => {
    a.end = 2.5;
    a.start = 1.5;
    await (a as unknown as Updating).updateComplete;
    expect(a.start).toBe(1.5);
    expect(a.end).toBe(2.5);
    expect(track.annotations.find((x) => x.id === 'a')).toMatchObject({ start: 1.5, end: 2.5 });
    expect(a.getAttribute('start')).toBe('1');
    expect(a.getAttribute('end')).toBe('2');
  });

  it('an attribute change on a live element is a request', () => {
    a.setAttribute('start', '1.5');
    expect(a.start).toBe(1.5);
    expect(track.annotations[0].start).toBe(1.5);
    // A later property set wins; re-setting the attribute to the same text is no change.
    a.start = 1.2;
    a.setAttribute('start', '1.5');
    expect(a.start).toBe(1.2);
    expect(a.getAttribute('start')).toBe('1.5');
    // Removing the attribute asks for the default.
    a.removeAttribute('start');
    expect(a.start).toBe(0);
  });

  it("a refused value changes nothing and keeps the page's text", async () => {
    a.start = -1;
    a.setAttribute('end', 'abc');
    a.startBeat = -1.5;
    await (a as unknown as Updating).updateComplete;
    expect(warn).toHaveBeenCalledTimes(3);
    expect(a.start).toBe(1);
    expect(a.end).toBe(2);
    expect(a.startBeat).toBeNull();
    expect(track.annotations[0]).toEqual({ id: 'a', start: 1, end: 2, lines: ['one'] });
    expect(a.getAttribute('start')).toBe('1');
    expect(a.getAttribute('end')).toBe('abc');
    expect(a.hasAttribute('start-beat')).toBe(false);
  });

  it('seconds set on a beat-based annotation in an editor is refused with a warning; outside an editor it is a request', async () => {
    const t = child(ticks, 't');
    ticks._isDrawnByEditor = true;
    t.start = 3.5;
    t.setAttribute('end', '5');
    // Until the end of the task a beat set may still make the seconds its own.
    expect(t.start).toBe(3.5);
    await flush();
    expect(t.start).toBe(3);
    expect(t.end).toBe(4);
    const derived = warn.mock.calls.filter((call) =>
      String(call[0]).includes('derived from start-beat/end-beat in an editor')
    );
    expect(derived).toHaveLength(1); // once per element
    expect(String(derived[0][0])).toContain('daw-annotation "t"');
    // A seconds-based annotation in an editor is not refused.
    track._isDrawnByEditor = true;
    a.start = 1.5;
    expect(a.start).toBe(1.5);
    // Outside an editor nothing derives the seconds: a request.
    ticks._isDrawnByEditor = false;
    t.start = 3.5;
    expect(t.start).toBe(3.5);
    expect(t.startBeat).toBe(3);
  });

  it('clearing a beat makes it seconds-based at its current seconds', async () => {
    // The only annotation of its track: it may change kind (#960).
    const t = child(ticks, 't');
    expect(t.isBeatBased).toBe(true);
    t.startBeat = null;
    await (t as unknown as Updating).updateComplete; // the half state is checked after the task's sets
    expect(t.isBeatBased).toBe(false);
    expect(t.startBeat).toBeNull();
    expect(t.start).toBe(3);
    expect(t.end).toBe(4);
    const data = ticks.annotations.find((x) => x.id === 't')!;
    expect('startBeat' in data).toBe(false);
    expect(data.endBeat).toBe(4); // the store keeps a lone beat
    const half = warn.mock.calls.filter((call) => String(call[0]).includes('only one of'));
    expect(half).toHaveLength(1);
    expect(String(half[0][0])).toContain('daw-annotation "t"');
    t.endBeat = 5; // half still: told once
    await (t as unknown as Updating).updateComplete;
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('only one of'))).toHaveLength(1);
    t.removeAttribute('end-beat');
    expect(ticks.annotations.find((x) => x.id === 't')).toEqual({
      id: 't',
      start: 3,
      end: 4,
      lines: ['tick'],
    });
    expect(t.getAttribute('start-beat')).toBe('3');
  });

  it('a two-step beat set in one task passes through the half state without a warning', async () => {
    // Each the only annotation of its track: it may change kind (#960).
    const solo = await makeTrack('<daw-annotation id="o" start="1" end="2">o</daw-annotation>');
    const o = child(solo, 'o');
    const t = child(ticks, 't');
    o.startBeat = 0.1;
    o.endBeat = 0.2; // seconds-based -> beat-based
    t.startBeat = null;
    t.endBeat = null; // beat-based -> seconds-based
    await (o as unknown as Updating).updateComplete;
    await (t as unknown as Updating).updateComplete;
    expect(o.isBeatBased).toBe(true);
    expect(t.isBeatBased).toBe(false);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('only one of'))).toEqual([]);
  });

  it('a set after a removal changes the declaration; a move through a fragment carries it', async () => {
    a.remove();
    a.start = 1.5; // still linked until the flush: declaration and request
    expect(a.getAttribute('start')).toBe('1');
    await flush();
    await flush(); // the judgement: the annotation left with the removal
    expect(track.annotations.map((x) => x.id)).toEqual(['s']);
    expect(a.start).toBe(1.5); // pending: its declaration
    // A same-task move through a fragment carries a set made on the way.
    const other = await makeTrack('');
    const t = child(ticks, 't');
    t.start = 3.25;
    const fragment = document.createDocumentFragment();
    fragment.append(t);
    t.end = 4.5;
    other.append(fragment);
    expect(other.annotations).toEqual([
      { id: 't', start: 3.25, end: 4.5, startBeat: 3, endBeat: 4, lines: ['tick'] },
    ]);
    expect(t.getAttribute('end')).toBe('4');
  });

  it('id change on a live element re-keys at the next flush', () => {
    a.id = 'z';
    a.start = 1.5; // a synchronous request on the annotation the element is linked to
    expect(a.annotationId).toBe('z');
    expect(track.annotations.map((x) => x.id)).toEqual(['z', 's']);
    expect(track.annotations[0]).toMatchObject({ id: 'z', start: 1.5, end: 2 });
    a.removeAttribute('id');
    expect(a.annotationId).toMatch(/^annotation_/);
    expect(track.annotations[0].id).toBe(a.annotationId);
  });

  it('dispatches daw-annotation-update when a live value changes', async () => {
    const spy = vi.fn();
    track.addEventListener('daw-annotation-update', spy);
    a.end = 2.5;
    a.start = 1.5; // same task: one event
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    expect((spy.mock.calls[0][0] as CustomEvent).detail).toEqual({ annotationId: 'a' });
    expect((spy.mock.calls[0][0] as CustomEvent).target).toBe(a);
  });

  it('dispatches daw-annotation-update on a live beat change', async () => {
    const t = child(ticks, 't');
    const spy = vi.fn();
    ticks.addEventListener('daw-annotation-update', spy);
    t.endBeat = 5;
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(t.endBeat).toBe(5);
    expect(t.getAttribute('end-beat')).toBe('4');
  });

  it('a live element removed and added back in a later task enters from its declaration', async () => {
    a.start = 1.5; // a request: not the declaration
    a.setAttribute('end', '3'); // the declaration and a request
    expect(track.annotations[0]).toMatchObject({ start: 1.5, end: 3 });
    a.remove();
    await flush();
    await flush(); // the judgement drops the stash
    expect(a.start).toBe(1); // pending: its declaration
    track.appendChild(a);
    expect(track.annotations[0]).toMatchObject({ id: 'a', start: 1, end: 3 });
  });

  it('a live element moved into another track takes its live values there at once', async () => {
    const other = await makeTrack('');
    a.start = 1.5;
    const told = vi.fn();
    other.annotationStore.subscribe(told);
    other.appendChild(a);
    // Taken over at connect, before any read: the entry with its stored values, then
    // the set made before the move, judged as a set in the new track.
    expect(told).toHaveBeenCalledTimes(2);
    expect(other.annotations).toEqual([{ id: 'a', start: 1.5, end: 2, lines: ['one'] }]);
    expect(track.annotations.map((x) => x.id)).toEqual(['s']);
    a.end = 2.5; // a request to the store it moved to
    expect(other.annotations[0].end).toBe(2.5);
  });

  it("the store view's listener is called with no argument, also for an id change", () => {
    const told = vi.fn();
    track.annotationStore.subscribe(told);
    a.id = 'aa';
    expect(track.annotations.map((x) => x.id)).toContain('aa');
    expect(told).toHaveBeenCalled();
    for (const call of told.mock.calls) expect(call).toEqual([]);
  });

  it('an element read flushes the track it is a child of', () => {
    const told = vi.fn();
    track.annotationStore.subscribe(told);
    const el = makeAnnotation();
    el.setAttribute('start', '5');
    el.setAttribute('end', '6');
    track.appendChild(el);
    expect(told).not.toHaveBeenCalled();
    expect(el.start).toBe(5);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('toAnnotationData of a live element is a fresh copy of the store', () => {
    const data = a.toAnnotationData();
    data.lines.push('x');
    data.start = 99;
    expect(a.toAnnotationData()).toEqual({ id: 'a', start: 1, end: 2, lines: ['one'] });
  });

  it('an element refused by its track shows :state(detached) and reads its declaration', async () => {
    const twin = makeAnnotation();
    twin.id = 'a';
    twin.setAttribute('start', '7');
    twin.setAttribute('end', '8');
    track.appendChild(twin);
    expect(twin.start).toBe(7); // waiting: its declaration
    await flush();
    await flush(); // the end-of-task judgement, a task after the observer's flush
    expect(states.get(twin)!.has('detached')).toBe(true);
    expect(twin.start).toBe(7);
    twin.start = 7.5; // its declaration only
    expect(twin.start).toBe(7.5);
    expect(track.annotations.find((x) => x.id === 'a')!.start).toBe(1);
    twin.remove();
    await flush();
    expect(states.get(twin)!.has('detached')).toBe(false);
  });
});

describe('<daw-annotation> writes no attribute (#983)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('no attribute is written at connect or on any edit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = document.createElement('div');
    host.innerHTML =
      '<daw-annotation-track editable link-endpoints>' +
      '<daw-annotation id="a" start="0" end="2">A</daw-annotation>' +
      '<daw-annotation id="b" start="2" end="4" start-beat="2" end-beat="4">B</daw-annotation>' +
      '<daw-annotation start="5" end="abc">C</daw-annotation>' +
      '</daw-annotation-track>';
    const before = host.innerHTML;
    document.body.appendChild(host);
    await flush();
    const track = host.firstElementChild as DawAnnotationTrackElement;
    const a = child(track, 'a');
    const b = child(track, 'b');
    a.start = 0.5;
    a.end = 1.5;
    b.startBeat = 2000 / 960;
    b.endBeat = null;
    b.startBeat = null;
    a.id = 'a';
    track.activeAnnotationId = 'a';
    track.moveEndBoundary(100);
    track.moveStartBoundary(-100);
    track.selectNext();
    await flush();
    await (a as unknown as Updating).updateComplete;
    await (b as unknown as Updating).updateComplete;
    expect(track.annotations[0].start).toBeCloseTo(0.4);
    expect(host.innerHTML).toBe(before);
  });
});
