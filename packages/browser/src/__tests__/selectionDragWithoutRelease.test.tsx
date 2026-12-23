// @vitest-environment jsdom
//
// A selection drag that ends without a release (the window lost the focus, the
// release was lost, the view left the page) changes nothing, under both
// providers, as in `<daw-editor>` (#1270). And a drag during which a play is
// still waiting moves that play with its release, not before.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React, { useState } from 'react';
import WaveformData from 'waveform-data';
import { type SnapTo, createAnnotationStore, type ClipTrack } from '@waveform-playlist/core';
import { takePosition } from '@waveform-playlist/engine';
import type { Arrangement, PlayoutAdapter } from '@waveform-playlist/engine';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { MediaElementProvider } from '../MediaElementProvider';
import { TestProvider } from './helpers/arrangementProvider';
import { addFakeTake } from './helpers/fakeTake';
import {
  useArrangement,
  useCurrentTime,
  useEditorControls,
  useEngineRefs,
  useIsPlaying,
  usePlaybackControls,
  useSelection,
} from '../contexts/providerContexts';
import { ClipInteractionOptions } from '../index';
import { useSelectionDrag } from '../hooks/useSelectionDrag';

const RATE = 48000;
const SAMPLES_PER_PIXEL = 960; // 50 px per second
const ANNOTATION = { id: 'a', start: 2, end: 6, lines: ['a'] };

let probe: ReturnType<typeof usePlaybackControls> &
  ReturnType<typeof useSelection> & { currentTime: number; isPlaying: boolean; canPlay: boolean };
let removeView: () => void;

const Surface: React.FC = () => {
  const { handleMouseDown } = useSelectionDrag({
    samplesPerPixel: SAMPLES_PER_PIXEL,
    sampleRate: RATE,
  });
  return (
    <div
      data-surface=""
      onMouseDown={handleMouseDown}
      ref={(element) => {
        if (element) {
          element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000 }) as DOMRect;
        }
      }}
    />
  );
};

/** The snap of the view, for the next mount. */
let snap: SnapTo | undefined;

const Page: React.FC = () => {
  const [shown, setShown] = useState(true);
  removeView = () => setShown(false);
  probe = { ...usePlaybackControls(), ...useSelection(), ...useCurrentTime(), ...useIsPlaying() };
  return (
    <ClipInteractionOptions snap={snap}>
      {shown && <Surface />}
      <Surface />
    </ClipInteractionOptions>
  );
};

/** WebAudioProvider only. */
let setCurrentTime: (time: number) => void;
let arrangement: Arrangement;
/** The page stops the engine itself, as an adapter that reports a play's end does. */
let stopEngine: () => void;
const EditorProbe: React.FC = () => {
  const { playoutRef } = useEngineRefs();
  arrangement = useArrangement();
  setCurrentTime = useEditorControls().setCurrentTime;
  stopEngine = () => playoutRef.current!.stop();
  return null;
};

interface Mounted {
  /** The plays the audio side was asked for: [start, end]. */
  plays: [number, number | undefined][];
  at: (time: number) => void;
  /** Lets a first play that waits start. */
  open: () => void;
  /** WebAudioProvider: replaces the engine, which `open` then lets arrive. */
  rebuild?: () => Promise<void>;
  /** Where the audio side is. */
  position: () => number;
  /** MediaElementProvider: gives the track another audio of this length. */
  changeAudio?: (seconds: number) => Promise<void>;
  /** MediaElementProvider: gives the track another source with the same waveform data. */
  changeSource?: () => Promise<void>;
  /** MediaElementProvider: gives the track other waveform data with the same source. */
  changeWaveformData?: () => Promise<void>;
}

async function mountWebAudio(holdFirstPlay: boolean): Promise<Mounted> {
  const plays: Mounted['plays'] = [];
  const audioContext = { currentTime: 0, sampleRate: RATE, state: 'running', outputLatency: 0 };
  let now = 0;
  let open = () => {};
  const none = () => {};
  const adapter = {
    audioContext: audioContext as unknown as AudioContext,
    ppqn: 960,
    init: () => (holdFirstPlay ? new Promise<void>((resolve) => (open = resolve)) : undefined),
    play: (start: number, end?: number) => {
      now = start;
      plays.push([start, end]);
    },
    seek: (time: number) => {
      now = time;
    },
    getCurrentTime: () => now,
    isPlaying: () => false,
    ...Object.fromEntries(
      [
        ...['setTracks', 'addTrack', 'removeTrack', 'updateTrack', 'pause', 'stop', 'setLoop'],
        ...['setMasterVolume', 'setTrackVolume', 'setTrackMute', 'setTrackSolo', 'setTrackPan'],
        'dispose',
      ].map((name) => [name, none])
    ),
  } as unknown as PlayoutAdapter;
  const track = {
    kind: 'audio',
    id: 't',
    name: 't',
    clips: [{ id: 'c', start: 0, duration: 20, offset: 0, sourceDuration: 20 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as unknown as ClipTrack;
  const createAdapter = () => adapter;
  const tracks = [track];
  const annotationStore = createAnnotationStore([ANNOTATION]);
  const tree = (create: () => PlayoutAdapter | Promise<PlayoutAdapter>) => (
    <TestProvider
      tracks={tracks}
      sampleRate={RATE}
      createAdapter={create}
      annotationStore={annotationStore}
    >
      <Page />
      <EditorProbe />
    </TestProvider>
  );
  const view = render(tree(createAdapter));
  await waitFor(() => expect(probe.canPlay).toBe(true));
  return {
    plays,
    at: (time) => {
      audioContext.currentTime += time - now;
      now = time;
    },
    open: () => open(),
    position: () => now,
    rebuild: () => {
      const arrives = new Promise<PlayoutAdapter>((resolve) => (open = () => resolve(adapter)));
      return step(() => view.rerender(tree(() => arrives)));
    },
  };
}

async function mountMediaElement(holdFirstPlay: boolean): Promise<Mounted> {
  const plays: Mounted['plays'] = [];
  let now = 0;
  let open = () => {};
  const player = {
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on(event: string, listener: () => void) {
      if (event === 'loadedmetadata') queueMicrotask(listener);
    },
    off() {},
    play: (_when: number | undefined, start: number) => {
      now = start;
      plays.push([start, undefined]);
    },
    pause() {},
    stop() {},
    seekTo: (time: number) => {
      now = time;
    },
    setPlaybackRate() {},
    getCurrentTime: () => now,
    dispose() {},
  } as unknown as MediaElementPlayout;
  const createPlayout = (() =>
    holdFirstPlay
      ? new Promise<MediaElementPlayout>((resolve) => (open = () => resolve(player)))
      : player) as () => MediaElementPlayout;
  const audio = (source: string, seconds: number) => ({
    source,
    name: source,
    waveformData: WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: RATE,
      samples_per_pixel: 480,
      bits: 8,
      length: seconds * 100,
      data: Array.from({ length: seconds * 200 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
    }),
  });
  const annotationStore = createAnnotationStore([ANNOTATION]);
  const tree = (track: ReturnType<typeof audio>) => (
    <MediaElementProvider
      track={track}
      samplesPerPixel={SAMPLES_PER_PIXEL}
      createPlayout={createPlayout}
      annotationStore={annotationStore}
    >
      <Page />
    </MediaElementProvider>
  );
  const first = audio('a.mp3', 20);
  const view = render(tree(first));
  await act(async () => {});
  return {
    plays,
    at: (time) => {
      now = time;
    },
    open: () => open(),
    position: () => now,
    changeAudio: (seconds) => step(() => view.rerender(tree(audio('b.mp3', seconds)))),
    changeSource: () => step(() => view.rerender(tree({ ...first, source: 'b.mp3' }))),
    changeWaveformData: () => step(() => view.rerender(tree(audio(first.source, 20)))),
  };
}

const surface = () => document.querySelector('[data-surface]') as HTMLElement;
const step = (change: () => unknown) =>
  act(async () => {
    await change();
  });
const press = (x: number) =>
  step(() => fireEvent.mouseDown(surface(), { button: 0, clientX: x, clientY: 0 }));
const move = (x: number) =>
  step(() => fireEvent.mouseMove(window, { buttons: 1, clientX: x, clientY: 0 }));

const ENDS: [string, () => unknown][] = [
  ['the window loses the focus', () => fireEvent.blur(window)],
  [
    'the browser takes the pointer',
    () => window.dispatchEvent(new PointerEvent('pointercancel', { pointerType: 'mouse' })),
  ],
  ['the release is lost', () => fireEvent.mouseMove(window, { buttons: 0, clientX: 400 })],
  ['the view leaves the page', () => removeView()],
];

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  snap = undefined;
});

describe.each([
  ['WebAudioProvider', mountWebAudio],
  ['MediaElementProvider', mountMediaElement],
])('a selection drag without a release under %s', (_provider, mountProvider) => {
  const mount = (holdFirstPlay = false) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    return mountProvider(holdFirstPlay);
  };

  it.each(ENDS)('while stopped, %s: the selection and the cursor go back', async (_name, end) => {
    await mount();
    await step(() => probe.setSelection(3, 5));
    await step(() => probe.seekTo(9));

    // To the left, so that the cursor follows every move.
    await press(350);
    await move(250);
    await move(200);
    expect(probe).toMatchObject({ selectionStart: 4, selectionEnd: 7, currentTime: 4 });
    await step(end);

    expect(probe).toMatchObject({ selectionStart: 3, selectionEnd: 5, currentTime: 9 });
    await step(() => probe.stop());
    expect(probe.currentTime).toBe(9);
  });

  it('a press alone: the cursor goes back', async () => {
    await mount();
    await step(() => probe.seekTo(9));
    await press(100);
    expect(probe.currentTime).toBe(2);
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 9 });
  });

  it.each(ENDS)('while playing, %s: a Pause stays where it paused', async (_name, end) => {
    const { at } = await mount();
    await step(() => probe.setSelection(3, 5));
    await step(() => probe.play());
    at(4);
    await press(350);
    await move(450);
    await step(end);
    at(4.5);
    await step(() => probe.pause());
    expect(probe).toMatchObject({ selectionStart: 3, selectionEnd: 5, currentTime: 4.5 });
  });

  it('a left press while the right button is held is none (#1257)', async () => {
    await mount();
    await step(() => probe.seekTo(9));
    await step(() =>
      fireEvent.mouseDown(surface(), { button: 0, buttons: 3, clientX: 100, clientY: 0 })
    );
    await step(() => fireEvent.mouseMove(window, { buttons: 3, clientX: 200 }));
    await step(() => fireEvent.mouseUp(window, { button: 0, buttons: 2, clientX: 200 }));
    expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 9 });
  });

  it('a paused play of an annotation goes on to its end, and a Stop returns to its start', async () => {
    const { plays, at } = await mount();
    await step(() => probe.playAnnotation(ANNOTATION));
    at(4);
    await step(() => probe.pause());
    const paused = probe.currentTime;
    expect(paused).toBeCloseTo(4, 6);

    await press(150);
    await move(250);
    await step(() => fireEvent.blur(window));
    expect(probe.currentTime).toBe(paused);

    await step(() => probe.play());
    const [start, end] = plays[plays.length - 1];
    expect(start).toBe(paused);
    // MediaElementProvider ends it in its own frame loop, not in the player.
    if (mountProvider === mountWebAudio) expect(end).toBe(6);
    await step(() => probe.stop());
    expect(probe.currentTime).toBe(2);
  });

  it('a play that waits starts where it was asked for', async () => {
    const { plays, open } = await mount(true);
    await step(() => void probe.play(8));
    await press(100);
    await move(200);
    await step(() => fireEvent.blur(window));
    expect(plays).toEqual([]);
    await step(open);
    expect(plays).toEqual([[8, undefined]]);
  });

  it('a Play during the drag goes on, and a Stop during it keeps the cursor', async () => {
    const { plays } = await mount();
    await step(() => probe.seekTo(9));
    await press(100);
    await move(200);
    await step(() => probe.play());
    expect(plays).toEqual([[2, undefined]]);
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ isPlaying: true, selectionStart: 0, selectionEnd: 0 });
    expect(plays).toHaveLength(1);
    await step(() => probe.stop());
    expect(probe.currentTime).toBe(2);

    await step(() => probe.seekTo(9));
    await press(100);
    await move(200);
    await step(() => probe.stop());
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 2 });
  });

  it('a Play during the drag, with a play of an annotation paused, is a plain play', async () => {
    const { plays, at } = await mount();
    await step(() => probe.playAnnotation(ANNOTATION));
    at(4);
    await step(() => probe.pause());
    await press(150);
    await move(250);
    await step(() => probe.play());
    expect(plays[plays.length - 1]).toEqual([3, undefined]);
    await step(() => probe.stop());
    expect(probe.currentTime).toBe(3);
  });

  it('the drag after a released one goes back to what that one set', async () => {
    await mount();
    await press(100);
    await move(200);
    await step(() => fireEvent.mouseUp(window, { button: 0, clientX: 200 }));
    await press(300);
    await move(400);
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ selectionStart: 2, selectionEnd: 4, currentTime: 2 });
  });

  it('a seekTo() during the drag keeps its place', async () => {
    await mount();
    await press(100);
    await move(200);
    await step(() => probe.seekTo(7));
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 7 });
  });

  it('a setSelection() during the drag is kept, also when the drag has drawn on', async () => {
    await mount();
    await step(() => probe.setSelection(3, 5));
    await press(100);
    await move(200);
    await step(() => probe.setSelection(7, 9));
    await move(250);
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ selectionStart: 7, selectionEnd: 9, currentTime: 7 });
  });

  it('a press whose drag never ended is over at the next one, also while playing', async () => {
    await mount();
    await step(() => probe.setSelection(3, 5));
    await press(100);
    await move(200);
    await step(() => probe.play());
    expect(probe).toMatchObject({ isPlaying: true, selectionStart: 2, selectionEnd: 4 });
    await press(300);
    expect(probe).toMatchObject({ isPlaying: true, selectionStart: 3, selectionEnd: 5 });
  });

  it('a view that has finished its drag leaves the page: the drag of another one goes on', async () => {
    await mount();
    await press(100);
    await move(200);
    await step(() => fireEvent.mouseUp(window, { button: 0, clientX: 200 }));
    const other = document.querySelectorAll('[data-surface]')[1];
    await step(() => fireEvent.mouseDown(other, { button: 0, clientX: 300, clientY: 0 }));
    await move(400);
    expect(probe).toMatchObject({ selectionStart: 6, selectionEnd: 8 });
    await step(() => removeView());
    expect(probe).toMatchObject({ selectionStart: 6, selectionEnd: 8, currentTime: 6 });
  });

  it("another pointer's cancel, of a finger, leaves it", async () => {
    await mount();
    await press(100);
    await move(200);
    await step(() =>
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerType: 'touch' }))
    );
    await step(() => fireEvent.mouseUp(window, { button: 0, clientX: 200 }));
    expect(probe).toMatchObject({ selectionStart: 2, selectionEnd: 4, currentTime: 2 });
  });

  it('a click and a selection snap with ClipInteractionOptions (#1287)', async () => {
    snap = 'second';
    await mount();
    await press(130);
    await step(() => fireEvent.mouseUp(window, { button: 0, clientX: 130 }));
    expect(probe).toMatchObject({ selectionStart: 3, selectionEnd: 3, currentTime: 3 });
    await press(130);
    await move(230);
    await step(() => fireEvent.mouseUp(window, { button: 0, clientX: 230 }));
    expect(probe).toMatchObject({ selectionStart: 3, selectionEnd: 5, currentTime: 3 });
  });

  it('a release keeps the range, also when the window loses the focus after it', async () => {
    await mount();
    await press(100);
    await move(200);
    await step(() => fireEvent.mouseUp(window, { button: 0, clientX: 200 }));
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ selectionStart: 2, selectionEnd: 4, currentTime: 2 });
    await step(() => removeView());
    expect(probe).toMatchObject({ selectionStart: 2, selectionEnd: 4 });
  });
});

it('WebAudioProvider: a setCurrentTime() during the drag keeps its place', async () => {
  await mountWebAudio(false);
  await press(100);
  await move(200);
  await step(() => setCurrentTime(7));
  await step(() => fireEvent.blur(window));
  expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 7 });
});

it('WebAudioProvider: a take that begins during the drag keeps the cursor it began at', async () => {
  await mountWebAudio(false);
  await step(() => probe.seekTo(9));
  await press(100);
  await move(200);
  await step(() => void addFakeTake(arrangement, 't'));
  expect(takePosition(arrangement)).toBe(2);
  await step(() => fireEvent.blur(window));
  expect(probe.currentTime).toBe(2);
  await step(() => probe.stop());
  expect(probe.currentTime).toBe(2);
});

describe('WebAudioProvider: the engine stops during the drag', () => {
  const release = () => step(() => fireEvent.mouseUp(window, { button: 0, clientX: 200 }));

  it.each([
    ['a drag without a release keeps the place of the stop', 'blur', 1, 0, 0],
    ['a release sets the range', 'mouseup', 2, 2, 4],
  ])('a paused play: %s', async (_name, end, currentTime, selectionStart, selectionEnd) => {
    const { at, position } = await mountWebAudio(false);
    await step(() => probe.play(1));
    at(6);
    await step(() => probe.pause());
    await press(100);
    await move(200);
    await step(() => stopEngine());
    expect(probe.currentTime).toBe(1);

    await (end === 'blur' ? step(() => fireEvent.blur(window)) : release());
    expect(probe).toMatchObject({ isPlaying: false, currentTime, selectionStart, selectionEnd });
    await step(() => probe.stop());
    expect(probe.currentTime).toBe(currentTime);
    expect(position()).toBe(currentTime);
  });

  it.each([
    ['begun before the press', false],
    ['begun under the drag', true],
  ])('a range that plays to its end, %s', async (_name, pressFirst) => {
    const { plays, at } = await mountWebAudio(false);
    await step(() => probe.setSelection(7, 9));
    const start = () => step(() => probe.play(7, 2));
    if (!pressFirst) await start();
    await press(100);
    await move(200);
    if (pressFirst) await start();
    expect(plays).toEqual([[7, 9]]);
    at(8.9);
    await step(() => stopEngine());
    expect(probe).toMatchObject({ isPlaying: false, currentTime: 7 });
    // From here it is an ordinary drag.
    await move(250);
    expect(probe).toMatchObject({ selectionStart: 2, selectionEnd: 5, currentTime: 2 });
    await step(() => fireEvent.blur(window));
    expect(probe).toMatchObject({ selectionStart: 7, selectionEnd: 9, currentTime: 7 });
  });
});

it('MediaElementProvider: the element goes back with the cursor', async () => {
  const { position } = await mountMediaElement(false);
  await step(() => probe.seekTo(9));
  await press(100);
  expect(position()).toBe(2);
  await step(() => fireEvent.blur(window));
  expect(position()).toBe(9);
});

it('MediaElementProvider: another audio during the drag: the old range is not put back', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { changeAudio } = await mountMediaElement(false);
  await step(() => probe.setSelection(12, 15));
  await press(100);
  await move(200);
  await changeAudio!(5);
  await step(() => fireEvent.blur(window));
  expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 0 });
});

describe('MediaElementProvider: new audio during the drag puts the cursor at 0', () => {
  const STARTS: [string, (mounted: Mounted) => Promise<void>][] = [
    ['at rest', () => step(() => probe.seekTo(9))],
    [
      'with a play paused',
      async ({ at }) => {
        await step(() => probe.play(4));
        at(5);
        await step(() => probe.pause());
        expect(probe.currentTime).toBe(5);
      },
    ],
  ];
  const CHANGES: [string, (mounted: Mounted) => Promise<void>][] = [
    ['another source, the same waveform data', ({ changeSource }) => changeSource!()],
    ['another waveform data, the same source', (mounted) => mounted.changeWaveformData!()],
    ['another source and waveform data', ({ changeAudio }) => changeAudio!(20)],
  ];
  const CASES = STARTS.flatMap(([from, start]) =>
    CHANGES.map(([to, change]) => [from, to, start, change] as const)
  );

  it.each(CASES)('%s, %s: a drag without a release leaves it there', async (...args) => {
    const [, , start, change] = args;
    for (const moves of [[], [300]]) {
      const mounted = await mountMediaElement(false);
      await start(mounted);
      await step(() => probe.setSelection(probe.currentTime, 12));
      await press(200);
      await move(250);
      await change(mounted);
      expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 0 });
      for (const x of moves) await move(x);
      await step(() => fireEvent.blur(window));
      // The selection of the old audio is not put back either (#1298).
      expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: 0 });
      mounted.plays.length = 0;
      await step(() => probe.play());
      expect(mounted.plays).toEqual([[0, undefined]]);
      await act(async () => cleanup());
    }
  });

  it.each(STARTS)('%s: a release sets a range inside the new audio', async (_from, start) => {
    const mounted = await mountMediaElement(false);
    await start(mounted);
    await press(200);
    await move(250);
    await mounted.changeAudio!(4.5);
    await step(() => fireEvent.mouseUp(window, { button: 0, clientX: 250 }));
    expect(probe).toMatchObject({ selectionStart: 4, selectionEnd: 4.5, currentTime: 4 });
  });
});

describe('a selection drag while a play waits', () => {
  const release = (x: number) =>
    step(() => fireEvent.mouseUp(window, { button: 0, clientX: x, clientY: 0 }));
  const settled = () => step(() => new Promise((resolve) => setTimeout(resolve, 30)));

  const WAITS: [string, () => Promise<Mounted>][] = [
    ['WebAudioProvider, for the audio context', () => mountWebAudio(true)],
    [
      'WebAudioProvider, for an engine being rebuilt',
      async () => {
        const mounted = await mountWebAudio(false);
        await mounted.rebuild!();
        return mounted;
      },
    ],
    ['MediaElementProvider, for its player', () => mountMediaElement(true)],
  ];

  describe.each(WAITS)('%s', (name, mountWaiting) => {
    const end = (time: number) => (name.startsWith('MediaElement') ? undefined : time);

    it('released while it waits: it plays the range', async () => {
      const { plays, open } = await mountWaiting();
      await step(() => void probe.play(8));
      await press(100);
      await move(200);
      await release(250);
      expect(plays).toEqual([]);
      await step(open);
      await settled();
      expect(plays).toEqual([[2, end(5)]]);
    });

    it('a click while it waits: it plays from there', async () => {
      const { plays, open } = await mountWaiting();
      await step(() => void probe.play(8));
      await press(100);
      await release(100);
      await step(open);
      await settled();
      expect(plays).toEqual([[2, undefined]]);
    });

    it('started under the drag: from the old place until the release, then the range', async () => {
      const { plays, open } = await mountWaiting();
      await step(() => void probe.play(8));
      await press(100);
      await move(200);
      await step(open);
      await settled();
      expect(plays).toEqual([[8, undefined]]);
      expect(probe.isPlaying).toBe(true);
      await move(225);
      expect(plays).toHaveLength(1);
      await release(250);
      expect(plays).toEqual([
        [8, undefined],
        [2, end(5)],
      ]);
      expect(probe).toMatchObject({ isPlaying: true, selectionStart: 2, selectionEnd: 5 });
    });

    it('started under the drag and paused: a drag without a release leaves the cursor', async () => {
      const { open, at } = await mountWaiting();
      await step(() => void probe.play(8));
      await press(100);
      await move(200);
      await step(open);
      await settled();
      at(8.5);
      await step(() => probe.pause());
      const paused = probe.currentTime;
      expect(paused).toBeGreaterThanOrEqual(8.5);
      await step(() => fireEvent.blur(window));
      expect(probe).toMatchObject({ selectionStart: 0, selectionEnd: 0, currentTime: paused });
    });

    it('a Stop during the drag cancels it and keeps the drawn cursor', async () => {
      const { plays, open } = await mountWaiting();
      await step(() => void probe.play(8));
      await press(100);
      await move(200);
      await step(() => probe.stop());
      expect(probe.currentTime).toBe(2);
      await step(open);
      await settled();
      expect(plays).toEqual([]);
    });
  });
});
