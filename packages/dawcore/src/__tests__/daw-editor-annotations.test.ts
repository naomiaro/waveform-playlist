import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { createAnnotationId } from '@waveform-playlist/core';
import '../index'; // registers all elements

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-ruler');
  await import('../elements/daw-grid');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no fetch in layout tests')));
  // happy-dom canvas getContext returns null — ruler/grid/piano-roll drawing needs a mock.
  const mockCtx = {
    clearRect: vi.fn(),
    resetTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    rect: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    roundRect: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: '',
    globalAlpha: 1,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx as any);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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
    setMusicalTime: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: vi.fn().mockReturnValue(0),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

async function makeEditor(trackCount = 1, attrs: Record<string, string> = {}) {
  const editor = document.createElement('daw-editor') as any;
  editor.adapter = makeMockAdapter();
  for (const [k, v] of Object.entries(attrs)) editor.setAttribute(k, v);
  document.body.appendChild(editor);
  for (let i = 0; i < trackCount; i++) {
    await editor.addTrack({ name: `T${i}`, midi: { notes: NOTES } });
  }
  await editor.updateComplete;
  return editor;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

/** An annotation track, with the flag the editor sets while it draws it. */
type DrawnTrack = HTMLElement & { _isDrawnByEditor?: boolean };

describe('<daw-editor> annotation lanes', () => {
  it('renders a lane with positioned boxes for a declarative annotation track', async () => {
    const editor = await makeEditor(); // loaded editor with ≥1 track
    editor.innerHTML +=
      '<daw-annotation-track id="lyrics">' +
      '<daw-annotation id="a" start="1" end="3">Hello</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const lane = editor.shadowRoot!.querySelector('.annotation-lane');
    expect(lane).toBeTruthy();
    const box = editor.shadowRoot!.querySelector('.annotation-box') as HTMLElement;
    expect(box).toBeTruthy();
    expect(box.getAttribute('data-annotation-id')).toBe('a');
    expect(box.style.left).toBe(Math.floor((1 * editor.effectiveSampleRate) / 1024) + 'px');
    editor.remove();
  });

  it('the box the playhead is in has aria-current while playing; daw-stop removes it (#1080)', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track id="lyrics">' +
      '<daw-annotation id="a" start="1" end="3">Hello</daw-annotation>' +
      '<daw-annotation id="b" start="3" end="5">World</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const current = () =>
      [...editor.shadowRoot!.querySelectorAll('.annotation-box[aria-current="true"]')].map((el) =>
        (el as HTMLElement).getAttribute('data-annotation-id')
      );
    expect(current()).toEqual([]);

    vi.spyOn(editor, 'isPlaying', 'get').mockReturnValue(true);
    editor.dispatchEvent(new CustomEvent('daw-timeupdate', { detail: { time: 3.5 } }));
    await editor.updateComplete;
    expect(current()).toEqual(['b']);

    editor.dispatchEvent(new CustomEvent('daw-stop'));
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.annotation-box[aria-current]')).toBeNull();
    editor.remove();
  });

  it('extends the temporal-mode timeline width to cover an annotation past the audio', async () => {
    const editor = await makeEditor(1);
    const annotationEnd = 1000; // seconds — far past the short MIDI-clip duration
    editor.innerHTML += `<daw-annotation-track><daw-annotation start="0" end="${annotationEnd}">x</daw-annotation></daw-annotation-track>`;
    await flush();
    await editor.updateComplete;
    const timeline = editor.shadowRoot!.querySelector('.timeline') as HTMLElement;
    expect(timeline).toBeTruthy();
    const widthPx = parseFloat(timeline.style.width);
    const expectedMin = Math.floor(
      (annotationEnd * editor.effectiveSampleRate) / editor.samplesPerPixel
    );
    expect(widthPx).toBeGreaterThanOrEqual(expectedMin);
    editor.remove();
  });

  it('removing the annotation track removes the lane', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track><daw-annotation start="0" end="1">x</daw-annotation></daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    editor.querySelector('daw-annotation-track')!.remove();
    await flush();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.annotation-lane')).toBeNull();
    editor.remove();
  });

  it('re-derives tick annotation seconds when the engine BPM changes', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track id="ticks">' +
      '<daw-annotation id="t1" start-tick="960" end-tick="1920"></daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const el = editor.querySelector('#t1') as HTMLElement & { start: number; end: number };
    // Default 120 BPM, ppqn 960: 960 ticks = 0.5s.
    expect(el.start).toBeCloseTo(0.5);
    editor.bpm = 60;
    await editor.updateComplete;
    await flush();
    expect(el.start).toBeCloseTo(1);
    expect(el.end).toBeCloseTo(2);
    editor.remove();
  });

  it('box-label="id" renders element ids (or 1-based position) in the bars', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track id="s" box-label="id">' +
      '<daw-annotation id="7" start="0" end="1">First line of text</daw-annotation>' +
      '<daw-annotation start="1" end="2">Second line of text</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const labels = [...editor.shadowRoot!.querySelectorAll('.annotation-box-text')].map((s) =>
      s.textContent?.trim()
    );
    expect(labels).toEqual(['7', '2']); // explicit id, then position fallback
    editor.remove();
  });

  it('the sweep runs on a store change, on registration and on tempo callback changes; a refused ppqn sweeps nothing', async () => {
    const warn = vi.spyOn(console, 'warn');
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track id="ticks">' +
      '<daw-annotation id="t1" start="7" end="8" start-tick="960" end-tick="1920"></daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const el = editor.querySelector('#t1') as HTMLElement & {
      start: number;
      end: number;
      startTick: number | null;
    };
    // Registration: 120 BPM, ppqn 960: 960 ticks = 0.5 s (the declared 7–8 s is replaced).
    expect(el.start).toBeCloseTo(0.5);
    expect(el.end).toBeCloseTo(1);
    // A store change (a page request): derived in the same task.
    el.startTick = 480;
    expect(el.start).toBeCloseTo(0.25);
    // ppqn: refused once the engine is built (#1146), so nothing is swept.
    // The ppqn sweep runs on an editor without an engine (a test below).
    editor.ppqn = 480;
    expect(editor.ppqn).toBe(960);
    expect(el.start).toBeCloseTo(0.25);
    expect(el.end).toBeCloseTo(1);
    // The tempo callbacks (both set: a variable-tempo map). While only one is
    // set the sweep waits: no missing-callback warning.
    editor.ticksToSeconds = (t: number) => t / 100;
    editor.secondsToTicks = (s: number) => s * 100;
    expect(el.start).toBeCloseTo(4.8);
    expect(el.end).toBeCloseTo(19.2);
    const missing = warn.mock.calls.filter((c) => String(c[0]).includes('Both callbacks'));
    expect(missing).toEqual([]);
    // The attributes keep the page's declaration; the sweep never asked the
    // element (in an editor a seconds set on a live tick-based annotation is
    // refused with a warning).
    expect(el.getAttribute('start')).toBe('7');
    const derived = warn.mock.calls.filter((c) => String(c[0]).includes('derived from'));
    expect(derived).toEqual([]);
    editor.remove();
  });

  it('a tempo change during a drag cancels it before the sweep', async () => {
    const editor = await makeEditor(1);
    editor.innerHTML +=
      '<daw-annotation-track id="lane" editable link-endpoints>' +
      '<daw-annotation id="a" start-tick="1920" end-tick="5760">A</daw-annotation>' +
      '<daw-annotation id="b" start-tick="5760" end-tick="9600">B</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const track = editor.querySelector('#lane');
    const drag = editor._annotationDrag;
    const pointer = (clientX: number) => ({
      target: editor.shadowRoot!.querySelector(
        '.annotation-box[data-annotation-id="a"] .annotation-boundary[data-edge="end"]'
      ),
      clientX,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      stopPropagation() {},
      preventDefault() {},
    });
    const dragAEnd = () => {
      drag.onPointerDown(pointer(500), track);
      drag._onPointerMove(pointer(547)); // about +1 s (46.875 px per second)
      expect(track.annotations[0].end).toBeGreaterThan(3.9);
    };
    const noneInverted = () =>
      expect(track.annotations.every((x: { start: number; end: number }) => x.start <= x.end)).toBe(
        true
      );

    // bpm: a drag of a's end that carries b (a track is one kind, #960;
    // 120 BPM, ppqn 960: 1 s = 1920 ticks).
    dragAEnd();
    expect(track.annotations[1].startTick).toBe(track.annotations[0].endTick);
    editor.bpm = 60;
    await editor.updateComplete;
    await flush();
    expect(drag.isActive).toBe(false);
    expect(track.annotations).toMatchObject([
      { id: 'a', startTick: 1920, endTick: 5760, start: 2, end: 6 },
      { id: 'b', startTick: 5760, endTick: 9600, start: 6, end: 10 },
    ]);
    noneInverted();

    // ppqn: refused once the engine is built (#1146): the drag goes on and
    // nothing is swept. (A ppqn set without an engine: a test below.)
    await editor.updateComplete;
    dragAEnd();
    const during = track.annotations;
    const refused = vi.spyOn(console, 'warn').mockImplementation(() => {});
    editor.ppqn = 480;
    expect(refused).toHaveBeenCalledTimes(1);
    refused.mockRestore();
    expect(editor.ppqn).toBe(960);
    expect(drag.isActive).toBe(true);
    expect(track.annotations).toEqual(during);
    drag.cancel();

    // a tempo callback (one set already counts)
    await editor.updateComplete;
    dragAEnd();
    editor.ticksToSeconds = (t: number) => t / 480;
    expect(drag.isActive).toBe(false);
    expect(track.annotations[0]).toMatchObject({
      startTick: 1920,
      endTick: 5760,
      start: 4,
      end: 12,
    });
    editor.remove();
  });

  it('a bpm or ppqn set during a drag on an editor without an engine cancels it and sweeps', async () => {
    // No adapter: no engine, so no statechange.
    const editor = document.createElement('daw-editor') as Awaited<ReturnType<typeof makeEditor>>;
    document.body.appendChild(editor);
    await editor.updateComplete;
    editor.innerHTML +=
      '<daw-annotation-track id="lane" editable link-endpoints>' +
      '<daw-annotation id="a" start-tick="1920" end-tick="5760">A</daw-annotation>' +
      '<daw-annotation id="b" start-tick="5760" end-tick="9600">B</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const track = editor.querySelector('#lane');
    const drag = editor._annotationDrag;
    const pointer = (clientX: number) => ({
      target: editor.shadowRoot!.querySelector(
        '.annotation-box[data-annotation-id="a"] .annotation-boundary[data-edge="end"]'
      ),
      clientX,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      stopPropagation() {},
      preventDefault() {},
    });
    drag.onPointerDown(pointer(500), track);
    drag._onPointerMove(pointer(547)); // about +1 s: a's end carries b
    expect(track.annotations[1].startTick).toBe(track.annotations[0].endTick);
    editor.bpm = 240;
    // At once: the drag is cancelled, then the seconds follow the ticks at 240 BPM.
    expect(drag.isActive).toBe(false);
    expect(track.annotations).toMatchObject([
      { id: 'a', startTick: 1920, endTick: 5760, start: 0.5, end: 1.5 },
      { id: 'b', startTick: 5760, endTick: 9600, start: 1.5, end: 2.5 },
    ]);
    drag._onPointerMove(pointer(560)); // ignored
    expect(track.annotations[1]).toMatchObject({ startTick: 5760, endTick: 9600 });
    // With no drag (no commit to sweep after), the set still sweeps.
    editor.bpm = 120;
    expect(track.annotations[1]).toMatchObject({ start: 3, end: 5 });
    // ppqn: with no engine the page's ppqn is taken; 480 ticks per quarter at
    // 120 BPM, so 1920 ticks = 2 s.
    await editor.updateComplete;
    drag.onPointerDown(pointer(500), track);
    drag._onPointerMove(pointer(547));
    expect(drag.isActive).toBe(true);
    editor.ppqn = 480;
    expect(drag.isActive).toBe(false);
    expect(track.annotations).toMatchObject([
      { id: 'a', startTick: 1920, endTick: 5760, start: 2, end: 6 },
      { id: 'b', startTick: 5760, endTick: 9600, start: 6, end: 10 },
    ]);
    // With no drag (no cancel that writes the lane back), the ppqn set still
    // sweeps: 240 ticks per quarter at 120 BPM, so 1920 ticks = 4 s.
    editor.ppqn = 240;
    expect(track.annotations).toMatchObject([
      { id: 'a', startTick: 1920, endTick: 5760, start: 4, end: 12 },
      { id: 'b', startTick: 5760, endTick: 9600, start: 12, end: 20 },
    ]);
    editor.remove();
  });

  it('a track removed from the editor during a drag on it cancels the drag; later moves write nothing', async () => {
    const editor = document.createElement('daw-editor') as Awaited<ReturnType<typeof makeEditor>>;
    document.body.appendChild(editor);
    await editor.updateComplete;
    editor.innerHTML +=
      '<daw-annotation-track id="lane" editable>' +
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const track = editor.querySelector('#lane');
    const drag = editor._annotationDrag;
    const boundary = editor.shadowRoot!.querySelector(
      '.annotation-box[data-annotation-id="a"] .annotation-boundary[data-edge="end"]'
    );
    const pointer = (clientX: number) => ({
      target: boundary,
      clientX,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      stopPropagation() {},
      preventDefault() {},
    });
    drag.onPointerDown(pointer(500), track);
    drag._onPointerMove(pointer(547)); // about +1 s
    expect(track.annotations[0].end).toBeGreaterThan(3.9);
    track.remove();
    await flush(); // the editor's observer sees the removal
    expect(drag.isActive).toBe(false);
    expect(track.annotations[0]).toMatchObject({ start: 1, end: 3 }); // put back
    drag._onPointerMove(pointer(560)); // ignored
    expect(track.annotations[0]).toMatchObject({ start: 1, end: 3 });
    editor.remove();
  });

  it('box-label id hides generated ids', async () => {
    const editor = await makeEditor();
    // The form generated until v18, which a page may have saved.
    const uuidForm = 'annotation-0f8fad5b-d9cb-469f-a165-70867728950e';
    editor.innerHTML +=
      '<daw-annotation-track id="s" box-label="id">' +
      '<daw-annotation id="annotation-1" start="0" end="1">a</daw-annotation>' +
      '<daw-annotation start="1" end="2">b</daw-annotation>' +
      `<daw-annotation id="${uuidForm}" start="2" end="3">c</daw-annotation>` +
      '<daw-annotation id="x" start="3" end="4">d</daw-annotation>' +
      `<daw-annotation id="${createAnnotationId()}" start="4" end="5">e</daw-annotation>` +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const labels = [...editor.shadowRoot!.querySelectorAll('.annotation-box-text')].map((s) =>
      s.textContent?.trim()
    );
    expect(labels).toEqual(['annotation-1', '2', '3', 'x', '5']);
    editor.remove();
  });

  it('box-label="none" renders empty bars even when text exists', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track box-label="none">' +
      '<daw-annotation start="0" end="1">Hidden in lane</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const label = editor.shadowRoot!.querySelector('.annotation-box-text');
    expect(label?.textContent?.trim()).toBe('');
    editor.remove();
  });

  it('blank-text annotations render as bars and the track works without any list', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track id="regions">' +
      '<daw-annotation start="0" end="1"></daw-annotation>' +
      '<daw-annotation start="1" end="2"></daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelectorAll('.annotation-box')).toHaveLength(2);
    const track = editor.querySelector('#regions') as any;
    track.selectNext();
    expect(track.activeAnnotationId).toBeTruthy(); // fully functional, no list anywhere
    editor.remove();
  });

  it('a <daw-annotation-track> in a shadow root inside the editor is refused with a warning (#978)', async () => {
    const editor = await makeEditor();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = document.createElement('div');
    host.attachShadow({ mode: 'open' }).innerHTML =
      '<daw-annotation-track><daw-annotation start="0" end="1">x</daw-annotation></daw-annotation-track>';
    editor.appendChild(host);
    await flush();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.annotation-lane')).toBeNull();
    const track = host.shadowRoot!.querySelector<DrawnTrack>('daw-annotation-track')!;
    expect(track._isDrawnByEditor).toBeFalsy();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('shadow root'));
    editor.remove();
  });

  it('an annotation track taken out of a removed wrapper in the same task loses its lane (#991)', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<div><daw-annotation-track><daw-annotation start="0" end="1">x</daw-annotation></daw-annotation-track></div>';
    await flush();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.annotation-lane')).toBeTruthy();
    const track = editor.querySelector('daw-annotation-track') as DrawnTrack;
    // The observer reads the removed wrapper when it runs: the track is no longer in it.
    track.parentElement!.remove();
    track.remove();
    await flush();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.annotation-lane')).toBeNull();
    expect(track._isDrawnByEditor).toBe(false);
    editor.remove();
  });

  it('an annotation track taken out of a wrapper moved out of the editor loses its lane, also while still on the page (#991)', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<div><daw-annotation-track><daw-annotation start="0" end="1">x</daw-annotation></daw-annotation-track></div>';
    await flush();
    await editor.updateComplete;
    const track = editor.querySelector('daw-annotation-track') as DrawnTrack;
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.appendChild(track.parentElement!);
    outside.appendChild(track); // connected, in no record the editor gets
    await flush();
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.annotation-lane')).toBeNull();
    expect(track._isDrawnByEditor).toBe(false);
    outside.remove();
    editor.remove();
  });

  it('renders the annotation track name in the controls-column lane spacer', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track name="Sections">' +
      '<daw-annotation start="0" end="1">x</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const spacer = editor.shadowRoot!.querySelector('.annotation-lane-spacer');
    expect(spacer).toBeTruthy();
    expect(spacer!.textContent?.trim()).toBe('Sections');
    editor.remove();
  });

  it('lane spacer stays empty when the annotation track has no name', async () => {
    const editor = await makeEditor();
    editor.innerHTML +=
      '<daw-annotation-track>' +
      '<daw-annotation start="0" end="1">x</daw-annotation>' +
      '</daw-annotation-track>';
    await flush();
    await editor.updateComplete;
    const spacer = editor.shadowRoot!.querySelector('.annotation-lane-spacer');
    expect(spacer!.textContent?.trim()).toBe('');
    editor.remove();
  });
});
