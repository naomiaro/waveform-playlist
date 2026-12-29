import { describe, expect, it, vi } from 'vitest';
import { beatsAxis } from '../beatsAxis';
import { beatUnits } from '../beatTime';
import { clipTimelineSamples } from '../clipTime';
import type { TempoChange } from '../musicalTime';
import * as tempoMap from '../tempoMap';
import { tempoOf } from '../tempoMap';
import { isMovedOnAxis, isSameZoom, secondsMoved, timeAxis } from '../timelineAxis';

vi.mock('../tempoMap', async (original) => ({ ...(await original<typeof tempoMap>()) }));
const realTempoOf = tempoOf;

const RATE = 48000;
const SPP = 480; // 100 px to a second
const view = (tempos: TempoChange[], samplesPerPixel = SPP) => ({
  tempos,
  sampleRate: RATE,
  samplesPerPixel,
});
const STEP: TempoChange[] = [
  { beat: 0, bpm: 120 },
  { beat: 4, bpm: 60 },
];
const RAMP: TempoChange[] = [
  { beat: 0, bpm: 90 },
  { beat: 8, bpm: 180, interpolation: 'linear' },
  { beat: 12, bpm: 40 },
];

describe('timeAxis', () => {
  it('spaces time evenly, and beats by the tempo', () => {
    const axis = timeAxis.create(view(STEP));
    expect(axis.timebase).toBe('seconds');
    expect([0, 1, 2.5].map(axis.pixelAtSeconds)).toEqual([0, 100, 250]);
    expect([0, 2, 4, 5].map(axis.pixelAtBeat)).toEqual([0, 100, 200, 300]);
    expect(axis.secondsAtPixel(250)).toBe(2.5);
    expect(axis.beatAtPixel(300)).toBeCloseTo(5, 9);
  });

  it('needs no stretches for a clip', () => {
    const axis = timeAxis.create(view(STEP));
    expect(axis.clipSegments({ start: 1, duration: 3 })).toBeUndefined();
  });

  it('draws clips that touch in time as boxes that touch', () => {
    const axis = timeAxis.create(view([], 1000));
    const [a, b] = [
      { start: 0.1, duration: 0.7 },
      { start: 0.8, duration: 1.3 },
    ].map(axis.clipBox);
    expect(a.left).toBe(Math.floor(4800 / 1000));
    expect(a.left + a.width).toBe(b.left);
    const { startSample } = clipTimelineSamples({ start: 0.8, duration: 1.3 }, RATE);
    expect(b.left).toBe(Math.floor(startSample / 1000));
  });
});

describe('beatsAxis', () => {
  it('spaces beats evenly, at the zoom of 120 bpm whatever the tempo', () => {
    for (const tempos of [[], [{ beat: 0, bpm: 60 }], STEP, RAMP]) {
      const axis = beatsAxis.create(view(tempos));
      expect(axis.timebase).toBe('beats');
      expect([0, 1, 4, 5].map(axis.pixelAtBeat)).toEqual([0, 50, 200, 250]);
      expect(axis.beatAtPixel(250)).toBe(5);
    }
  });

  it('places a time by its beat', () => {
    const axis = beatsAxis.create(view(STEP));
    expect([0, 1, 2, 3, 4].map(axis.pixelAtSeconds)).toEqual([0, 100, 200, 250, 300]);
    expect(axis.secondsAtPixel(300)).toBeCloseTo(4, 9);
  });

  it('looks as even time does where the tempo is 120 throughout', () => {
    const [time, beats] = [timeAxis, beatsAxis].map((kind) => kind.create(view([])));
    for (let s = 0; s < 60; s += 0.37) {
      expect(beats.pixelAtSeconds(s)).toBeCloseTo(time.pixelAtSeconds(s), 3);
    }
  });

  it('draws a clip on a beat from the pixel of that beat', () => {
    const tempo = tempoOf({ tempos: RAMP });
    const axis = beatsAxis.create(view(RAMP, 333));
    for (let beat = 0; beat < 40; beat++) {
      const start = tempo.beatToSeconds(beat);
      const box = axis.clipBox({ start, duration: tempo.beatToSeconds(beat + 1) - start });
      expect(box.left).toBe(Math.round(axis.pixelAtBeat(beat)));
      expect(box.left + box.width).toBe(Math.round(axis.pixelAtBeat(beat + 1)));
    }
  });

  it('cuts a clip only where the song has several tempos', () => {
    const clip = { start: 1, duration: 3 };
    expect(beatsAxis.create(view([])).clipSegments(clip)).toBeUndefined();
    expect(beatsAxis.create(view([{ beat: 0, bpm: 90 }])).clipSegments(clip)).toBeUndefined();
    const segments = beatsAxis.create(view(STEP)).clipSegments(clip)!;
    expect(segments.map(({ start, end }) => [start, end])).toEqual([
      [0, 1],
      [1, 3],
    ]);
    expect(segments.map((s) => [s.pixelStart, s.pixelEnd])).toEqual([
      [0, 100],
      [100, 200],
    ]);
  });

  it('gives the stretches in the unit that is asked for, up to a length', () => {
    const axis = beatsAxis.create(view(STEP));
    const segments = axis.clipSegments({ start: 1, duration: 3 }, (s) => s * 1000 + 500, 3000)!;
    expect(segments.map(({ start, end }) => [start, end])).toEqual([
      [500, 1500],
      [1500, 3000],
    ]);
  });

  it('puts every sound of a clip under a ramp on its pixel', () => {
    const axis = beatsAxis.create(view(RAMP));
    const clip = { start: 0.4, duration: 9 };
    const left = axis.pixelAtSeconds(clip.start);
    const segments = axis.clipSegments(clip)!;
    for (let s = 0; s < clip.duration; s += 0.013) {
      const seg = segments.find(({ end }) => s < end)!;
      const share = (s - seg.start) / (seg.end - seg.start);
      const pixel = seg.pixelStart + share * (seg.pixelEnd - seg.pixelStart);
      expect(Math.abs(left + pixel - axis.pixelAtSeconds(clip.start + s))).toBeLessThan(0.01);
    }
  });
});

describe('both axes', () => {
  it('go there and back', () => {
    for (const kind of [timeAxis, beatsAxis]) {
      const axis = kind.create(view(RAMP));
      for (let pixel = 0; pixel < 3000; pixel += 7.3) {
        expect(axis.pixelAtSeconds(axis.secondsAtPixel(pixel))).toBeCloseTo(pixel, 3);
        expect(axis.pixelAtBeat(axis.beatAtPixel(pixel))).toBeCloseTo(pixel, 3);
      }
      expect(beatUnits(axis.beatAtPixel(axis.pixelAtBeat(7)))).toBe(beatUnits(7));
    }
  });

  it('take something by pixels from where it is', () => {
    // 100 px to a second on even time, also far from 0.
    expect(secondsMoved(timeAxis.create(view(STEP)), 1e6, 50)).toBe(0.5);
    const even = beatsAxis.create(view(STEP));
    // 50 px to a beat: half a second of it before the change at 2 s, a second after.
    expect(secondsMoved(even, 0, 50)).toBeCloseTo(0.5, 12);
    expect(secondsMoved(even, 3, 50)).toBeCloseTo(1, 12);
    expect(secondsMoved(even, 1.5, 100)).toBeCloseTo(1.5, 12);
    expect(secondsMoved(even, 3, -50)).toBeCloseTo(-1, 12);
  });
});

describe('the stretches of many clips', () => {
  it('ask for the times of the steps once for a song, at every zoom farther out', () => {
    const asked = vi.fn();
    vi.spyOn(tempoMap, 'tempoOf').mockImplementation((song) => {
      const tempo = realTempoOf(song);
      return { ...tempo, beatToSeconds: (beat) => (asked(), tempo.beatToSeconds(beat)) };
    });
    const tempos = [...RAMP];
    const cut = (spp: number, start: number) => {
      asked.mockClear();
      beatsAxis.create(view(tempos, spp)).clipSegments({ start, duration: 4 });
      return asked.mock.calls.length;
    };
    const first = cut(SPP, 0);
    expect(first).toBeGreaterThan(30);
    expect(cut(SPP, 0.01)).toBeLessThan(10);
    expect(cut(SPP * 2, 0)).toBeLessThan(10);
    vi.restoreAllMocks();
  });
});

describe('isMovedOnAxis', () => {
  const clip = { start: 2, duration: 1 }; // beats 4 to 6 at 120
  const at = (tempos: TempoChange[], spp = SPP) => beatsAxis.create(view(tempos, spp));
  const even = at([{ beat: 0, bpm: 120 }]);

  it('sees another zoom and another kind of axis', () => {
    expect(isMovedOnAxis(clip, even, at([{ beat: 0, bpm: 120 }], SPP * 2))).toBe(true);
    expect(isMovedOnAxis(clip, even, timeAxis.create(view([])))).toBe(true);
    expect(isSameZoom(even, timeAxis.create(view([])))).toBe(false);
    expect(
      isSameZoom(timeAxis.create(view([])), timeAxis.create({ ...view([]), sampleRate: 44100 }))
    ).toBe(false);
  });

  it('sees a tempo before the clip and one under it, and none after it', () => {
    expect(isMovedOnAxis(clip, even, at([{ beat: 0, bpm: 90 }]))).toBe(true);
    expect(isMovedOnAxis(clip, even, at([...even4(), { beat: 5, bpm: 60 }]))).toBe(true);
    expect(isMovedOnAxis(clip, even, at([...even4(), { beat: 6, bpm: 60 }]))).toBe(false);
    expect(isMovedOnAxis(clip, even, at([{ beat: 0, bpm: 120 }]))).toBe(false);
  });

  it('sees a tempo that moves it by less than a pixel', () => {
    // Half a pixel at the clip's start.
    expect(isMovedOnAxis(clip, even, at([{ beat: 0, bpm: 120.3 }]))).toBe(true);
  });

  it('sees a tempo that changes between the ends and leaves both where they were', () => {
    // Beat 5 at 120 comes at 2.5 s; here half a beat late, made up for by the end.
    const uneven = at([
      { beat: 0, bpm: 120 },
      { beat: 4, bpm: 60 },
      { beat: 4.5, bpm: 180 },
      { beat: 6, bpm: 120 },
    ]);
    expect(uneven.pixelAtSeconds(3)).toBeCloseTo(even.pixelAtSeconds(3), 3);
    expect(isMovedOnAxis(clip, even, uneven)).toBe(true);
    expect(isMovedOnAxis(clip, uneven, even)).toBe(true);
  });

  it('is not moved by a tempo where time is even', () => {
    expect(isMovedOnAxis(clip, timeAxis.create(view([])), timeAxis.create(view(STEP)))).toBe(false);
  });
});

const even4 = (): TempoChange[] => [{ beat: 0, bpm: 120 }];
