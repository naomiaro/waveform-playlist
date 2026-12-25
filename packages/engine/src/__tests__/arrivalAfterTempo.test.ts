// What the tracks hold does not depend on when the audio arrives: a clip whose
// audio comes after a tempo change is the clip it would have been before it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createTrack,
  type AudioClip,
  type LoadingClip,
} from '@waveform-playlist/core';
import { createArrangement, attachDecodeContext, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter } from './helpers/mapAdapter';

const single = (bpm: number) => ({ tempos: [{ tick: 0, bpm }], meters: [] });
const context = async () => ({ sampleRate: 48000 }) as BaseAudioContext;
const bufferOf = (duration: number) =>
  ({
    duration,
    sampleRate: 48000,
    length: duration * 48000,
    numberOfChannels: 1,
  }) as unknown as AudioBuffer;
const loading = (id: string, start: number, more: Partial<LoadingClip> = {}): LoadingClip => ({
  id,
  src: `${id}.mp3`,
  start,
  ...more,
});
/** Peaks at 512 samples per pixel. */
const peaksOf = (seconds: number) =>
  ({
    sample_rate: 48000,
    scale: 512,
    length: Math.ceil((seconds * 48000) / 512),
    duration: seconds,
    channels: 1,
    bits: 8,
  }) as unknown as LoadingClip['waveformData'];
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

function setUp(clips: (AudioClip | LoadingClip)[], seconds: Record<string, number> = {}) {
  const arrive = new Map<string, () => void>();
  const arrangement = createArrangement({
    loadSource: (src) =>
      new Promise((resolve) => {
        const id = String(src).replace('.mp3', '');
        arrive.set(id, () => resolve(bufferOf(seconds[id] ?? 9)));
      }),
  });
  const engine = new EditorEngine({ adapter: mapAdapter(single(120)), arrangement });
  arrangement.setTracks([{ ...createTrack({ name: 't', clips: [] }), id: 't', clips }]);
  const land = async (...ids: string[]) => {
    await turn();
    for (const [id, now] of arrive) if (ids.length === 0 || ids.includes(id)) now();
    await turn();
  };
  return { arrangement, engine, land };
}

const units = (arrangement: Arrangement) =>
  arrangement.getTracks()[0].clips.map((clip) => ({
    id: clip.id,
    start: Number(clip.start?.toFixed(6)),
    duration: Number(clip.duration?.toFixed(6)),
    isLoaded: 'audioBuffer' in clip && clip.audioBuffer !== undefined,
  }));

type Case = [string, LoadingClip[], Record<string, number>];
const CASES: Case[] = [
  ['two of a known length', [0, 2].map((s) => loading(`l${s}`, s, { duration: 2 })), {}],
  ['three of a known length', [0, 2, 4].map((s) => loading(`l${s}`, s, { duration: 2 })), {}],
  ['two of an unknown length', [loading('u', 0), loading('v', 2)], { u: 3, v: 3 }],
  ['an unknown length with room left', [loading('u', 0), loading('v', 2)], { u: 1.9 }],
  [
    'peaks that say less than the audio and the duration',
    [
      loading('q', 0, {
        duration: 4,
        waveformData: peaksOf(2),
      }),
      loading('v', 2.5, { duration: 1 }),
    ],
    { q: 3 },
  ],
  [
    'peaks that say less than the audio has',
    [loading('p', 0, { waveformData: peaksOf(2) }), loading('v', 2.5, { duration: 1 })],
    { p: 3 },
  ],
];
type Change = [string, (engine: EditorEngine, arrangement: Arrangement) => void];
const CHANGES: Change[] = [
  ['a faster setTempo()', (engine) => engine.setTempo(140)],
  ['a slower setTempo()', (engine) => engine.setTempo(90)],
  [
    'another tempo and back',
    (engine) => {
      engine.setTempo(170);
      engine.setTempo(60);
      engine.setTempo(120);
    },
  ],
  [
    'the bpm of a new engine',
    (engine, arrangement) => {
      engine.dispose();
      new EditorEngine({ adapter: mapAdapter(), arrangement, bpm: 140 });
    },
  ],
  [
    'a new engine whose adapter has another tempo',
    (engine, arrangement) => {
      engine.dispose();
      new EditorEngine({ adapter: mapAdapter(single(140)), arrangement });
    },
  ],
  [
    'an engine that counts otherwise, and another tempo',
    (engine, arrangement) => {
      engine.dispose();
      new EditorEngine({ adapter: mapAdapter({}, 192), arrangement, bpm: 150 });
    },
  ],
];

let warn: ReturnType<typeof warnSpy>;
const warnSpy = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
beforeEach(() => {
  warn = warnSpy();
});

describe.each(CASES)('%s', (_case, clips, seconds) => {
  it.each(CHANGES)(
    'are the same clips after %s, whenever their audio arrives',
    async (_, change) => {
      const first = setUp(clips, seconds);
      await first.land();
      change(first.engine, first.arrangement);

      const last = setUp(clips, seconds);
      change(last.engine, last.arrangement);
      await last.land();
      expect(units(last.arrangement)).toEqual(units(first.arrangement));
      expect(units(last.arrangement).every((clip) => clip.isLoaded)).toBe(true);
      expect(last.arrangement.sources.getSnapshot().failedCount).toBe(0);

      const between = setUp(clips, seconds);
      await between.land(clips[clips.length - 1].id);
      change(between.engine, between.arrangement);
      await between.land();
      expect(units(between.arrangement)).toEqual(units(first.arrangement));
    }
  );
});

const twoKnown = () => [loading('a', 0, { duration: 2 }), loading('b', 2, { duration: 2 })];
const twoUnknown = () => [loading('u', 0), loading('v', 2)];

describe('a clip whose audio arrives after a tempo change', () => {
  it('is the clip it would have been in the undo steps too', async () => {
    const { arrangement, engine, land } = setUp(twoKnown());
    arrangement.removeClip('b');
    engine.setTempo(140);
    await land();
    arrangement.undo();
    expect(units(arrangement).map((clip) => clip.duration)).toEqual([2, 2]);
    expect(units(arrangement).every((clip) => clip.isLoaded)).toBe(true);
  });

  it('is cut where the next clip was put, when that was after the tempo change', async () => {
    const { arrangement, engine, land } = setUp(twoUnknown());
    await land('v');
    engine.setTempo(60);
    engine.moveClip('v', -1); // from 4 to 3
    engine.setTempo(120);
    await land('u');
    expect(units(arrangement)).toMatchObject([{ duration: 3 }, { start: 1.5 }]);
  });

  it('is not cut for a clip that was removed meanwhile', async () => {
    const { arrangement, engine, land } = setUp(twoUnknown());
    engine.setTempo(140);
    arrangement.removeClip('v');
    await land();
    expect(units(arrangement)).toMatchObject([{ id: 'u', duration: 9 }]);
  });

  it('is judged by no clip that comes to a place another one had left', async () => {
    const { arrangement, engine, land } = setUp(twoUnknown());
    await land('v');
    engine.setTempo(60);
    engine.setTempo(120);
    engine.setTempo(100);
    engine.moveClip('v', 1.6); // from 2.4 to 4, where it was at 60 bpm
    await land('u');
    expect(units(arrangement)).toMatchObject([{ duration: 4 }, { start: 4 }]);
  });

  it('is cut where another clip was put, at the very place one had left', async () => {
    const clips = [loading('u', 0), loading('v', 2), loading('w', 9)];
    const { arrangement, engine, land } = setUp(clips);
    await land('v', 'w');
    engine.setTempo(60); // v at 4, w at 18
    arrangement.removeClip('v');
    engine.moveClip('w', -14);
    await land('u');
    expect(units(arrangement)).toMatchObject([{ duration: 4 }, { id: 'w', start: 4 }]);
  });

  it('is cut where the nearest clip starts, whatever their order in the track', async () => {
    const clips = [loading('u', 0), loading('v', 2), loading('w', 4)];
    const { arrangement, engine, land } = setUp([clips[2], clips[0], clips[1]]);
    engine.setTempo(140);
    await land();
    expect(units(arrangement).map((clip) => clip.duration)).toEqual([9, 2, 2]);
  });

  it('is on the beat it was put on, also when it arrives in a coarser count', async () => {
    const start = 187 / 1920; // tick 187 of 960, 37.4 of 192
    const { arrangement, engine, land } = setUp([loading('u', start), loading('v', 2)]);
    engine.dispose();
    const coarse = new EditorEngine({ adapter: mapAdapter(single(120), 192), arrangement });
    await land();
    expect(units(arrangement)[0].duration).toBeCloseTo(2 - start, 6); // cut: a clip of its own
    coarse.dispose();
    new EditorEngine({ adapter: mapAdapter(single(100)), arrangement });
    expect(units(arrangement)[0].start).toBeCloseTo((187 * 60) / 96000, 6);
  });

  it('keeps its length after an edit left part of the overlap', async () => {
    const { arrangement, engine, land } = setUp(twoKnown());
    await land('b');
    engine.setTempo(140);
    engine.moveClip('b', 0.1);
    await land('a');
    expect(units(arrangement)[0].duration).toBe(2);
    const other = setUp(twoKnown());
    await other.land('a');
    other.engine.setTempo(140);
    other.engine.trimClip('a', 'right', -0.1);
    await other.land('b');
    expect(units(other.arrangement)).toMatchObject([
      { duration: 1.9 },
      { duration: 2, isLoaded: true },
    ]);
  });

  it('is the same after the app gave the track with copies of its clips', async () => {
    const { arrangement, engine, land } = setUp(twoUnknown());
    engine.setTempo(140);
    arrangement.updateTrack('t', (t) => ({
      ...t,
      clips: t.clips.map((clip) => ({ ...clip, name: 'x' })),
    }));
    await land();
    expect(units(arrangement).map((clip) => clip.duration)).toEqual([2, 9]);
  });

  it.each([
    ['the tracks it has', (a: Arrangement) => a.setTracks(a.getTracks())],
    [
      'copies of them',
      (a: Arrangement) =>
        a.setTracks(a.getTracks().map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c })) }))),
    ],
  ])('is the same after setTracks() with %s', async (_, set) => {
    const { arrangement, engine, land } = setUp(twoUnknown());
    engine.setTempo(90);
    set(arrangement);
    await land();
    expect(units(arrangement).map((clip) => clip.duration)).toEqual([2, 9]);
  });

  it('is cut where the next clip is now, when that was put there again', async () => {
    type Put = (engine: EditorEngine, arrangement: Arrangement) => void;
    const again: Put[] = [
      (engine) => {
        engine.moveClip('v', 1);
        engine.moveClip('v', -1);
      },
      (_, arrangement) => {
        const v = arrangement.getTracks()[0].clips[1];
        arrangement.removeClip('v');
        arrangement.addClip('t', { ...v });
      },
    ];
    for (const put of again) {
      const { arrangement, engine, land } = setUp(twoUnknown());
      await land('v');
      engine.setTempo(90); // v at 2.667
      put(engine, arrangement);
      await land('u');
      expect(units(arrangement)[0].duration).toBeCloseTo(8 / 3, 6);
    }
  });

  it('is cut as at its place when its length was known at the change, and is not any more', async () => {
    const { arrangement, engine, land } = setUp(twoKnown());
    engine.setTempo(140);
    arrangement.updateTrack('t', (t) => ({
      ...t,
      clips: t.clips.map((c) => (c.id === 'a' ? loading('a', c.start as number) : c)),
    }));
    await land();
    expect(units(arrangement)[0].duration).toBe(2);
  });

  it('is the same after edits and tempo changes in turn', async () => {
    const { arrangement, engine, land } = setUp([...twoUnknown(), loading('w', 20)]);
    for (const bpm of [90, 60, 150]) {
      engine.setTempo(bpm);
      engine.moveClip('w', 1);
      arrangement.updateTrack('t', (t) => ({ ...t, name: `at ${bpm}` }));
    }
    engine.setTempo(75);
    await land();
    expect(units(arrangement)[0].duration).toBe(2);
    while (arrangement.canUndo) {
      arrangement.undo();
      expect(units(arrangement)[0].duration).toBe(2);
    }
  });

  it('is cut once, with one warning and one clip in every state', async () => {
    const { arrangement, engine, land } = setUp(twoUnknown());
    arrangement.updateTrack('t', (t) => ({ ...t, name: 'renamed' }));
    engine.setTempo(140);
    await land();
    const now = arrangement.getTracks()[0].clips[0];
    arrangement.undo();
    expect(arrangement.getTracks()[0].clips[0]).toBe(now);
    expect(warn.mock.calls.flat()).toEqual([
      '[waveform-playlist] clip "u": its audio ran into clip "v" and was cut where it starts',
    ]);
  });

  it('is the same when it arrives between two engines', async () => {
    const { arrangement, engine } = setUp(twoUnknown());
    engine.setTempo(140);
    engine.dispose();
    const detach = attachDecodeContext(arrangement, context);
    await turn();
    detach();
    const direct = createArrangement({ loadSource: async () => bufferOf(9) });
    const first = new EditorEngine({ adapter: mapAdapter(single(120)), arrangement: direct });
    direct.setTracks([{ ...createTrack({ name: 't', clips: [] }), id: 't', clips: twoUnknown() }]);
    first.setTempo(140);
    first.dispose();
    const stop = attachDecodeContext(direct, context);
    await turn();
    await turn();
    stop();
    expect(units(direct).map((clip) => clip.duration)).toEqual([2, 9]);
  });

  it('loads at a retry as it would have the first time', async () => {
    let fails = true;
    const arrangement = createArrangement({
      loadSource: async (src) => {
        if (fails && src === 'b.mp3') throw new Error('offline');
        return bufferOf(9);
      },
    });
    const engine = new EditorEngine({ adapter: mapAdapter(single(120)), arrangement });
    arrangement.setTracks([
      { ...createTrack({ name: 't', clips: [] }), id: 't', clips: twoKnown() },
    ]);
    await turn();
    await turn();
    engine.setTempo(140);
    fails = false;
    arrangement.retry('b.mp3');
    await turn();
    await turn();
    expect(arrangement.sources.getSnapshot().failedCount).toBe(0);
    expect(units(arrangement)).toMatchObject([
      { duration: 2, isLoaded: true },
      { duration: 2, isLoaded: true },
    ]);
  });
});

describe('where two clips were when the later one was put there', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
  const lengthOfU = (arrangement: Arrangement) => arrangement.getTracks()[0].clips[0].duration;

  it('holds when a third clip is put between two tempo changes', async () => {
    const { arrangement, engine, land } = setUp([loading('u', 0), loading('v', 2)]);
    engine.setTempo(90);
    arrangement.addClip('t', loading('w', 50));
    engine.setTempo(60);
    await land('u');
    expect(lengthOfU(arrangement)).toBeCloseTo(2, 6);
  });

  it('holds when the next clip is trimmed at its end after the tempo change', async () => {
    const { arrangement, engine, land } = setUp([
      loading('u', 0),
      { ...createClipFromSeconds({ start: 2, duration: 4, sourceDuration: 9 }), id: 'v' },
    ]);
    engine.setTempo(90);
    engine.trimClip('v', 'right', -1);
    expect(arrangement.getTracks()[0].clips[1].duration).toBeCloseTo(3, 6);
    await land('u');
    expect(lengthOfU(arrangement)).toBeCloseTo(2, 6);
  });
});
