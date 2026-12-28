import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import { AnnotationController } from '../controllers/annotation-controller';
import { DEFAULT_ANNOTATION_LANE_HEIGHT } from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import { probeListeners } from './helpers/listener-probe';

const flush = () => new Promise((r) => setTimeout(r, 0));

function makeHost() {
  const host = document.createElement('div') as unknown as HTMLElement & {
    isPlaying: boolean;
    effectiveSampleRate: number;
    _renderSpp: number;
    seekTo: ReturnType<typeof vi.fn>;
    addController: ReturnType<typeof vi.fn>;
    removeController: ReturnType<typeof vi.fn>;
    requestUpdate: ReturnType<typeof vi.fn>;
    updateComplete: Promise<boolean>;
    _hasAnnotationTempo: boolean;
    _annotationTicksToSeconds: ReturnType<typeof vi.fn>;
    _annotationTrackDropped: ReturnType<typeof vi.fn>;
    _isAnnotationEdgeHeld: boolean;
    _annotationsChanged: ReturnType<typeof vi.fn>;
    _committedAnnotations(track: unknown, list: unknown): unknown;
  };
  Object.assign(host, {
    effectiveSampleRate: 48000,
    _renderSpp: 1024,
    seekTo: vi.fn(),
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
    _hasAnnotationTempo: true,
    _annotationTicksToSeconds: vi.fn((t: number) => t / 960), // 60 BPM at ppqn 960 → 1 beat = 1 second
    _annotationTrackDropped: vi.fn(),
    _isAnnotationEdgeHeld: false,
    _annotationsChanged: vi.fn(),
    _committedAnnotations: (_track: unknown, list: unknown) => list,
  });
  document.body.appendChild(host);
  return host;
}

describe('AnnotationController', () => {
  let host: ReturnType<typeof makeHost>;
  let controller: AnnotationController;
  let track: DawAnnotationTrackElement;

  beforeEach(async () => {
    host = makeHost();
    host.isPlaying = true;
    controller = new AnnotationController(host as never);
    controller.hostConnected();
    track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track.innerHTML = '<daw-annotation id="a" start="1" end="3">Hi</daw-annotation>';
    host.appendChild(track);
    await flush();
    controller.handleTrackConnected(track);
  });

  afterEach(() => {
    controller.hostDisconnected();
    host.remove();
    vi.restoreAllMocks();
  });

  it("the tempo sweep's write leaves the page's waiting sets waiting for the end of the task (#960)", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ticks = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    ticks.innerHTML =
      '<daw-annotation id="a" start="0" end="1" start-tick="0" end-tick="960">A</daw-annotation>' +
      '<daw-annotation id="b" start="1" end="2" start-tick="960" end-tick="1920">B</daw-annotation>' +
      '<daw-annotation id="c" start="2" end="3" start-tick="1920" end-tick="2880">C</daw-annotation>';
    host.appendChild(ticks);
    await flush();
    controller.handleTrackConnected(ticks);
    await flush();
    const el = (id: string) =>
      ticks.querySelector('#' + id) as HTMLElement & { startTick: number; endTick: number };
    el('a').endTick = 1440; // waits for b to move
    el('c').startTick = 2880; // lands, and the sweep writes its seconds
    el('c').endTick = 3840;
    await Promise.resolve();
    await Promise.resolve();
    el('b').startTick = 1920; // makes room for a, later in the same task
    el('b').endTick = 2880;
    await flush();
    await flush();
    expect(ticks.annotations.map((x) => [x.id, x.startTick, x.endTick, x.end])).toEqual([
      ['a', 0, 1440, 1.5],
      ['b', 1920, 2880, 3],
      ['c', 2880, 3840, 4],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('registers connected tracks and reports lane height', () => {
    expect(controller.tracks).toEqual([track]);
    expect(controller.totalLaneHeight).toBe(DEFAULT_ANNOTATION_LANE_HEIGHT);
  });

  it('deduplicates repeat registration of the same track', () => {
    controller.handleTrackConnected(track);
    expect(controller.tracks).toHaveLength(1);
  });

  it('unregisters a track removed from the DOM and requests an update', async () => {
    track.remove();
    await flush();
    expect(controller.tracks).toEqual([]);
    expect(host.requestUpdate).toHaveBeenCalled();
  });

  it('computes box pixel geometry from spp and sample rate', () => {
    // start 1s → 1 * 48000 / 1024 = 46.875 → floor 46
    // end 3s → 140.625 → floor 140; width = 94
    const geo = controller.boxGeometry({ id: 'a', start: 1, end: 3, lines: ['Hi'] }, 1024, 48000);
    expect(geo).toEqual({ left: 46, width: 94 });
  });

  it('unregisters a track removed inside a wrapper subtree and requests an update', async () => {
    const wrapper = document.createElement('div');
    const nestedTrack = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    nestedTrack.innerHTML = '<daw-annotation id="b" start="2" end="4">Bye</daw-annotation>';
    wrapper.appendChild(nestedTrack);
    host.appendChild(wrapper);
    await flush();
    controller.handleTrackConnected(nestedTrack);
    expect(controller.tracks).toContain(nestedTrack);

    host.requestUpdate.mockClear();
    wrapper.remove();
    await flush();

    expect(controller.tracks).not.toContain(nestedTrack);
    expect(host.requestUpdate).toHaveBeenCalled();
  });

  it("requests a host update on a change of the track's store (#983)", async () => {
    host.requestUpdate.mockClear();
    const el = track.querySelector('daw-annotation')! as HTMLElement & { end: number };
    el.end = 5;
    // The set lands at the end of the task (a microtask); the subscription runs
    // synchronously in the store's commit.
    await Promise.resolve();
    expect(host.requestUpdate).toHaveBeenCalled();
  });

  it('tells the host when a registered track leaves (the editor cancels a drag on it)', async () => {
    expect(host._annotationTrackDropped).not.toHaveBeenCalled();
    track.remove();
    await flush();
    expect(host._annotationTrackDropped).toHaveBeenCalledTimes(1);
    expect(host._annotationTrackDropped).toHaveBeenCalledWith(track);
  });

  it('sets _isDrawnByEditor while it draws a track, and clears it on removal and on disconnect (#983)', async () => {
    expect(track._isDrawnByEditor).toBe(true);
    track.remove();
    await flush();
    expect(track._isDrawnByEditor).toBe(false);
    host.appendChild(track);
    controller.handleTrackConnected(track);
    expect(track._isDrawnByEditor).toBe(true);
    controller.hostDisconnected();
    expect(track._isDrawnByEditor).toBe(false);
    // Unsubscribed: a store change asks for no update.
    host.requestUpdate.mockClear();
    (track.querySelector('daw-annotation') as HTMLElement & { end: number }).end = 6;
    expect(host.requestUpdate).not.toHaveBeenCalled();
  });

  it('the sweep skips NaN with a warning and does not loop', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 960 ticks give NaN, 4800 give -1; anything else is 960 ticks per second.
    host._annotationTicksToSeconds = vi.fn((t: number) =>
      t === 960 ? NaN : t === 4800 ? -1 : t / 960
    );
    const tickEl = (id: string, startTick: number, endTick: number) => {
      const el = document.createElement('daw-annotation') as HTMLElement & {
        start: number;
        end: number;
      };
      el.id = id;
      el.setAttribute('start', '2');
      el.setAttribute('end', '4');
      el.setAttribute('start-tick', String(startTick));
      el.setAttribute('end-tick', String(endTick));
      return el;
    };
    const t = tickEl('t', 0, 960); // only the end is unusable
    const u = tickEl('u', 4800, 5760); // only the start is unusable
    // In place of the seconds-based fixture: a track is all of one kind (#960).
    track.replaceChildren(t, u);
    await flush();
    const commits = vi.fn();
    const off = track.annotationStore.subscribe(commits);
    controller.deriveSecondsCaches();
    controller.deriveSecondsCaches();
    off();
    expect(commits).not.toHaveBeenCalled();
    expect([t.start, t.end, u.start, u.end]).toEqual([2, 4, 2, 4]);
    const messages = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('tick'));
    expect(messages).toEqual([
      '[dawcore] daw-annotation "t": tick-to-seconds gave NaN — seconds left as they are',
      '[dawcore] daw-annotation "u": tick-to-seconds gave -1 — seconds left as they are',
    ]);
  });

  it('the sweep leaves out a result at or past the clip-time limit; the others still get theirs (#1141)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 9600 ticks give the limit itself; anything else is 960 ticks per second.
    host._annotationTicksToSeconds = vi.fn((t: number) => (t === 9600 ? 2 ** 22 : t / 960));
    const tickEl = (id: string, startTick: number, endTick: number) => {
      const el = document.createElement('daw-annotation') as HTMLElement & {
        start: number;
        end: number;
      };
      el.id = id;
      el.setAttribute('start-tick', String(startTick));
      el.setAttribute('end-tick', String(endTick));
      return el;
    };
    const ok = tickEl('ok', 960, 1920);
    const over = tickEl('over', 4800, 9600);
    track.replaceChildren(ok, over);
    await flush();
    const overBefore = [over.start, over.end];
    controller.deriveSecondsCaches();
    expect([ok.start, ok.end]).toEqual([1, 2]);
    // Both of its seconds are left as they were, the start too.
    expect([over.start, over.end]).toEqual(overBefore);
    const messages = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('tick'));
    expect(messages).toEqual([
      `[dawcore] daw-annotation "over": tick-to-seconds gave ${2 ** 22} — seconds left as they are`,
    ]);
  });

  it('derives seconds caches for tick-based annotations (write-only-on-change)', async () => {
    const tickEl = document.createElement('daw-annotation') as HTMLElement & {
      startTick: number | null;
      endTick: number | null;
      start: number;
      end: number;
    };
    tickEl.setAttribute('start-tick', '960');
    tickEl.setAttribute('end-tick', '2880');
    track.replaceChildren(tickEl); // a track is all of one kind (#960)
    await flush();
    controller.deriveSecondsCaches();
    expect(tickEl.start).toBe(1); // 960 / 960
    expect(tickEl.end).toBe(3);
    // Second sweep with unchanged tempo: no writes → no update events.
    const spy = vi.fn();
    host.addEventListener('daw-annotation-update', spy);
    controller.deriveSecondsCaches();
    await flush();
    expect(spy).not.toHaveBeenCalled();
    host.removeEventListener('daw-annotation-update', spy);
  });

  it('re-derives when the conversion changes (BPM change)', async () => {
    const tickEl = document.createElement('daw-annotation') as HTMLElement & {
      start: number;
      end: number;
    };
    tickEl.setAttribute('start-tick', '960');
    tickEl.setAttribute('end-tick', '1920');
    track.replaceChildren(tickEl); // a track is all of one kind (#960)
    await flush();
    controller.deriveSecondsCaches();
    expect(tickEl.start).toBe(1);
    host._annotationTicksToSeconds = vi.fn((t: number) => t / 1920); // 120 BPM
    controller.deriveSecondsCaches();
    expect(tickEl.start).toBe(0.5);
    expect(tickEl.end).toBe(1);
  });

  it('boxGeometry uses tick math when ticksPerPixel is provided and data is tick-based', () => {
    const a = { id: 'x', start: 1, end: 3, lines: [''], startTick: 960, endTick: 3840 };
    // ticksPerPixel 10 → left round(96), width round(384) - 96 = 288.
    expect(controller.boxGeometry(a, 1024, 48000, 10)).toEqual({ left: 96, width: 288 });
    // Seconds-based data ignores ticksPerPixel (falls back to seconds math).
    const s = { id: 'y', start: 1, end: 3, lines: [''] };
    expect(controller.boxGeometry(s, 1024, 48000, 10)).toEqual(
      controller.boxGeometry(s, 1024, 48000)
    );
  });

  describe('playing highlight (daw-timeupdate)', () => {
    // The host IS the editor and daw-timeupdate/daw-stop are dispatched on
    // it directly — no document-level listening or target filtering needed.
    function dispatchTimeUpdate(time: number) {
      host.dispatchEvent(new CustomEvent('daw-timeupdate', { detail: { time } }));
    }

    function dispatchStop() {
      host.dispatchEvent(new CustomEvent('daw-stop'));
    }

    it('requests a host update when a timeupdate crosses into an annotation', () => {
      host.requestUpdate.mockClear();
      dispatchTimeUpdate(2); // inside annotation a (1-3)
      expect(host.requestUpdate).toHaveBeenCalled();
      expect(controller.getPlayingAnnotationId(track)).toBe('a');
    });

    it('does not request a host update for a second timeupdate inside the same annotation', () => {
      dispatchTimeUpdate(2);
      host.requestUpdate.mockClear();
      dispatchTimeUpdate(2.5);
      expect(host.requestUpdate).not.toHaveBeenCalled();
    });

    it('reports null once the playhead leaves the annotation into a gap', () => {
      dispatchTimeUpdate(2);
      host.requestUpdate.mockClear();
      dispatchTimeUpdate(4); // past annotation a's end (3)
      expect(host.requestUpdate).toHaveBeenCalled();
      expect(controller.getPlayingAnnotationId(track)).toBe(null);
    });

    it('clears the playing map and requests an update on daw-stop', () => {
      dispatchTimeUpdate(2);
      host.requestUpdate.mockClear();
      dispatchStop();
      expect(host.requestUpdate).toHaveBeenCalled();
      expect(controller.getPlayingAnnotationId(track)).toBe(null);
    });

    it('does not request an update on daw-stop when nothing was playing', () => {
      host.requestUpdate.mockClear();
      dispatchStop();
      expect(host.requestUpdate).not.toHaveBeenCalled();
    });
  });
});

describe('AnnotationController: its host listeners (D8, #848)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('go on hostDisconnected and come back on a reconnect', () => {
    const host = makeHost();
    const probe = probeListeners(host);
    const controller = new AnnotationController(host as never);
    controller.hostConnected();
    expect(probe.live()).toBe(3);
    controller.hostDisconnected();
    expect(probe.live()).toBe(0);
    host.dispatchEvent(new CustomEvent('daw-annotation-select'));
    expect(host.requestUpdate).not.toHaveBeenCalled();
    controller.hostConnected();
    expect(probe.live()).toBe(3);
    host.dispatchEvent(new CustomEvent('daw-annotation-select'));
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
    controller.hostDisconnected();
    expect(probe.live()).toBe(0);
  });
});
