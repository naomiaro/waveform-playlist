// @vitest-environment jsdom
//
// #812: `clipIndex` in the drag data is the clip's position in the DRAWN row,
// which from the next change can include placeholders for clips that are still
// loading. Split and the clip drags find a clip by its id, never by
// `track.clips[clipIndex]`.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React, { startTransition } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { createValueSource } from '@waveform-playlist/core';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

const SAMPLE_RATE = 48000;

let selectedTrackId: string | null = 'track-1';
let currentTime = 0;
// How far the drawn playhead is behind the engine's own time.
let lookAhead = 0;
vi.mock('../contexts/providerContexts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/providerContexts')>()),
  useAudioSettings: () => ({ sampleRate: SAMPLE_RATE }),
  useZoom: () => ({ samplesPerPixel: 1000, canZoomIn: false, canZoomOut: false }),
  usePlaybackRefs: () => ({
    currentTimeRef: {
      get current() {
        return currentTime;
      },
    },
    visualTimeRef: {
      get current() {
        return currentTime - lookAhead;
      },
    },
  }),
  useSelectedTrackId: () => ({ selectedTrackId }),
}));

import { useClipDragHandlers } from '../hooks/useClipDragHandlers';
import { useClipSplitting } from '../hooks/useClipSplitting';
import { ArrangementContext, TrimPreviewContext } from '../contexts/providerContexts';
import type { TrimPreview } from '../providerInternals/useTrimPreview';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { MUSICAL_TIME } from './helpers/tempo';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  selectedTrackId = 'track-1';
  currentTime = 0;
  lookAhead = 0;
});

function clip(id: string, startSample: number, durationSamples: number): AudioClip {
  return {
    id,
    start: startSample / SAMPLE_RATE,
    duration: durationSamples / SAMPLE_RATE,
    offset: 1,
    sourceDuration: (durationSamples + 2 * SAMPLE_RATE) / SAMPLE_RATE,
  } as AudioClip;
}

// a (0..1 s), b (2..4 s), c (6..7 s), stored in that order
function makeTracks(): ClipTrack[] {
  return [
    {
      kind: 'audio',
      muted: false,
      soloed: false,
      volume: 1,
      pan: 0,
      id: 'track-1',
      name: 'Track 1',
      clips: [
        clip('a', 0, SAMPLE_RATE),
        clip('b', 2 * SAMPLE_RATE, 2 * SAMPLE_RATE),
        clip('c', 6 * SAMPLE_RATE, SAMPLE_RATE),
      ],
    } satisfies ClipTrack,
  ];
}

// The hooks read the arrangement from context (#812): a fake that hands out
// `tracks` and records the edits.
function fakeArrangement(initial: ClipTrack[] = makeTracks()) {
  const fake = {
    tracks: initial,
    getTracks: () => fake.tracks,
    musicalTime: MUSICAL_TIME,
    // An open trim follows changes of the tracks (#859); none are announced here.
    subscribe: () => () => {},
    constrainTrimDelta: vi.fn((_c: string, _b: string, delta: number) => delta),
    trimClip: vi.fn(),
    moveClip: vi.fn(),
    splitClip: vi.fn(),
  };
  return fake;
}
type FakeArrangement = ReturnType<typeof fakeArrangement>;

function withArrangement(
  fake: FakeArrangement,
  preview = createValueSource<TrimPreview | null>(null)
) {
  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <ArrangementContext value={fake as unknown as Arrangement}>
      <TrimPreviewContext value={preview}>{children}</TrimPreviewContext>
    </ArrangementContext>
  );
  return wrapper;
}

describe('splitClipAt by ids', () => {
  function setup() {
    const engine = fakeArrangement();
    const { result } = renderHook(() => useClipSplitting(), {
      wrapper: withArrangement(engine),
    });
    return { engine, result };
  }

  it('during playback, splitClipAtPlayhead splits where the playhead is drawn', () => {
    const { engine, result } = setup();
    currentTime = 3;
    lookAhead = 0.5;
    expect(result.current.splitClipAtPlayhead()).toBe(true);
    expect(engine.splitClip).toHaveBeenCalledWith('b', 2.5);
    // Drawn before the clip, although the engine is inside it already.
    currentTime = 2.2;
    expect(result.current.splitClipAtPlayhead()).toBe(false);
  });

  it('splits the named clip when it is not the first of its track', () => {
    const { engine, result } = setup();
    expect(result.current.splitClipAt('b', 3)).toBe(true);
    expect(engine.splitClip).toHaveBeenCalledTimes(1);
    expect(engine.splitClip).toHaveBeenCalledWith('b', 3);
  });

  it('finds the clip on whichever track holds it', () => {
    const [first] = makeTracks();
    const engine = fakeArrangement([
      first,
      {
        ...first,
        id: 'track-2',
        name: 'Track 2',
        clips: [clip('d', 2 * SAMPLE_RATE, SAMPLE_RATE)],
      },
    ]);
    const { result } = renderHook(() => useClipSplitting(), { wrapper: withArrangement(engine) });
    expect(result.current.splitClipAt('d', 2.5)).toBe(true);
    expect(engine.splitClip).toHaveBeenCalledWith('d', 2.5);
  });

  it('an unknown clip id returns false and changes nothing', () => {
    const { engine, result } = setup();
    expect(result.current.splitClipAt('nope', 3)).toBe(false);
    expect(engine.splitClip).not.toHaveBeenCalled();
  });

  it('the old arguments (a track id first) find no clip: false, no warning, nothing changes', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { engine, result } = setup();
    const split = result.current.splitClipAt as unknown as (...args: unknown[]) => boolean;
    expect(split('track-1', 'b', 3)).toBe(false);
    expect(engine.splitClip).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('the playhead split names the clip under the playhead on the selected track', () => {
    currentTime = 3;
    const { engine, result } = setup();
    expect(result.current.splitClipAtPlayhead()).toBe(true);
    expect(engine.splitClip).toHaveBeenCalledWith('b', 3);
  });
});

describe('a drag whose clipIndex does not match the clip', () => {
  function setup(tracks = makeTracks()) {
    const engine = fakeArrangement(tracks);
    const preview = createValueSource<TrimPreview | null>(null);
    const hook = renderHook(() => useClipDragHandlers(), {
      wrapper: withArrangement(engine, preview),
    });
    const setTracks = (next: ClipTrack[]) => {
      engine.tracks = next;
      hook.rerender();
    };
    return { hook, engine, setTracks, preview: () => preview.source.getSnapshot() };
  }

  // `b` is at index 1 of the track; the drag data says 0 (a placeholder row).
  function event(dx: number, data: Record<string, unknown>, canceled = false) {
    return {
      canceled,
      to: { x: 100 + dx, y: 0 },
      operation: {
        source: { data: { trackIndex: 0, clipIndex: 0, ...data } },
        position: { initial: { x: 100, y: 0 }, current: { x: 100, y: 0 } },
        transform: { x: dx, y: 0 },
      },
    } as never;
  }

  it('a trim still previews and trims the clip named by clipId', () => {
    const { hook, engine, preview } = setup();
    const data = { clipId: 'b', boundary: 'left' };
    hook.result.current.onDragStart(event(0, data));
    hook.result.current.onDragMove(event(-10, data));
    expect(preview()).toMatchObject({
      clipId: 'b',
      start: (2 * SAMPLE_RATE - 10000) / SAMPLE_RATE,
    });
    hook.result.current.onDragEnd(event(-10, data));
    expect(engine.trimClip).toHaveBeenCalledWith('b', 'left', -10000 / SAMPLE_RATE);
  });

  it('a trim is held back by the neighbours of the clip named by clipId', () => {
    // b has plenty of audio before it, so only its neighbour a (ending at 1 s)
    // can stop a trim to the left: by 1 s, not by the 5 s of the pointer.
    const tracks = makeTracks();
    const [a, b, c] = tracks[0].clips;
    const roomy = { ...b, offset: 5, sourceDuration: 8 };
    const { hook, engine, preview } = setup([{ ...tracks[0], clips: [a, roomy, c] } as ClipTrack]);
    const data = { clipId: 'b', boundary: 'left' };
    hook.result.current.onDragStart(event(0, data));
    hook.result.current.onDragMove(event(-5000, data));
    expect(preview()).toMatchObject({ clipId: 'b', start: 1 });
    hook.result.current.onDragEnd(event(-5000, data));
    expect(engine.trimClip).toHaveBeenCalledWith('b', 'left', -1);
  });

  it('a trim of the right boundary is held back by the source of the clip named by clipId', () => {
    // b has 1 s of audio left after its end (c is 2 s away): the clip at
    // clipIndex 0 has other bounds.
    const tracks = makeTracks();
    const [a, b, c] = tracks[0].clips;
    const roomy = { ...b, offset: 5, sourceDuration: 8 };
    const { hook, engine, preview } = setup([{ ...tracks[0], clips: [a, roomy, c] } as ClipTrack]);
    const data = { clipId: 'b', boundary: 'right' };
    hook.result.current.onDragStart(event(0, data));
    hook.result.current.onDragMove(event(5000, data));
    expect(preview()).toMatchObject({ duration: 3 });
    hook.result.current.onDragEnd(event(5000, data));
    expect(engine.trimClip).toHaveBeenCalledWith('b', 'right', 1);
  });

  it('a trim follows a neighbour that is replaced mid-drag', () => {
    const tracks = makeTracks();
    const [a, b, c] = tracks[0].clips;
    const roomy = { ...b, offset: 5, sourceDuration: 8 };
    const { hook, setTracks, preview } = setup([
      { ...tracks[0], clips: [a, roomy, c] } as ClipTrack,
    ]);
    const data = { clipId: 'b', boundary: 'left' };
    hook.result.current.onDragStart(event(0, data));
    // a is replaced by a longer one, ending at 1.5 s: 0.5 s is left to trim.
    setTracks([
      {
        ...tracks[0],
        clips: [{ ...a, duration: 1.5 }, roomy, c],
      } as ClipTrack,
    ]);
    hook.result.current.onDragMove(event(-5000, data));
    expect(preview()).toMatchObject({ start: 1.5 });
  });

  it('a move still moves the clip named by clipId', () => {
    const { hook, engine } = setup();
    const data = { clipId: 'b' };
    hook.result.current.onDragStart(event(0, data));
    hook.result.current.onDragEnd(event(5, data));
    expect(engine.moveClip).toHaveBeenCalledWith('b', 5000 / SAMPLE_RATE);
  });

  it('a trim of a clip id that is not in the track does nothing and does not throw', () => {
    const { hook, engine, preview } = setup();
    const data = { clipId: 'placeholder', boundary: 'left', clipIndex: 1 };
    expect(() => {
      hook.result.current.onDragStart(event(0, data));
      hook.result.current.onDragMove(event(-10, data));
      hook.result.current.onDragEnd(event(-10, data));
    }).not.toThrow();
    expect(preview()).toBeNull();
    expect(engine.constrainTrimDelta).not.toHaveBeenCalled();
    expect(engine.trimClip).not.toHaveBeenCalled();
  });
});

describe('a drag follows its clip and its track by id', () => {
  function setup() {
    const engine = fakeArrangement();
    const preview = createValueSource<TrimPreview | null>(null);
    const hook = renderHook(() => useClipDragHandlers(), {
      wrapper: withArrangement(engine, preview),
    });
    const setTracks = (next: ClipTrack[]) => {
      engine.tracks = next;
      hook.rerender();
    };
    type Name = 'onDragStart' | 'onDragMove' | 'onDragEnd';
    // As dnd-kit 0.5.0 calls them: move and end inside `startTransition`.
    const dispatch = (name: Name, e: never) =>
      act(() => {
        const handler = hook.result.current[name] as (e: never) => void;
        if (name === 'onDragStart') handler(e);
        else startTransition(() => handler(e));
      });
    return { engine, setTracks, dispatch, preview: () => preview.source.getSnapshot() };
  }

  function event(dx: number, data: Record<string, unknown>) {
    return {
      canceled: false,
      to: { x: 100 + dx, y: 0 },
      operation: {
        source: { data: { trackIndex: 0, clipIndex: 1, ...data } },
        position: { initial: { x: 100, y: 0 }, current: { x: 100, y: 0 } },
        transform: { x: dx, y: 0 },
      },
    } as never;
  }

  it("a trim keeps following the pointer when the track's row position changes mid-drag", () => {
    const { engine, setTracks, dispatch, preview } = setup();
    const data = { clipId: 'b', boundary: 'right' };
    dispatch('onDragStart', event(0, data));
    dispatch('onDragMove', event(-10, data));
    // Another track is put above it: track-1 is now the second row, and the
    // drag data still says row 0.
    const other = { id: 'track-0', name: 'Track 0', clips: [] } as unknown as ClipTrack;
    setTracks([other, ...makeTracks()]);
    dispatch('onDragMove', event(-20, data));
    expect(preview()).toMatchObject({
      trackId: 'track-1',
      clipId: 'b',
      duration: (2 * SAMPLE_RATE - 20000) / SAMPLE_RATE,
    });
    dispatch('onDragEnd', event(-20, data));
    expect(engine.trimClip).toHaveBeenCalledWith('b', 'right', -20000 / SAMPLE_RATE);
  });

  it('a move of a clip id that is not in the track makes no engine call', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { engine, dispatch } = setup();
    const data = { clipId: 'placeholder' };
    dispatch('onDragStart', event(0, data));
    dispatch('onDragEnd', event(5, data));
    expect(engine.moveClip).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('The move was dropped'));
  });
});

describe('ClipCollisionModifier by id', () => {
  it('constrains the clip named by clipId, not the one at clipIndex', () => {
    const tracks = makeTracks();
    const modifier = new ClipCollisionModifier({} as never, {
      arrangement: fakeArrangement(tracks) as unknown as Arrangement,
      samplesPerPixel: 1000,
      sampleRate: SAMPLE_RATE,
    });
    // b may move left by at most 1 s (a ends at 1 s, b starts at 2 s): 48 px.
    const op = (clipId: string) =>
      ({
        transform: { x: -500, y: 0 },
        source: { data: { clipId, trackIndex: 0, clipIndex: 0 } },
      }) as unknown as Parameters<ClipCollisionModifier['apply']>[0];
    expect(modifier.apply(op('b')).x).toBeCloseTo(-SAMPLE_RATE / 1000);
    // An id that is not in the track leaves the transform alone.
    expect(modifier.apply(op('placeholder')).x).toBe(-500);
  });
});

// #934: the row index in the drag data is the row the clip was DRAWN in.
// With the track's id in the data, a row order that changed between the
// render and the drag start cannot hand the drag to another track.
describe('a drag finds its track by the id in the drag data', () => {
  // Upper holds clip `x` at 0 s, lower clip `y` at 3 s (a clip id is on one
  // track only, #1034).
  const upper = () =>
    ({
      kind: 'audio',
      muted: false,
      soloed: false,
      volume: 1,
      pan: 0,
      id: 'upper',
      name: 'Upper',
      clips: [clip('x', 0, SAMPLE_RATE)],
    }) satisfies ClipTrack;
  const lower = () =>
    ({
      kind: 'audio',
      muted: false,
      soloed: false,
      volume: 1,
      pan: 0,
      id: 'lower',
      name: 'Lower',
      clips: [clip('y', 3 * SAMPLE_RATE, SAMPLE_RATE)],
    }) satisfies ClipTrack;

  function setup() {
    // Drawn as [upper, lower]; reordered to [lower, upper] before the drag
    // starts, so the data of upper's clip still says row 0.
    const engine = fakeArrangement([upper(), lower()]);
    const preview = createValueSource<TrimPreview | null>(null);
    const hook = renderHook(() => useClipDragHandlers(), {
      wrapper: withArrangement(engine, preview),
    });
    engine.tracks = [lower(), upper()];
    return { hook, engine, preview: () => preview.source.getSnapshot() };
  }

  function event(dx: number, data: Record<string, unknown>) {
    return {
      canceled: false,
      to: { x: 100 + dx, y: 0 },
      operation: {
        source: { data: { trackIndex: 0, clipIndex: 0, clipId: 'x', ...data } },
        position: { initial: { x: 100, y: 0 }, current: { x: 100, y: 0 } },
        transform: { x: dx, y: 0 },
      },
    } as never;
  }

  it('a move with a row index that is out of date moves the clip of the named track', () => {
    const { hook, engine } = setup();
    const data = { trackId: 'upper' };
    hook.result.current.onDragStart(event(0, data));
    hook.result.current.onDragEnd(event(5, data));
    expect(engine.moveClip).toHaveBeenCalledTimes(1);
    expect(engine.moveClip).toHaveBeenCalledWith('x', 5000 / SAMPLE_RATE);
  });

  it('a trim with a row index that is out of date trims the clip of the named track', () => {
    const { hook, engine, preview } = setup();
    const data = { trackId: 'upper', boundary: 'right' };
    hook.result.current.onDragStart(event(0, data));
    hook.result.current.onDragMove(event(-10, data));
    expect(preview()).toMatchObject({ trackId: 'upper', clipId: 'x', start: 0 });
    hook.result.current.onDragEnd(event(-10, data));
    expect(engine.trimClip).toHaveBeenCalledWith('x', 'right', -10000 / SAMPLE_RATE);
  });

  it('a drop whose drag start was not seen moves the clip of the named track', () => {
    const { hook, engine } = setup();
    hook.result.current.onDragEnd(event(5, { trackId: 'upper' }));
    expect(engine.moveClip).toHaveBeenCalledWith('x', 5000 / SAMPLE_RATE);
  });

  it('a track id that is not in the arrangement is not replaced by the row index', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { hook, engine, preview } = setup();
    const data = { trackId: 'gone' };
    hook.result.current.onDragStart(event(0, data));
    hook.result.current.onDragEnd(event(5, data));
    hook.result.current.onDragStart(event(0, { ...data, boundary: 'left' }));
    hook.result.current.onDragMove(event(-10, { ...data, boundary: 'left' }));
    expect(preview()).toBeNull();
    hook.result.current.onDragEnd(event(-10, { ...data, boundary: 'left' }));
    expect(engine.moveClip).not.toHaveBeenCalled();
    expect(engine.trimClip).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('track "gone"'));
  });

  it('data without a track id (a Clip drawn without one) still goes by the row', () => {
    const { hook, engine } = setup();
    hook.result.current.onDragStart(event(0, { clipId: 'y' }));
    hook.result.current.onDragEnd(event(5, { clipId: 'y' }));
    expect(engine.moveClip).toHaveBeenCalledWith('y', 5000 / SAMPLE_RATE);
  });
});
