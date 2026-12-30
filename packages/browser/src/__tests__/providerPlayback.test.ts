import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAnnotationLookup, createAnnouncer } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import { createHold } from '../providerInternals/hold';
import { createProviderPlayback } from '../providerInternals/createProviderPlayback';
import type { PlayerOfProvider } from '../providerInternals/createProviderPlayback';
import { evenTime } from './helpers/evenTime';

// What both providers share of playback (#1341), without a provider. The rules
// of the play state itself are core's (`playback/*.test.ts` there).

const ANNOTATIONS: AnnotationData[] = [
  { id: 'a', start: 0, end: 1, lines: ['a'] },
  { id: 'b', start: 1, end: 2, lines: ['b'] },
  // a gap between 2 and 3
  { id: 'c', start: 3, end: 4, lines: ['c'] },
];

afterEach(() => {
  vi.restoreAllMocks();
});

function setup({ annotations = ANNOTATIONS, isReady = true } = {}) {
  let frame: (() => void) | null = null;
  const heard = { time: 0, visualTime: 0 };
  const facts = {
    isReady,
    canPlay: true,
    isTakeRunning: false,
    isLooping: false,
    selection: { start: 0, end: 0 },
  };
  const player = {
    facts: () => ({ ...facts }),
    position: () => heard.time,
    refusesPlay: vi.fn(() => false),
    prepare: vi.fn(() => new Promise<void>(() => {})),
    start: vi.fn(),
    move: vi.fn(),
    setEnd: vi.fn(),
    pause: vi.fn(),
    silence: vi.fn(),
    place: vi.fn(),
    endTakes: vi.fn(),
    readFrame: () => ({ ...heard, axis: evenTime(1024) }),
    refused: vi.fn(),
  } satisfies PlayerOfProvider;
  const playingAnnotationIdRef = { current: null as string | null };
  const setPlayingAnnotationId = vi.fn((id: string | null) => {
    playingAnnotationIdRef.current = id;
  });
  const setActiveAnnotationId = vi.fn();
  const runFrameCallbacks = vi.fn();
  const animationFrameRef = { current: null as number | null };
  const currentTimeRef = { current: 0 };
  const visualTimeRef = { current: 0 };
  const isAutomaticScrollRef = { current: false };
  const scrollHold = createHold();
  const view = { scrollLeft: 0, clientWidth: 0, firstElementChild: null } as HTMLElement;
  const provided = createProviderPlayback({
    announcer: createAnnouncer(),
    getAnnotations: () => annotations,
    annotationLookup: createAnnotationLookup<AnnotationData>(),
    continuousPlayRef: { current: false },
    playingAnnotationIdRef,
    setPlayingAnnotationId,
    setActiveAnnotationId,
    animationFrameRef,
    startAnimationFrameLoop: (callback) => {
      frame = callback;
      animationFrameRef.current = (animationFrameRef.current ?? 0) + 1;
    },
    stopAnimationFrameLoop: () => {
      frame = null;
      animationFrameRef.current = null;
    },
    runFrameCallbacks,
    isAutomaticScrollRef,
    getScrollContainers: () => [view],
    scrollHold,
    currentTimeRef,
    visualTimeRef,
    playerRef: { current: player },
  });
  return {
    ...provided,
    player,
    facts,
    currentTimeRef,
    visualTimeRef,
    playingAnnotationIdRef,
    setPlayingAnnotationId,
    setActiveAnnotationId,
    runFrameCallbacks,
    runsFrames: () => frame !== null,
    isAutomaticScrollRef,
    scrollHold,
    view,
    /** One frame with the player at `time`; `visualTime` is what is heard there. */
    frameAt(time: number, visualTime = time) {
      heard.time = time;
      heard.visualTime = visualTime;
      frame?.();
    },
    kind: () => provided.playback.getSnapshot().kind,
  };
}

describe('the playing mark', () => {
  it('follows what is heard, is not set again in one annotation, and is cleared in a gap', async () => {
    const p = setup();
    await p.play(0);
    p.frameAt(1.05, 0.95);
    expect(p.playingAnnotationIdRef.current).toBe('a');
    p.frameAt(1.5);
    p.frameAt(1.6);
    expect(p.playingAnnotationIdRef.current).toBe('b');
    expect(p.setPlayingAnnotationId).toHaveBeenCalledTimes(2);
    p.frameAt(2.5);
    expect(p.playingAnnotationIdRef.current).toBeNull();
    // Past the end of every annotation: no annotation ends a plain play.
    p.frameAt(4.5);
    expect(p.kind()).toBe('playing');
  });

  it('a play of an annotation ends by the position of the player, and never marks the next one', () => {
    const p = setup();
    p.playAnnotation(ANNOTATIONS[0]);
    expect(p.setActiveAnnotationId).toHaveBeenCalledExactlyOnceWith('a');
    p.frameAt(0.99);
    expect(p.kind()).toBe('playing');
    p.frameAt(1, 0.95);
    expect(p.kind()).toBe('stopped');
    expect(p.setPlayingAnnotationId.mock.calls).toEqual([['a'], [null]]);
    expect(p.player.silence).toHaveBeenCalledExactlyOnceWith(0);
    expect(p.runsFrames()).toBe(false);
  });

  it('does nothing without annotations', async () => {
    const p = setup({ annotations: [] });
    await p.play(0);
    p.frameAt(1.5);
    expect(p.setPlayingAnnotationId).not.toHaveBeenCalled();
  });
});

describe('the frames and the times', () => {
  it('a play that waits from rest draws no frame, and shows its start', () => {
    const p = setup({ isReady: false });
    void p.play(3);
    expect(p.kind()).toBe('starting');
    expect(p.runsFrames()).toBe(false);
    expect(p.currentTimeRef.current).toBe(3);
    expect(p.visualTimeRef.current).toBe(3);
  });

  it('one that waits in place of a running play draws one frame, at its start', async () => {
    const p = setup();
    await p.play(0);
    p.frameAt(1.5);
    p.runFrameCallbacks.mockClear();
    p.facts.isReady = false;
    void p.play(3);
    expect(p.kind()).toBe('starting');
    expect(p.runsFrames()).toBe(false);
    expect(p.runFrameCallbacks).toHaveBeenCalledTimes(1);
    expect(p.runFrameCallbacks.mock.calls[0][0]).toMatchObject({ time: 3, visualTime: 3 });
  });

  it('automatic scroll waits while an edge is held, and goes on from where playback is', async () => {
    const p = setup();
    p.isAutomaticScrollRef.current = true;
    await p.play(0);
    p.frameAt(1);
    const before = p.view.scrollLeft;
    expect(before).toBeGreaterThan(0);
    const end = p.scrollHold.begin();
    p.frameAt(2);
    expect(p.view.scrollLeft).toBe(before);
    end();
    p.frameAt(3);
    expect(p.view.scrollLeft).toBeCloseTo(3 * before, -1);
  });

  it('a frame callback that pauses is the last thing of its frame', async () => {
    const p = setup();
    await p.play(0);
    p.runFrameCallbacks.mockImplementationOnce(() => p.pause());
    p.frameAt(1.5);
    expect(p.kind()).toBe('paused');
    expect(p.runsFrames()).toBe(false);
    expect(p.setPlayingAnnotationId).not.toHaveBeenCalled();
  });

  it('a report outside the frames ends a play too, and is ignored while nothing plays', async () => {
    const p = setup();
    p.playerReports(2.5);
    expect(p.currentTimeRef.current).toBe(0);
    await p.play(1, 1);
    p.playerReports(1.5);
    expect(p.currentTimeRef.current).toBe(1.5);
    p.playerReports(2);
    expect(p.kind()).toBe('stopped');
    expect(p.currentTimeRef.current).toBe(1);
  });
});

describe('the cursor a drag at rest draws', () => {
  it('is shown, and gone when it is dropped', () => {
    const p = setup();
    p.seekTo(9);
    p.drawDragCursor(2);
    expect(p.dragCursor.getSnapshot()).toBe(2);
    expect(p.currentTimeRef.current).toBe(2);
    expect(p.playback.getSnapshot().cursor).toBe(9);
    p.dropDragCursor();
    expect(p.dragCursor.getSnapshot()).toBeNull();
    expect(p.currentTimeRef.current).toBe(9);
  });

  it('is where a Play, and a take, begin', async () => {
    const p = setup();
    p.drawDragCursor(2);
    await p.play();
    expect(p.player.start).toHaveBeenCalledExactlyOnceWith(2, undefined);
    expect(p.dragCursor.getSnapshot()).toBeNull();

    const other = setup();
    other.drawDragCursor(2);
    other.facts.isTakeRunning = true;
    other.takesChanged(true);
    expect(other.playback.getSnapshot().cursor).toBe(2);
  });

  it('stays while a play waits for another player', () => {
    const p = setup({ isReady: false });
    void p.play(3);
    p.drawDragCursor(5);
    p.playback.send({ type: 'playerReplaced' });
    expect(p.currentTimeRef.current).toBe(5);
    p.dropDragCursor();
    expect(p.currentTimeRef.current).toBe(3);
  });

  it('a seek places the cursor in its stead; one that is refused leaves it', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = setup();
    p.drawDragCursor(2);
    p.seekTo(NaN);
    expect(p.dragCursor.getSnapshot()).toBe(2);
    p.seekTo(7);
    expect(p.dragCursor.getSnapshot()).toBeNull();
    expect(p.currentTimeRef.current).toBe(7);
  });
});

it('a play the player refuses is told to the provider, with the play already ended', async () => {
  const p = setup();
  const refusal = new Error('no audio');
  p.player.start.mockImplementationOnce(() => {
    throw refusal;
  });
  p.player.refused.mockImplementationOnce(() => {
    expect(p.kind()).toBe('stopped');
  });
  await p.play(2);
  expect(p.player.refused).toHaveBeenCalledExactlyOnceWith(refusal);
  expect(p.player.refused.mock.results[0].type).toBe('return');
  expect(p.currentTimeRef.current).toBe(2);
});
