// @vitest-environment jsdom
// The move of a MIDI clip is drawn from the drag preview: over another tempo the
// clip has another length and its notes other places, which a CSS translate of its
// box cannot show. The view must not change at the drop.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React, { startTransition, use } from 'react';
import { beatsAxis } from '@waveform-playlist/core';
import type { MidiClip, NewMidiClip, NewTrack, TimelineAxisKind } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

interface Drawn {
  startSample: number;
  durationSamples: number;
  drawsOwnMove: boolean | undefined;
  /** Where the beats 0 to 2 of the notes are drawn. */
  beats?: number[];
}

const seen = vi.hoisted(() => ({
  drawn: {} as Record<string, Drawn>,
  log: [] as Drawn[],
  dnd: {} as Record<string, unknown>,
}));

vi.mock('@waveform-playlist/ui-components', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/ui-components')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    Clip: (props: React.ComponentProps<typeof actual.Clip>) => {
      const { startSample, durationSamples, drawsOwnMove } = props;
      seen.drawn[props.clipId] = { startSample, durationSamples, drawsOwnMove };
      if (props.clipId === 'b') seen.log.push(seen.drawn.b);
      return createElement(actual.Clip, props);
    },
    SmartChannel: (props: React.ComponentProps<typeof actual.SmartChannel>) => {
      const { pixelAtBeat, spectrogramClipId } = props;
      if (pixelAtBeat && spectrogramClipId) {
        seen.drawn[spectrogramClipId].beats = [0, 1, 2].map((beat) => pixelAtBeat(beat));
      }
      return createElement(actual.SmartChannel, props);
    },
  };
});
vi.mock('@dnd-kit/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/react')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    DragDropProvider: (props: React.ComponentProps<typeof actual.DragDropProvider>) => {
      seen.dnd = props as unknown as Record<string, unknown>;
      return createElement(actual.DragDropProvider, props);
    },
  };
});
vi.mock('../hooks/useDragSensors', () => ({ useDragSensors: () => [] }));

import { TestProvider, testArrangement } from './helpers/arrangementProvider';
import { TrimPreviewContext } from '../contexts/providerContexts';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import type { TrimPreview } from '../providerInternals/useTrimPreview';
import { ComposedWaveform } from './testCompositions';
import {
  SAMPLE_RATE,
  SPP,
  initialTracks,
  moveEvent,
  trimEvent,
  singleAdapter,
} from './trimPreviewFixtures';

/** 48 px. */
const PIXELS_PER_SECOND = SAMPLE_RATE / SPP;

/** 120 bpm, and 60 from beat 4 (2 s): a beat there is a whole second. */
const SLOWER = {
  tempos: [
    { beat: 0, bpm: 120 },
    { beat: 4, bpm: 60 },
  ],
  meters: [],
};

const midi = (id: string, startBeat: number, beats: number): NewMidiClip => ({
  id,
  midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 }],
  startBeat,
  durationBeats: beats,
});

/** `b` is from beat 1 to 3 (0.5 to 1.5 s); `c` begins at beat 10 (8 s). */
const midiTrack = (): NewTrack => ({
  ...initialTracks()[0],
  id: 'm',
  kind: 'midi',
  clips: [midi('a', 0, 0.5), midi('b', 1, 2), midi('c', 10, 2)],
});

let arrangement: Arrangement;
let preview: () => TrimPreview | null;
const Probe: React.FC = () => {
  const handle = use(TrimPreviewContext);
  preview = () =>
    handle && typeof handle === 'object' ? (handle.source.getSnapshot() ?? null) : null;
  return null;
};

async function mount(track: NewTrack = midiTrack(), timelineAxis?: TimelineAxisKind) {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  arrangement = testArrangement([track]);
  arrangement.setMusicalTime(SLOWER);
  const createAdapter = singleAdapter();
  const view = render(
    <TestProvider
      arrangement={arrangement}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={SPP}
      zoomLevels={[SPP]}
      timelineAxis={timelineAxis}
      createAdapter={createAdapter}
    >
      <Probe />
      <ClipInteractionProvider>
        <ComposedWaveform showClipHeaders noControls />
      </ClipInteractionProvider>
    </TestProvider>
  );
  await waitFor(() => expect(arrangement.canPlay).toBe(true));
  await act(async () => {});
  return view;
}

type Handler = (event: never, manager?: unknown) => void;

/** As dnd-kit calls it: a move and a drop inside `startTransition`. */
function dispatch(name: 'onDragStart' | 'onDragMove' | 'onDragEnd', event: never, m?: unknown) {
  const handler = seen.dnd[name] as Handler;
  act(() => {
    if (name === 'onDragStart') handler(event, m);
    else startTransition(() => handler(event, m));
  });
}

/**
 * A pointer move of dnd-kit: the event has the transform before the move, and the
 * manager the one after it, as the modifiers left it, a microtask later.
 */
async function moveBy(from: number, to: number) {
  const manager = { dragOperation: { transform: { x: from, y: 0 } } };
  await act(async () => {
    startTransition(() => (seen.dnd.onDragMove as Handler)(moveEvent(from), manager));
    queueMicrotask(() => {
      manager.dragOperation.transform = { x: to, y: 0 };
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const clipOf = (id: string) => arrangement.getTracks()[0].clips.find((clip) => clip.id === id)!;

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe('the move of a MIDI clip', () => {
  it('has the length and the notes of the tempo it is over, and the drop changes nothing', async () => {
    await mount();
    expect(seen.drawn.b).toMatchObject({ startSample: 24000, durationSamples: 48000 });
    expect(seen.drawn.b.beats).toEqual([0, 24, 48]);

    dispatch('onDragStart', moveEvent(0));
    // 1.5 s later: from beat 4, where two beats are two seconds.
    await moveBy(0, 1.5 * PIXELS_PER_SECOND);
    expect(seen.drawn.b).toMatchObject({ startSample: 96000, durationSamples: 96000 });
    expect(seen.drawn.b.beats).toEqual([0, 48, 96]);
    // Not in the arrangement yet.
    expect(clipOf('b')).toMatchObject({ startBeat: 1, duration: 1 });

    const held = preview()!;
    seen.log.length = 0;
    dispatch('onDragEnd', moveEvent(1.5 * PIXELS_PER_SECOND));
    expect(preview()).toBeNull();
    const { start, duration, offset, startBeat, durationBeats } = clipOf('b') as MidiClip;
    expect({ start, duration, offset, startBeat, durationBeats }).toEqual({
      start: held.start,
      duration: held.duration,
      offset: held.offset,
      startBeat: held.startBeat,
      durationBeats: held.durationBeats,
    });
    expect(startBeat).toBe(4);
    // No render of the drop drew the clip where it was before, or in another length.
    for (const drawn of seen.log) {
      expect(drawn).toMatchObject({ startSample: 96000, durationSamples: 96000 });
    }
    expect(seen.drawn.b.beats ?? [0, 48, 96]).toEqual([0, 48, 96]);
  });

  it('follows a tempo that changes under the held clip, and the drop changes nothing', async () => {
    await mount();
    dispatch('onDragStart', moveEvent(0));
    await moveBy(0, 1.5 * PIXELS_PER_SECOND);
    await act(async () => {
      const tempos = [SLOWER.tempos[0], { beat: 4, bpm: 30 }];
      arrangement.setMusicalTime({ ...SLOWER, tempos });
    });
    expect(seen.drawn.b).toMatchObject({ startSample: 96000, durationSamples: 192000 });
    expect(seen.drawn.b.beats).toEqual([0, 96, 192]);
    const { start, duration } = preview()!;
    dispatch('onDragEnd', moveEvent(1.5 * PIXELS_PER_SECOND));
    expect(clipOf('b')).toMatchObject({ start, duration });
  });

  it('follows a clip that lands beside the held one; another change publishes nothing', async () => {
    await mount();
    dispatch('onDragStart', moveEvent(0));
    await moveBy(0, 1.5 * PIXELS_PER_SECOND);
    const held = preview();
    await act(async () => arrangement.setTrackVolume('m', 0.5));
    expect(preview()).toBe(held);
    // From beat 3 on: b, at beat 1, cannot go past it.
    await act(async () =>
      arrangement.updateTrack('m', (track) => ({
        ...track,
        clips: [...track.clips, midi('d', 3.5, 2)],
      }))
    );
    const { start, duration } = preview()!;
    expect(start).toBeLessThan(held!.start);
    dispatch('onDragEnd', moveEvent(1.5 * PIXELS_PER_SECOND));
    expect(clipOf('b')).toMatchObject({ start, duration });
  });

  it('stops where the drop does, also without the collision modifier', async () => {
    await mount();
    dispatch('onDragStart', moveEvent(0));
    // c begins at 8 s: b, two seconds long there, ends at it from 6 s.
    await moveBy(0, 1000);
    expect(preview()).toMatchObject({ start: 6, duration: 2 });
    dispatch('onDragEnd', moveEvent(1000));
    expect(clipOf('b')).toMatchObject({ start: 6, duration: 2 });
  });

  it('publishes nothing for a move of no pixels, and once for a repeated one', async () => {
    await mount();
    dispatch('onDragStart', moveEvent(0));
    await moveBy(0, 24);
    const first = preview();
    expect(first).not.toBeNull();
    await moveBy(24, 24);
    expect(preview()).toBe(first);
  });

  it('is put back by a cancel, and a move that arrives late draws nothing', async () => {
    await mount();
    dispatch('onDragStart', moveEvent(0));
    await moveBy(0, 48);
    expect(preview()).not.toBeNull();

    const manager = { dragOperation: { transform: { x: 72, y: 0 } } };
    await act(async () => {
      (seen.dnd.onDragMove as Handler)(moveEvent(48), manager);
      (seen.dnd.onDragEnd as Handler)(moveEvent(72, { canceled: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(preview()).toBeNull();
    expect(seen.drawn.b).toMatchObject({ startSample: 24000, durationSamples: 48000 });
    expect(clipOf('b')).toMatchObject({ startBeat: 1 });
  });

  it('a handler that hands on the event alone draws the move before', async () => {
    await mount();
    dispatch('onDragStart', moveEvent(0));
    dispatch('onDragMove', moveEvent(48));
    expect(preview()).toMatchObject({ start: 1.5 });
  });

  it('a clip taken out during the drag leaves no preview behind', async () => {
    await mount();
    dispatch('onDragStart', moveEvent(0));
    await moveBy(0, 48);
    await act(async () =>
      arrangement.updateTrack('m', (track) => ({
        ...track,
        clips: track.clips.filter((clip) => clip.id !== 'b'),
      }))
    );
    await moveBy(48, 60);
    dispatch('onDragEnd', moveEvent(60));
    expect(preview()).toBeNull();
  });

  it('is left to the row, where an audio clip is moved by dnd-kit', async () => {
    await mount();
    expect(seen.drawn.b.drawsOwnMove).toBe(true);
    await act(async () => cleanup());

    await mount(initialTracks()[0]);
    expect(seen.drawn.b.drawsOwnMove).toBe(false);
    dispatch('onDragStart', moveEvent(0));
    await moveBy(0, 48);
    expect(preview()).toBeNull();
    dispatch('onDragEnd', moveEvent(48));
    expect(clipOf('b')).toMatchObject({ start: 3 });
  });

  it('is drawn by the row for an audio clip on even bars, as wide as where it is', async () => {
    await mount(initialTracks()[0], beatsAxis);
    expect(seen.drawn.b.drawsOwnMove).toBe(true);
    dispatch('onDragStart', moveEvent(0));
    // 24 px to a beat, from beat 4 to beat 5: a second there.
    await moveBy(0, 24);
    expect(preview()).toMatchObject({ start: 3 });
    dispatch('onDragEnd', moveEvent(24));
    expect(clipOf('b')).toMatchObject({ start: 3 });
  });
});

describe('the trim of a MIDI clip', () => {
  it('previews the beats and the notes the release gives it', async () => {
    await mount();
    dispatch('onDragStart', trimEvent(0));
    // Half a second: a beat here.
    dispatch('onDragMove', trimEvent(24));
    const held = preview()!;
    expect(held).toMatchObject({ startBeat: 2, durationBeats: 1, offsetBeats: 1 });
    expect(seen.drawn.b.beats).toEqual([-24, 0, 24]);
    dispatch('onDragEnd', trimEvent(24));
    expect(preview()).toBeNull();
    const { start, duration, offset, startBeat, durationBeats, offsetBeats } = clipOf(
      'b'
    ) as MidiClip;
    expect(held).toMatchObject({ start, duration, offset, startBeat, durationBeats, offsetBeats });
    expect(seen.drawn.b.beats ?? [-24, 0, 24]).toEqual([-24, 0, 24]);
  });
});

describe('the trim of a MIDI clip under another tempo', () => {
  it('draws what the release gives', async () => {
    await mount();
    dispatch('onDragStart', trimEvent(0));
    dispatch('onDragMove', trimEvent(24));
    await act(async () => {
      arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    });
    const held = preview()!;
    dispatch('onDragEnd', trimEvent(24));
    const { start, duration, offset } = clipOf('b') as MidiClip;
    expect({ start, duration, offset }).toEqual({
      start: held.start,
      duration: held.duration,
      offset: held.offset,
    });
  });
});

describe('at rest', () => {
  it('a tempo change moves the clip and its notes', async () => {
    await mount();
    await act(async () => {
      arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    });
    expect(seen.drawn.b).toMatchObject({ startSample: 48000, durationSamples: 96000 });
    expect(seen.drawn.b.beats).toEqual([0, 48, 96]);
  });
});
