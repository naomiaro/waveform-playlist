import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import { AnnotationController } from '../controllers/annotation-controller';
import { DEFAULT_ANNOTATION_LANE_HEIGHT, type SongTempo } from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import { songTempo } from './helpers/song-tempo';
import { probeListeners } from './helpers/listener-probe';
import { drawnSong } from './helpers/even-bars';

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
    _songTempo: () => SongTempo;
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
    _songTempo: () => songTempo(60), // a beat a second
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
    const inBeats = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    inBeats.innerHTML =
      '<daw-annotation id="a" start="0" end="1" start-beat="0" end-beat="1">A</daw-annotation>' +
      '<daw-annotation id="b" start="1" end="2" start-beat="1" end-beat="2">B</daw-annotation>' +
      '<daw-annotation id="c" start="2" end="3" start-beat="2" end-beat="3">C</daw-annotation>';
    host.appendChild(inBeats);
    await flush();
    controller.handleTrackConnected(inBeats);
    await flush();
    const el = (id: string) =>
      inBeats.querySelector('#' + id) as HTMLElement & { startBeat: number; endBeat: number };
    el('a').endBeat = 1.5; // waits for b to move
    el('c').startBeat = 3; // lands, and the sweep writes its seconds
    el('c').endBeat = 4;
    await Promise.resolve();
    await Promise.resolve();
    el('b').startBeat = 2; // makes room for a, later in the same task
    el('b').endBeat = 3;
    await flush();
    await flush();
    expect(inBeats.annotations.map((x) => [x.id, x.startBeat, x.endBeat, x.end])).toEqual([
      ['a', 0, 1.5, 1.5],
      ['b', 2, 3, 3],
      ['c', 3, 4, 4],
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
    const { axis } = drawnSong({ timebase: 'seconds', samplesPerPixel: 1024 });
    const geo = controller.boxGeometry({ id: 'a', start: 1, end: 3, lines: ['Hi'] }, axis);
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
    // Beat 1 gives NaN, beat 5 gives -1; any other beat is as many seconds.
    host._songTempo = () => ({
      ...songTempo(60),
      beatToSeconds: (beat) => (beat === 1 ? NaN : beat === 5 ? -1 : beat),
    });
    const beatEl = (id: string, startBeat: number, endBeat: number) => {
      const el = document.createElement('daw-annotation') as HTMLElement & {
        start: number;
        end: number;
      };
      el.id = id;
      el.setAttribute('start', '2');
      el.setAttribute('end', '4');
      el.setAttribute('start-beat', String(startBeat));
      el.setAttribute('end-beat', String(endBeat));
      return el;
    };
    const t = beatEl('t', 0, 1); // only the end is unusable
    const u = beatEl('u', 5, 6); // only the start is unusable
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
    const messages = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('beat'));
    expect(messages).toEqual([
      '[dawcore] daw-annotation "t": beat-to-seconds gave NaN — seconds left as they are',
      '[dawcore] daw-annotation "u": beat-to-seconds gave -1 — seconds left as they are',
    ]);
  });

  it('the sweep leaves out a result at or past the clip-time limit; the others still get theirs (#1141)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Beat 10 gives the limit itself; any other beat is as many seconds.
    host._songTempo = () => ({
      ...songTempo(60),
      beatToSeconds: (beat) => (beat === 10 ? 2 ** 22 : beat),
    });
    const beatEl = (id: string, startBeat: number, endBeat: number) => {
      const el = document.createElement('daw-annotation') as HTMLElement & {
        start: number;
        end: number;
      };
      el.id = id;
      el.setAttribute('start-beat', String(startBeat));
      el.setAttribute('end-beat', String(endBeat));
      return el;
    };
    const ok = beatEl('ok', 1, 2);
    const over = beatEl('over', 5, 10);
    track.replaceChildren(ok, over);
    await flush();
    const overBefore = [over.start, over.end];
    controller.deriveSecondsCaches();
    expect([ok.start, ok.end]).toEqual([1, 2]);
    // Both of its seconds are left as they were, the start too.
    expect([over.start, over.end]).toEqual(overBefore);
    const messages = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('beat'));
    expect(messages).toEqual([
      `[dawcore] daw-annotation "over": beat-to-seconds gave ${2 ** 22} — seconds left as they are`,
    ]);
  });

  it('derives seconds caches for beat-based annotations (write-only-on-change)', async () => {
    const beatEl = document.createElement('daw-annotation') as HTMLElement & {
      startBeat: number | null;
      endBeat: number | null;
      start: number;
      end: number;
    };
    beatEl.setAttribute('start-beat', '1');
    beatEl.setAttribute('end-beat', '3');
    track.replaceChildren(beatEl); // a track is all of one kind (#960)
    await flush();
    controller.deriveSecondsCaches();
    expect(beatEl.start).toBe(1);
    expect(beatEl.end).toBe(3);
    // Second sweep with unchanged tempo: no writes → no update events.
    const spy = vi.fn();
    host.addEventListener('daw-annotation-update', spy);
    controller.deriveSecondsCaches();
    await flush();
    expect(spy).not.toHaveBeenCalled();
    host.removeEventListener('daw-annotation-update', spy);
  });

  it('re-derives when the conversion changes (BPM change)', async () => {
    const beatEl = document.createElement('daw-annotation') as HTMLElement & {
      start: number;
      end: number;
    };
    beatEl.setAttribute('start-beat', '1');
    beatEl.setAttribute('end-beat', '2');
    track.replaceChildren(beatEl); // a track is all of one kind (#960)
    await flush();
    controller.deriveSecondsCaches();
    expect(beatEl.start).toBe(1);
    host._songTempo = () => songTempo(120);
    controller.deriveSecondsCaches();
    expect(beatEl.start).toBe(0.5);
    expect(beatEl.end).toBe(1);
  });

  it('boxGeometry uses the beats on even bars when data is beat-based', () => {
    const { axis } = drawnSong({ ticksPerPixel: 10 });
    const a = { id: 'x', start: 1, end: 3, lines: [''], startBeat: 1, endBeat: 4 };
    // 96 px a beat → left round(96), width round(384) - 96 = 288.
    expect(controller.boxGeometry(a, axis)).toEqual({ left: 96, width: 288 });
    // 0.995 * 96 = 95.52, on the pixel of the grid line there.
    expect(controller.boxGeometry({ ...a, startBeat: 0.995 }, axis)).toEqual({
      left: 96,
      width: 288,
    });
    // Seconds-based data is drawn where its seconds are: at 120 bpm, beats 2 and 6.
    const s = { id: 'y', start: 1, end: 3, lines: [''] };
    expect(controller.boxGeometry(s, axis)).toEqual({ left: 192, width: 384 });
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
