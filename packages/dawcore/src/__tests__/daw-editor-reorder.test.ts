import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import type { DawClipElement } from '../elements/daw-clip';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawTrackElement } from '../elements/daw-track';
import {
  appendTrackElement,
  makeFakeAdapter,
  restoreFetch,
  settle,
  stubDrawnChannels,
  stubFetch,
} from './helpers/editor-harness';

beforeAll(async () => {
  // Register all elements before template cloning (happy-dom 20 upgrades
  // cloned elements only if the class is defined first).
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-piano-roll');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no fetch in reorder tests')));
});

afterEach(() => {
  restoreFetch();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** An editor whose arrangement loads through the harness's fetch and decoder (#848). */
function loadingEditor() {
  const fake = makeFakeAdapter();
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
  const editor = document.createElement('daw-editor') as any;
  editor.adapter = fake.adapter;
  document.body.appendChild(editor);
  editor._peakPipeline = makeMockPeakPipeline();
  return { editor, fake };
}

function makeMockAdapter() {
  const ctx = {
    sampleRate: 48000,
    state: 'suspended' as AudioContextState,
    destination: {} as AudioDestinationNode,
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    ppqn: 960,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setTempo: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];

async function makeEditor(trackCount: number) {
  const editor = document.createElement('daw-editor') as any;
  editor.adapter = makeMockAdapter();
  document.body.appendChild(editor);
  // Page tracks (addTrack makes no element since #848).
  for (let i = 0; i < trackCount; i++) {
    await appendTrackElement(editor, { name: `T${i}`, midi: { notes: NOTES } });
  }
  await editor.updateComplete;
  return editor;
}

function makePeakData() {
  return { data: [new Int16Array(0)], length: 0, bits: 16 };
}

function makeMockPeakPipeline() {
  return {
    generatePeaks: vi.fn().mockResolvedValue(makePeakData()),
    cacheWaveformData: vi.fn(),
    getMaxCachedScale: vi.fn().mockReturnValue(0),
    getCachedScale: vi.fn().mockReturnValue(0),
    reextractPeaks: vi.fn().mockReturnValue(new Map()),
    failedAttempts: vi.fn().mockReturnValue(0),
    drawnChannels: vi.fn(stubDrawnChannels),
    notePeaksFile: vi.fn(),
    terminate: vi.fn(),
  };
}

describe('<daw-editor> track reordering (#612)', () => {
  it('moving a <daw-track> element reorders the engine without teardown', async () => {
    const editor = await makeEditor(2);
    const [elA, elB] = [...editor.querySelectorAll('daw-track')] as DawTrackElement[];
    const removedSpy = vi.fn();
    editor.addEventListener('daw-track-removed', removedSpy);

    editor.insertBefore(elB, elA); // consumer-initiated DOM reorder
    await vi.waitFor(() => {
      const order = editor.engine!.getState().tracks.map((t: { id: string }) => t.id);
      expect(order).toEqual([elB.trackId, elA.trackId]);
    });
    expect(removedSpy).not.toHaveBeenCalled();
    // Track state survived — buffers/descriptors intact
    expect(editor.tracks.map((t: { trackId: string }) => t.trackId)).toContain(elA.trackId);
    editor.remove();
  });

  it('registers engine tracks in DOM order even when audio decode finishes out of order', async () => {
    const { editor, fake } = loadingEditor();

    // Hold the FIRST track's decode mid-flight so the SECOND track's decode
    // (mocked to resolve immediately) completes first — Map-insertion
    // (completion) order would then be [second, first], diverging from DOM
    // (append) order [first, second].
    const first = fake.holdDecode('/a.wav');

    const firstPromise = appendTrackElement(editor, {
      name: 'First',
      clips: [{ src: '/a.wav', start: 0, duration: 1 }],
    });
    const secondPromise = appendTrackElement(editor, {
      name: 'Second',
      clips: [{ src: '/b.wav', start: 0, duration: 1 }],
    });

    await secondPromise; // the second track's decode wins the race
    first.resolve();
    await firstPromise;
    await settle(editor);

    const domOrder = [...editor.querySelectorAll('daw-track')].map((el: any) => el.trackId);
    const engineOrder = editor.engine!.getState().tracks.map((t: { id: string }) => t.id);
    expect(engineOrder).toEqual(domOrder);
    editor.remove();
  });

  it('preserves the declared <daw-track> DOM order when decodes finish out of order (#625)', async () => {
    const { editor, fake } = loadingEditor();

    // Decode completion order is C, B, A — the reverse of the declared DOM
    // order [A, B, C]. Each completion calls engine.setTracks with only the
    // loaded subset; the statechange handler's _syncDomToEngineOrder must NOT
    // move that subset ahead of still-loading tracks (#625: tracks ended up
    // in load-completion order, breaking consumer grouping).
    const releaseA = fake.holdDecode('/a.wav');
    const releaseB = fake.holdDecode('/b.wav');

    const aPromise = appendTrackElement(editor, { name: 'A', clips: [{ src: '/a.wav' }] });
    const bPromise = appendTrackElement(editor, { name: 'B', clips: [{ src: '/b.wav' }] });
    const cPromise = appendTrackElement(editor, { name: 'C', clips: [{ src: '/c.wav' }] });
    // Elements are appended synchronously — this IS the declared order.
    const declaredOrder = [...editor.querySelectorAll('daw-track')].map((el: any) => el.trackId);
    expect(declaredOrder.length).toBe(3);

    await cPromise; // C's decode resolves at once and wins the race
    releaseB.resolve();
    await bPromise;
    releaseA.resolve();
    await aPromise;
    await settle(editor);
    await editor.updateComplete;

    const domOrder = [...editor.querySelectorAll('daw-track')].map((el: any) => el.trackId);
    expect(domOrder).toEqual(declaredOrder);
    const engineOrder = editor.engine!.getState().tracks.map((t: { id: string }) => t.id);
    expect(engineOrder).toEqual(declaredOrder);
    editor.remove();
  });
});

describe('<daw-editor> track reordering — redundant reconnect guard (#612)', () => {
  it('does not re-fetch/re-decode audio or replace the clip buffer when a loaded audio track is moved', async () => {
    const { editor, fake } = loadingEditor();

    const errorSpy = vi.fn();
    editor.addEventListener('daw-track-error', errorSpy);

    await appendTrackElement(editor, {
      name: 'A',
      clips: [{ src: '/a.wav', start: 0, duration: 1 }],
    });
    await appendTrackElement(editor, {
      name: 'B',
      clips: [{ src: '/b.wav', start: 0, duration: 1 }],
    });
    await settle(editor);

    const [elA, elB] = [...editor.querySelectorAll('daw-track')] as DawTrackElement[];
    const clipElB = elB.querySelector('daw-clip') as unknown as { clipId: string };
    const clipIdB = clipElB.clipId;
    const bufferBefore = editor._clipBuffers.get(clipIdB);
    expect(bufferBefore).toBeDefined();
    const decodesBefore = fake.decodeCount('/b.wav');

    editor.insertBefore(elB, elA); // consumer-initiated DOM reorder — fires
    // disconnectedCallback+connectedCallback on elB per custom-element spec.

    await vi.waitFor(() => {
      const order = editor.engine!.getState().tracks.map((t: { id: string }) => t.id);
      expect(order).toEqual([elB.trackId, elA.trackId]);
    });
    // Flush the deferred setTimeout(0) daw-track-connected / daw-clip-connected
    // re-dispatches fired by the moved element's connectedCallback.
    await new Promise((r) => setTimeout(r, 10));

    expect(fake.decodeCount('/b.wav')).toBe(decodesBefore);
    expect(errorSpy).not.toHaveBeenCalled();
    // Same AudioBuffer reference for moved track B — nothing re-fetched/re-decoded/re-finalized.
    expect(editor._clipBuffers.get(clipIdB)).toBe(bufferBefore);

    editor.remove();
  });

  it('keeps engine track clip ids unique and unchanged after a move settles', async () => {
    const { editor } = loadingEditor();
    await appendTrackElement(editor, {
      name: 'A',
      clips: [{ src: '/a.wav', start: 0, duration: 1 }],
    });
    await appendTrackElement(editor, {
      name: 'B',
      clips: [{ src: '/b.wav', start: 0, duration: 1 }],
    });
    await settle(editor);

    const [elA, elB] = [...editor.querySelectorAll('daw-track')] as DawTrackElement[];
    type EngineTrack = { id: string; clips: { id: string }[] };
    // elB is the element being moved (insertBefore(elB, elA)) — its
    // disconnectedCallback+connectedCallback (and its <daw-clip> child's)
    // fire per custom-element spec, so it's the track whose clip list is at
    // risk of gaining a duplicate entry.
    const trackBBefore = editor
      .engine!.getState()
      .tracks.find((t: EngineTrack) => t.id === elB.trackId) as EngineTrack;
    const clipIdsBefore = trackBBefore.clips.map((c) => c.id).sort();

    editor.insertBefore(elB, elA);

    await vi.waitFor(() => {
      const order = editor.engine!.getState().tracks.map((t: { id: string }) => t.id);
      expect(order).toEqual([elB.trackId, elA.trackId]);
    });
    await new Promise((r) => setTimeout(r, 10));

    const trackBAfter = editor
      .engine!.getState()
      .tracks.find((t: EngineTrack) => t.id === elB.trackId) as EngineTrack;
    const clipIdsAfter = trackBAfter.clips.map((c) => c.id);
    expect(new Set(clipIdsAfter).size).toBe(clipIdsAfter.length); // no duplicate ids
    expect(clipIdsAfter.slice().sort()).toEqual(clipIdsBefore);

    editor.remove();
  });
});

describe('<daw-editor track-reordering> UI-driven reorder (#612)', () => {
  it('clicking the rendered move-down button reorders the arrangement and moves no element (#848)', async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeMockAdapter();
    editor.setAttribute('track-reordering', '');
    document.body.appendChild(editor);
    const a = await editor.addTrack({ name: 'A', midi: { notes: NOTES } });
    const b = await editor.addTrack({ name: 'B', midi: { notes: NOTES } });
    await editor.updateComplete;
    const domBefore = [...editor.querySelectorAll('daw-track')].map((el: any) => el.trackId);

    const controlsEls = editor.shadowRoot!.querySelectorAll('daw-track-controls');
    expect(controlsEls.length).toBe(2);
    const firstControls = controlsEls[0] as HTMLElement & { updateComplete: Promise<boolean> };
    await firstControls.updateComplete;
    const downEl = firstControls.shadowRoot!.querySelector(
      'daw-move-track-button[direction="down"]'
    ) as HTMLElement & { updateComplete: Promise<boolean> };
    await downEl.updateComplete;
    const downBtn = downEl.shadowRoot!.querySelector('button') as HTMLButtonElement;
    expect(downBtn).not.toBeNull();
    downBtn.click();

    await vi.waitFor(() => {
      const engineOrder = editor.engine!.getState().tracks.map((t: { id: string }) => t.id);
      expect(engineOrder).toEqual([b, a]);
    });
    const domOrder = [...editor.querySelectorAll('daw-track')].map((el: any) => el.trackId);
    expect(domOrder).toEqual(domBefore);

    editor.remove();
  });
});

describe('<daw-editor> reorderTrack input hardening (#612)', () => {
  const order = (editor: { _arrangement: { getTracks(): readonly { id: string }[] } }): string[] =>
    editor._arrangement.getTracks().map((t) => t.id);
  // The index is handed to the arrangement as given (#1027): an index that is
  // not a whole number throws its TypeError, as arrangement.reorderTrack does,
  // and nothing moves.
  it.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['a fraction', 0.5],
    ['a fraction past the end', 1.9],
    ['a numeric string', '0'],
  ] as Array<[string, unknown]>)('%s throws a TypeError and moves nothing', async (_l, toIndex) => {
    const editor = await makeEditor(2);
    const [elA, elB] = [...editor.querySelectorAll('daw-track')] as DawTrackElement[];
    const tracksBefore = editor._arrangement.getTracks();
    const canUndoBefore = editor.canUndo;

    expect(() => editor.reorderTrack(elB.trackId, toIndex as number)).toThrow(TypeError);
    expect(() => editor.reorderTrack(elB.trackId, toIndex as number)).toThrow(
      /reorderTrack: toIndex must be an integer/
    );

    expect(editor._arrangement.getTracks()).toBe(tracksBefore);
    expect(order(editor)).toEqual([elA.trackId, elB.trackId]);
    expect(editor.canUndo).toBe(canUndoBefore);

    editor.remove();
  });

  it('a whole index moves the track; one past either end goes to that end', async () => {
    const editor = await makeEditor(3);
    const [elA, elB, elC] = [...editor.querySelectorAll('daw-track')] as DawTrackElement[];
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    editor.reorderTrack(elC.trackId, 0);
    expect(order(editor)).toEqual([elC.trackId, elA.trackId, elB.trackId]);
    editor.reorderTrack(elC.trackId, 99);
    expect(order(editor)).toEqual([elA.trackId, elB.trackId, elC.trackId]);
    editor.reorderTrack(elC.trackId, -5);
    expect(order(editor)).toEqual([elC.trackId, elA.trackId, elB.trackId]);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();

    editor.remove();
  });

  it('checks the index before the id, as editor.arrangement.reorderTrack does', async () => {
    const editor = await makeEditor(2);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    for (const target of [editor, editor.arrangement]) {
      expect(() => target.reorderTrack('does-not-exist', 1.5)).toThrow(
        /reorderTrack: toIndex must be an integer, got 1\.5/
      );
    }
    expect(warnSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
    editor.remove();
  });

  it('warns when trackId matches neither a DOM element nor an engine track', async () => {
    const editor = await makeEditor(2);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    editor.reorderTrack('does-not-exist', 0);

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('reorderTrack: no track found for id "does-not-exist"')
    );

    editor.remove();
  });
});

// #848 PR 3 (P13): the editor never moves its children. A DOM move is a
// reorder request; reorderTrack and an undo change the arrangement only.
describe('<daw-editor> DOM order is a request (#848)', () => {
  const PAGE =
    '<daw-track name="A" kind="midi"></daw-track>' +
    '<daw-track name="B" kind="midi"></daw-track>' +
    '<daw-track name="C" kind="midi"></daw-track>';

  async function pageEditor() {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeFakeAdapter().adapter;
    editor.innerHTML = PAGE;
    document.body.appendChild(editor);
    await vi.waitFor(() => expect(editor._arrangement.getTracks()).toHaveLength(3));
    await editor.updateComplete;
    return editor;
  }
  type Editor = HTMLElement & {
    _arrangement: { getTracks(): readonly { id: string; name?: string; clips: unknown[] }[] };
  };
  const names = (editor: Editor) => editor._arrangement.getTracks().map((t) => t.name);
  const domNames = (editor: Editor) =>
    [...editor.querySelectorAll('daw-track')].map((el) => el.getAttribute('name'));
  const flush = () => new Promise((r) => setTimeout(r, 0));

  afterEach(() => {
    document.querySelectorAll('daw-editor').forEach((e) => e.remove());
  });

  it('reorderTrack changes the arrangement order and moves no element', async () => {
    const editor = await pageEditor();
    const c = editor._arrangement.getTracks()[2].id;
    editor.reorderTrack(c, 0);
    await flush();
    expect(names(editor)).toEqual(['C', 'A', 'B']);
    expect(domNames(editor)).toEqual(['A', 'B', 'C']);
  });

  it('moving a <daw-track> before another reorders the arrangement, one undo step', async () => {
    const editor = await pageEditor();
    const [a, , c] = [...editor.querySelectorAll('daw-track')];
    editor.insertBefore(c, a);
    await flush();
    expect(names(editor)).toEqual(['C', 'A', 'B']);
    editor._arrangement.undo();
    expect(names(editor)).toEqual(['A', 'B', 'C']);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('two elements moved in one task are one undo step', async () => {
    const editor = await pageEditor();
    const [a, b, c] = [...editor.querySelectorAll('daw-track')];
    editor.append(b, a); // C, B, A
    void c;
    await flush();
    expect(names(editor)).toEqual(['C', 'B', 'A']);
    editor._arrangement.undo();
    expect(names(editor)).toEqual(['A', 'B', 'C']);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a <daw-track> moved and removed in one task leaves the arrangement (#991)', async () => {
    const editor = await pageEditor();
    const [a, , c] = [...editor.querySelectorAll('daw-track')];
    editor.insertBefore(c, a);
    c.remove(); // same task: the observer sees c both added and removed
    await flush();
    expect(domNames(editor)).toEqual(['A', 'B']);
    expect(names(editor)).toEqual(['A', 'B']);
    expect(editor.tracks).toHaveLength(2);
    // The page's removal: gone for good, no undo step (#994).
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a <daw-track> removed and put back in one task stays (a move, #612)', async () => {
    const editor = await pageEditor();
    const [a, , c] = [...editor.querySelectorAll('daw-track')];
    const removed = vi.fn();
    editor.addEventListener('daw-track-removed', removed);
    c.remove();
    editor.insertBefore(c, a);
    await flush();
    expect(names(editor)).toEqual(['C', 'A', 'B']);
    expect(removed).not.toHaveBeenCalled();
  });

  it('a <daw-track> moved and then removed with removeTrack() in one task is one undo step (#991)', async () => {
    const editor = await pageEditor();
    const [a, , c] = [...editor.querySelectorAll('daw-track')];
    editor.insertBefore(c, a);
    editor.removeTrack(c.trackId);
    await flush();
    expect(domNames(editor)).toEqual(['A', 'B']);
    expect(names(editor)).toEqual(['A', 'B']);
    editor._arrangement.undo();
    expect(names(editor)).toEqual(['A', 'B', 'C']);
  });

  it('a <daw-track> moved and then moved out of the editor in one task leaves the arrangement (#991)', async () => {
    const editor = await pageEditor();
    const [a, , c] = [...editor.querySelectorAll('daw-track')];
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    editor.insertBefore(c, a);
    outside.appendChild(c); // still connected, no longer in the editor
    await flush();
    expect(names(editor)).toEqual(['A', 'B']);
    outside.remove();
  });

  it('a <daw-track> taken out of a removed wrapper in the same task leaves the arrangement (#991)', async () => {
    const editor = await pageEditor();
    const wrapper = document.createElement('div');
    editor.insertBefore(wrapper, editor.firstElementChild);
    const [a] = [...editor.querySelectorAll('daw-track')];
    wrapper.appendChild(a);
    await flush();
    expect(names(editor)).toEqual(['A', 'B', 'C']);
    // The observer looks inside the removed wrapper when it runs: A is no longer there.
    wrapper.remove();
    a.remove();
    await flush();
    expect(names(editor)).toEqual(['B', 'C']);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a <daw-track> taken out of a removed wrapper that is put back in the same task leaves (#991)', async () => {
    const editor = await pageEditor();
    const wrapper = document.createElement('div');
    editor.insertBefore(wrapper, editor.firstElementChild);
    const [a] = [...editor.querySelectorAll('daw-track')];
    wrapper.appendChild(a);
    await flush();
    wrapper.remove();
    a.remove();
    editor.appendChild(wrapper);
    await flush();
    expect(domNames(editor)).toEqual(['B', 'C']);
    expect(names(editor)).toEqual(['B', 'C']);
  });

  it('a <daw-track> taken out of a wrapper moved out of the editor leaves, also while still on the page (#991)', async () => {
    const editor = await pageEditor();
    const wrapper = document.createElement('div');
    editor.insertBefore(wrapper, editor.firstElementChild);
    const [a] = [...editor.querySelectorAll('daw-track')];
    wrapper.appendChild(a);
    await flush();
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.appendChild(wrapper);
    outside.appendChild(a); // connected, in no record the editor gets
    await flush();
    expect(names(editor)).toEqual(['B', 'C']);
    outside.remove();
  });

  it("a <daw-track> taken out of a removed wrapper takes another track's clip element in it (#991, #848)", async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeFakeAdapter().adapter;
    editor._peakPipeline = makeMockPeakPipeline();
    editor.innerHTML =
      '<div><daw-track name="B" kind="midi"><daw-clip start="0" duration="1"></daw-clip></daw-track></div>' +
      '<daw-track name="A" kind="midi"><daw-clip start="5" duration="1"></daw-clip></daw-track>';
    type ArrangementTrack = { name?: string; clips: readonly { id: string }[] };
    const tracksOf = (): readonly ArrangementTrack[] => editor._arrangement.getTracks();
    document.body.appendChild(editor);
    await vi.waitFor(() => expect(tracksOf().flatMap((t) => t.clips)).toHaveLength(2));
    const clipsOf = () =>
      Object.fromEntries(tracksOf().map((t) => [t.name, t.clips.map((c) => c.id)]));
    const wrapper = editor.firstElementChild;
    const b = editor.querySelector('daw-track[name="B"]');
    const aClip = editor.querySelector('daw-track[name="A"] daw-clip');
    b.appendChild(aClip);
    await vi.waitFor(() => expect(clipsOf().B).toContain(aClip.clipId));
    // An Undo of the move gives A its clip back; the element stays in B.
    editor._arrangement.undo();
    expect(clipsOf().A).toContain(aClip.clipId);
    wrapper.remove();
    b.remove();
    await flush();
    // The clip goes with the element that declared it.
    expect(clipsOf()).toEqual({ A: [] });
  });

  it('a <daw-track> in a shadow root inside the editor is refused with a warning (#991)', async () => {
    const editor = await pageEditor();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = document.createElement('div');
    host.attachShadow({ mode: 'open' }).innerHTML = '<daw-track name="S" kind="midi"></daw-track>';
    editor.appendChild(host);
    await flush();
    await flush();
    expect(names(editor)).toEqual(['A', 'B', 'C']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('shadow root'));
  });

  it('undo of a reorder moves no element', async () => {
    const editor = await pageEditor();
    const [a, , c] = [...editor.querySelectorAll('daw-track')];
    editor.insertBefore(c, a);
    await flush();
    editor._arrangement.undo();
    await flush();
    expect(domNames(editor)).toEqual(['C', 'A', 'B']);
    expect(names(editor)).toEqual(['A', 'B', 'C']);
  });

  it('a re-render that writes the same attributes and order is no undo step', async () => {
    const editor = await pageEditor();
    const els = [...editor.querySelectorAll('daw-track')] as HTMLElement[];
    for (const el of els) el.setAttribute('name', el.getAttribute('name')!);
    editor.append(...els); // the same order, every element moved
    await flush();
    expect(names(editor)).toEqual(['A', 'B', 'C']);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a <daw-clip> removed while the editor was detached is removed from its track at reconnect', async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeFakeAdapter().adapter;
    editor._peakPipeline = makeMockPeakPipeline();
    editor.innerHTML =
      '<daw-track name="M" kind="midi"><daw-clip duration="1"></daw-clip></daw-track>';
    document.body.appendChild(editor);
    await vi.waitFor(() => expect(editor._arrangement.getTracks()[0]?.clips).toHaveLength(1));
    editor.remove();
    editor.querySelector('daw-clip').remove();
    document.body.appendChild(editor);
    expect(editor._arrangement.getTracks()[0].clips).toHaveLength(0);
  });

  describe('a <daw-track src> shorthand keeps its clip when the editor is reparented (#990)', () => {
    async function shorthandEditor() {
      stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeFakeAdapter().adapter;
      editor._peakPipeline = makeMockPeakPipeline();
      editor.innerHTML =
        '<daw-track name="S" src="/a.wav"></daw-track>' +
        '<daw-track name="B"><daw-clip src="/b.wav" start="5"></daw-clip></daw-track>';
      document.body.appendChild(editor);
      await settle(editor);
      await vi.waitFor(() =>
        expect(editor._arrangement.getTracks().map((t: any) => t.clips.length)).toEqual([1, 1])
      );
      return editor;
    }
    const counts = (editor: any) =>
      editor._arrangement.getTracks().map((t: any) => [t.name, t.clips.length]);
    const reparent = async (editor: any) => {
      const section = document.createElement('section');
      document.body.appendChild(section);
      section.appendChild(editor);
      await flush();
    };

    it('the shorthand clip is still there after the move, and after a new adapter', async () => {
      const editor = await shorthandEditor();
      await reparent(editor);
      expect(counts(editor)).toEqual([
        ['S', 1],
        ['B', 1],
      ]);
      editor.adapter = makeFakeAdapter().adapter;
      await settle(editor);
      expect(counts(editor)).toEqual([
        ['S', 1],
        ['B', 1],
      ]);
      expect(editor._arrangement.canUndo).toBe(false);
    });

    it('both halves of a split shorthand clip stay', async () => {
      const editor = await shorthandEditor();
      const s = editor.querySelector('daw-track');
      const clip = editor._arrangement.getTracks().find((t: any) => t.id === s.trackId).clips[0];
      editor._arrangement.splitClip(clip.id, 1);
      await settle(editor);
      await reparent(editor);
      expect(counts(editor)).toEqual([
        ['S', 2],
        ['B', 1],
      ]);
    });

    it('a <daw-clip> the page removed while the editor was detached still goes, beside a shorthand track', async () => {
      const editor = await shorthandEditor();
      editor.remove();
      editor.querySelector('daw-clip').remove();
      document.body.appendChild(editor);
      await flush();
      expect(counts(editor)).toEqual([
        ['S', 1],
        ['B', 0],
      ]);
    });

    it('a <daw-clip> appended after its track entered, removed while detached, goes at reconnect', async () => {
      const editor = await shorthandEditor();
      const b = editor.querySelectorAll('daw-track')[1];
      const late = document.createElement('daw-clip') as any;
      late.setAttribute('src', '/a.wav');
      late.setAttribute('start', '9');
      b.appendChild(late);
      await settle(editor);
      await vi.waitFor(() =>
        expect(counts(editor)).toEqual([
          ['S', 1],
          ['B', 2],
        ])
      );
      editor.remove();
      late.remove();
      document.body.appendChild(editor);
      await flush();
      expect(counts(editor)).toEqual([
        ['S', 1],
        ['B', 1],
      ]);
      // Gone for good: the editor stops counting it as declared.
      expect(editor._elementClipIds.has(late.clipId)).toBe(false);
    });

    it('a <daw-clip> removed after an undone move, its clip brought back by Redo, still goes at reconnect', async () => {
      // No Redo brings the clip back (#1233, the tests below); the sweep at the
      // reconnect finds nothing of it either.
      stubFetch({ '/a.wav': 'ok' });
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeFakeAdapter().adapter;
      editor._peakPipeline = makeMockPeakPipeline();
      editor.innerHTML =
        '<daw-track name="X"><daw-clip src="/a.wav"></daw-clip></daw-track>' +
        '<daw-track name="Y"></daw-track>';
      document.body.appendChild(editor);
      await settle(editor);
      const [, y] = editor.querySelectorAll('daw-track');
      const clip = editor.querySelector('daw-clip') as DawClipElement;
      await vi.waitFor(() =>
        expect(counts(editor)).toEqual([
          ['X', 1],
          ['Y', 0],
        ])
      );
      y.appendChild(clip);
      await settle(editor);
      editor.undo();
      await settle(editor);
      clip.remove();
      await settle(editor);
      editor.redo();
      await settle(editor);
      editor.remove();
      document.body.appendChild(editor);
      editor.adapter = makeFakeAdapter().adapter;
      await settle(editor);
      expect(counts(editor)).toEqual([
        ['X', 0],
        ['Y', 0],
      ]);
    });

    it('a <daw-clip> the page removes while the editor is connected is no longer counted as declared', async () => {
      const editor = await shorthandEditor();
      const clip = editor.querySelector('daw-clip') as DawClipElement;
      expect(editor._elementClipIds.has(clip.clipId)).toBe(true);
      clip.remove();
      await flush();
      expect(counts(editor)).toEqual([
        ['S', 1],
        ['B', 0],
      ]);
      expect(editor._elementClipIds.has(clip.clipId)).toBe(false);
    });

    it('a <daw-clip> appended to a detached track, removed while the editor was detached, goes at reconnect', async () => {
      const editor = await shorthandEditor();
      const b = editor.querySelectorAll('daw-track')[1];
      // The arrangement takes the track out: its element is detached.
      editor._arrangement.removeTrack(b.trackId);
      await settle(editor);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const late = document.createElement('daw-clip') as DawClipElement;
      late.setAttribute('src', '/a.wav');
      b.appendChild(late);
      await settle(editor);
      expect(editor._extras.get(b.trackId).peaksSrc.has(late.clipId)).toBe(true);
      editor.remove();
      late.remove();
      document.body.appendChild(editor);
      await flush();
      // The editor no longer holds what it took for the removed element ...
      expect(editor._extras.get(b.trackId).peaksSrc.has(late.clipId)).toBe(false);
      expect(editor._elementClipIds.has(late.clipId)).toBe(false);
      // ... so putting it back is a new arrival under a detached track, and warns again.
      warn.mockClear();
      b.appendChild(late);
      await settle(editor);
      expect(warn.mock.calls.some((c) => String(c[0]).includes('is detached'))).toBe(true);
    });

    it('a clip addClip() gave a track still waiting to enter stays after a reconnect', async () => {
      stubFetch({ '/a.wav': 'ok' });
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeFakeAdapter().adapter;
      editor._peakPipeline = makeMockPeakPipeline();
      document.body.appendChild(editor);
      const track = document.createElement('daw-track') as DawTrackElement;
      track.setAttribute('name', 'P');
      let added: Promise<string> | undefined;
      editor.addEventListener(
        'daw-track-connected',
        () => {
          expect(editor._pending.has(track.trackId)).toBe(true);
          added = editor.addClip(track.trackId, { src: '/a.wav', start: 0 });
        },
        { once: true }
      );
      editor.appendChild(track);
      await settle(editor);
      await added;
      expect(counts(editor)).toEqual([['P', 1]]);
      editor.remove();
      document.body.appendChild(editor);
      await flush();
      expect(counts(editor)).toEqual([['P', 1]]);
    });
  });
});

describe('editor.removeClip of a <daw-clip> the page has already removed: the page removal wins (maintainer, 2026-12-14)', () => {
  const clipsOf = (editor: DawEditorElement) =>
    editor.arrangement.getTracks().map((t) => t.clips.length);

  async function oneClip() {
    stubFetch({ '/a.wav': 'ok' });
    const editor = document.createElement('daw-editor') as DawEditorElement;
    editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
    (editor as unknown as { _peakPipeline: unknown })._peakPipeline = makeMockPeakPipeline();
    editor.innerHTML = '<daw-track name="X"><daw-clip src="/a.wav"></daw-clip></daw-track>';
    document.body.appendChild(editor);
    await settle(editor);
    await vi.waitFor(() => expect(clipsOf(editor)).toEqual([1]));
    expect(editor.arrangement.canUndo).toBe(false);
    return { editor, clip: editor.querySelector('daw-clip') as DawClipElement };
  }

  it('on a detached editor: gone for good, with no undo step', async () => {
    const { editor, clip } = await oneClip();
    editor.remove();
    clip.remove();
    editor.removeClip(clip.clipId);
    expect(clipsOf(editor)).toEqual([0]);
    expect(editor.arrangement.canUndo).toBe(false);
    document.body.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
    await settle(editor);
    expect(clipsOf(editor)).toEqual([0]);
    expect(editor.arrangement.canUndo).toBe(false);
  });

  it('on a connected editor, before the editor has seen the element go: gone for good, with no undo step', async () => {
    const { editor, clip } = await oneClip();
    clip.remove();
    editor.removeClip(clip.clipId);
    await settle(editor);
    expect(clipsOf(editor)).toEqual([0]);
    expect(editor.arrangement.canUndo).toBe(false);
  });

  for (const reconnect of [false, true]) {
    it(`a detached editor.removeClip, Undo${reconnect ? ' after a reconnect' : ''}, and removeClip again: each one undo step`, async () => {
      const { editor, clip } = await oneClip();
      editor.remove();
      editor.removeClip(clip.clipId); // its element is in the editor: the user's edit
      expect(clipsOf(editor)).toEqual([0]);
      if (reconnect) {
        document.body.appendChild(editor);
        editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
        await settle(editor);
      }
      editor.arrangement.undo(); // the clip is back, with no element
      expect(clipsOf(editor)).toEqual([1]);
      editor.removeClip(clip.clipId);
      expect(clipsOf(editor)).toEqual([0]);
      expect(editor.arrangement.canUndo).toBe(true);
      editor.arrangement.undo();
      expect(clipsOf(editor)).toEqual([1]);
    });
  }

  it('after the page removal, a clip the app adds under the same id is an undo step to remove', async () => {
    const { editor, clip } = await oneClip();
    const held = editor.arrangement.getTracks()[0].clips[0];
    const trackId = editor.arrangement.getTracks()[0].id;
    editor.remove();
    clip.remove();
    editor.removeClip(clip.clipId); // the page's removal: gone for good
    expect(clipsOf(editor)).toEqual([0]);
    editor.arrangement.addClip(trackId, held, { undoable: true });
    expect(clipsOf(editor)).toEqual([1]);
    editor.removeClip(clip.clipId); // no <daw-clip> declares it now: the user's edit
    expect(clipsOf(editor)).toEqual([0]);
    editor.arrangement.undo();
    expect(clipsOf(editor)).toEqual([1]);
  });

  it('a <daw-clip> still in the editor: one undo step, its element removed', async () => {
    const { editor, clip } = await oneClip();
    editor.removeClip(clip.clipId);
    await settle(editor);
    expect(clip.isConnected).toBe(false);
    expect(clipsOf(editor)).toEqual([0]);
    expect(editor.arrangement.canUndo).toBe(true);
  });
});

describe('a <daw-clip> the page removes after a move to another track is gone for good (#1233)', () => {
  const counts = (editor: DawEditorElement) =>
    editor.arrangement.getTracks().map((t) => [t.name, t.clips.length]);

  /** Tracks X (with one `<daw-clip>`) and Y, and the clip's element moved into Y. */
  async function movedClip() {
    stubFetch({ '/a.wav': 'ok' });
    const editor = document.createElement('daw-editor') as DawEditorElement;
    editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
    (editor as unknown as { _peakPipeline: unknown })._peakPipeline = makeMockPeakPipeline();
    editor.innerHTML =
      '<daw-track name="X"><daw-clip src="/a.wav"></daw-clip></daw-track>' +
      '<daw-track name="Y"></daw-track>';
    document.body.appendChild(editor);
    await settle(editor);
    const clip = editor.querySelector('daw-clip') as DawClipElement;
    await vi.waitFor(() =>
      expect(counts(editor)).toEqual([
        ['X', 1],
        ['Y', 0],
      ])
    );
    editor.querySelectorAll('daw-track')[1].appendChild(clip);
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 0],
      ['Y', 1],
    ]);
    return { editor, clip };
  }

  it('no Undo brings it back', async () => {
    const { editor, clip } = await movedClip();
    clip.remove();
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 0],
      ['Y', 0],
    ]);
    while (editor.arrangement.canUndo) {
      editor.undo();
      await settle(editor);
      expect(counts(editor)).toEqual([
        ['X', 0],
        ['Y', 0],
      ]);
    }
  });

  it('editor.removeClip(clipId) after the move was undone: the element goes with the clip, one undo step', async () => {
    const { editor, clip } = await movedClip();
    editor.undo(); // the clip is on X again; its element stays in Y
    await settle(editor);
    editor.removeClip(clip.clipId);
    await settle(editor);
    expect(clip.isConnected).toBe(false);
    expect(counts(editor)).toEqual([
      ['X', 0],
      ['Y', 0],
    ]);
    editor.undo(); // the user's edit: the clip comes back, with no element
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 1],
      ['Y', 0],
    ]);
  });

  it('editor.removeClip(clipId) after the move was undone: its undo step survives a reconnect', async () => {
    const { editor, clip } = await movedClip();
    editor.undo();
    await settle(editor);
    editor.removeClip(clip.clipId);
    await settle(editor);
    editor.remove();
    document.body.appendChild(editor);
    // A disconnect disposes the engine with its adapter: a fresh one plays on.
    editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 0],
      ['Y', 0],
    ]);
    expect(editor.arrangement.canUndo).toBe(true);
    editor.undo();
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 1],
      ['Y', 0],
    ]);
  });

  it('editor.removeClip(clipId) on a detached editor after the move was undone: one undo step, as connected', async () => {
    const { editor, clip } = await movedClip();
    editor.undo(); // the clip is on X again; its element stays in Y
    await settle(editor);
    const steps = (editor.arrangement as unknown as { _history: { undo: unknown[] } })._history.undo
      .length;
    editor.remove();
    editor.removeClip(clip.clipId);
    expect(clip.isConnected).toBe(false);
    expect(counts(editor)).toEqual([
      ['X', 0],
      ['Y', 0],
    ]);
    document.body.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter as unknown as DawEditorElement['adapter'];
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 0],
      ['Y', 0],
    ]);
    expect(
      (editor.arrangement as unknown as { _history: { undo: unknown[] } })._history.undo.length
    ).toBe(steps + 1);
    editor.undo(); // the user's edit: the clip comes back, with no element
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 1],
      ['Y', 0],
    ]);
  });

  it('removed after the move was undone: it goes at once, and no Redo brings it back', async () => {
    const { editor, clip } = await movedClip();
    editor.undo();
    await settle(editor);
    clip.remove();
    await settle(editor);
    expect(counts(editor)).toEqual([
      ['X', 0],
      ['Y', 0],
    ]);
    while (editor.arrangement.canRedo) {
      editor.redo();
      await settle(editor);
      expect(counts(editor)).toEqual([
        ['X', 0],
        ['Y', 0],
      ]);
    }
  });
});
