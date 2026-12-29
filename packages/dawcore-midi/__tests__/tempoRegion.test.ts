import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  musicalTimeProblem,
  tempoOf,
  type MeterChange,
  type MusicalTime,
  type NewMidiClip,
  type TempoChange,
} from '@waveform-playlist/core';
import { attachPlayback, createArrangement } from '@waveform-playlist/engine';
import { addMidiTracks, loadMidiTracks, takeMidiTempos, type LoadedMidi } from '../src';
import { withRegion } from '../src/tempoRegion';
import { midiBytes } from './helpers';

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const tempo = (beat: number, bpm: number, interpolation?: TempoChange['interpolation']) =>
  interpolation ? { beat, bpm, interpolation } : { beat, bpm };
const meter = (beat: number, numerator: number, denominator = 4): MeterChange => ({
  beat,
  numerator,
  denominator,
});
const time = (tempos: TempoChange[], meters: MeterChange[] = []): MusicalTime => ({
  tempos,
  meters,
});
const at90 = time([tempo(0, 90)]);

describe("musicalTime: 'region'", () => {
  const load = (start: number, beats = [0, 5]) =>
    loadMidiTracks(new Blob([midiBytes({ tempos: [[0, 90]], beats })]), { start });
  const shown = ({ tempos }: MusicalTime) =>
    tempos.map(({ beat, bpm }) => [beat, Number(bpm.toFixed(3))]);

  it('the song is at the tempo of the file while it plays, up to the bar line, then at its own', async () => {
    const arrangement = createArrangement();
    // Bar 5 of a song at 120; the last note ends at beat 6 of the file, in its second bar.
    addMidiTracks(arrangement, await load(8), { musicalTime: 'region' });
    expect(shown(arrangement.musicalTime)).toEqual([
      [0, 120],
      [16, 90],
      [24, 120],
    ]);
    expect(arrangement.musicalTime.meters).toEqual([]);
    expect(arrangement.getTracks()[0].clips[0]).toMatchObject({ start: 8, startBeat: 16 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('is an undo step of its own, before the one of the tracks', async () => {
    const arrangement = createArrangement();
    addMidiTracks(arrangement, await load(8), { musicalTime: 'region' });
    arrangement.undo();
    expect([arrangement.getTracks().length, shown(arrangement.musicalTime).length]).toEqual([0, 3]);
    arrangement.undo();
    expect([arrangement.musicalTime.tempos, arrangement.canUndo]).toEqual([[], false]);
  });

  it('is refused while the song plays, and nothing is added', async () => {
    const arrangement = createArrangement();
    attachPlayback(arrangement, { isPlaying: () => true, position: () => 0 });
    const loaded = await load(8);
    expect(() => addMidiTracks(arrangement, loaded, { musicalTime: 'region' })).toThrow(/plays/);
    expect(arrangement.getTracks()).toHaveLength(0);
  });

  it('takeMidiTempos says whether the song took any', async () => {
    const arrangement = createArrangement();
    const loaded = await load(8);
    const options = { musicalTime: 'region' } as const;
    expect(takeMidiTempos(arrangement, loaded, options)).toBe(true);
    // The same file at the same place again: the song has its tempos there.
    expect(takeMidiTempos(arrangement, loaded, options)).toBe(false);
    expect(takeMidiTempos(arrangement, { ...loaded, tracks: [] }, options)).toBe(false);
  });

  it('takes clips an app made with no start, or no notes, as they are', async () => {
    const { tracks, musicalTime } = await load(0, [0]);
    const [{ start: _start, ...clip }] = tracks[0].clips as NewMidiClip[];
    const arrangement = createArrangement();
    const empty = { ...clip, midiNotes: undefined };
    const loaded = { tracks: [{ ...tracks[0], clips: [clip, empty] }], musicalTime };
    takeMidiTempos(arrangement, loaded as unknown as LoadedMidi, { musicalTime: 'region' });
    expect(shown(arrangement.musicalTime)).toEqual([
      [0, 90],
      [4, 120],
    ]);
  });

  it('ends where the clips do when a duration makes them shorter than the notes', async () => {
    const file = new Blob([midiBytes({ tempos: [[0, 60]], beats: [0, 20] })]);
    const arrangement = createArrangement();
    const loaded = await loadMidiTracks(file, { start: 2, duration: 5 });
    addMidiTracks(arrangement, loaded, { musicalTime: 'region' });
    // 5 s at 60 bpm from beat 4: up to beat 9, whose bar ends at 12.
    expect(shown(arrangement.musicalTime).map(([beat]) => beat)).toEqual([0, 4, 12]);
  });

  it('a file after the end of another, and one over its end', async () => {
    const arrangement = createArrangement();
    addMidiTracks(arrangement, await load(0), { musicalTime: 'region' });
    const at60 = new Blob([midiBytes({ tempos: [[0, 60]] })]);
    // Beat 4, inside the first file, which goes on to beat 8.
    const second = await loadMidiTracks(at60, { start: (4 * 60) / 90 });
    addMidiTracks(arrangement, second, { musicalTime: 'region' });
    // The later one counts for its own bar: beat 4 to 8.
    expect(shown(arrangement.musicalTime)).toEqual([
      [0, 90],
      [4, 60],
      [8, 120],
    ]);
  });
});

describe('withRegion', () => {
  const stretch = (start: number, lengthBeats: number) => ({ start, lengthBeats });

  it('changes nothing for a file with no notes, or that says nothing', () => {
    expect(withRegion(at90, time([tempo(0, 60)]), stretch(0, 0))).toBeNull();
    expect(withRegion(at90, time([]), stretch(0, 4))).toBeNull();
  });

  it('gives no tempo twice: a file at the tempo of the song, or of what is before or after it', () => {
    expect(withRegion(at90, time([tempo(0, 90.0004)]), stretch(0, 4))).toBeNull();
    const song = time([tempo(0, 90), tempo(8, 60)]);
    const { tempos } = withRegion(song, time([tempo(0, 90), tempo(2, 70)]), stretch(0, 8))!;
    expect(tempos).toEqual([tempo(0, 90), tempo(2, 70), tempo(8, 60)]);
  });

  it.each([
    ['linear', 'linear' as const],
    ['a curve', { type: 'curve' as const, slope: 0.2 }],
  ])('a ramp (%s) that begins where the file ends stays as it is', (_, interpolation) => {
    const song = time([tempo(0, 90), tempo(4, 90), tempo(8, 60, interpolation)]);
    expect(withRegion(song, at90, stretch(0, 4))).toBeNull();
  });

  it('is no change when the file repeats the tempo of the song', () => {
    const file = time([tempo(0, 120), tempo(2, 120.004), tempo(3, 120)]);
    expect(withRegion(time([]), file, stretch(8, 8))).toBeNull();
  });

  it('is no change when the song has the tempo of the file twice', () => {
    const song = time([tempo(0, 120), tempo(20, 120)], [meter(0, 4)]);
    expect(withRegion(song, time([tempo(0, 120)]), stretch(8, 8))).toBeNull();
    // It keeps its own list when only the time signatures change.
    const inThree = withRegion(song, time([tempo(0, 120)], [meter(0, 3)]), stretch(8, 8))!;
    expect(inThree.tempos).toBe(song.tempos);
    expect(inThree.meters).toEqual([meter(0, 4), meter(16, 3), meter(25, 4)]);
  });

  it("keeps a tempo the song has twice outside the file's stretch", () => {
    const song = time([tempo(0, 120), tempo(4, 120), tempo(20, 120)]);
    expect(withRegion(song, at90, stretch(4, 4))!.tempos.map(({ beat }) => beat)).toEqual([
      0, 4, 8, 12, 20,
    ]);
  });

  it.each([
    ['another tempo at the same beats', [tempo(0, 90)], [tempo(0, 90), tempo(4, 100)]],
    [
      'the same tempos at other beats',
      [tempo(0, 120), tempo(3, 100)],
      [tempo(0, 120), tempo(3, 100)],
    ],
  ])('is a change with as many tempos as before: %s', (_, file, expected) => {
    const song = time([tempo(0, 120), tempo(expected[1].beat === 4 ? 4 : 2, 100)]);
    expect(withRegion(song, time(file), stretch(0, 4))!.tempos).toEqual(expected);
  });

  it("puts off a time signature of the song that begins under the file's own", () => {
    const song = time([], [meter(0, 4), meter(4, 5)]);
    const file = time([tempo(0, 90)], [meter(0, 4)]);
    expect(withRegion(song, file, stretch(0, 7))!.meters).toEqual([meter(0, 4), meter(8, 5)]);
  });

  it("gives the song its own tempo back exactly, also when the file's is a hair off", () => {
    const file = time([tempo(0, 60), tempo(2, 120.009)]);
    const { tempos } = withRegion(time([]), file, stretch(8, 4))!;
    expect(tempos).toEqual([tempo(0, 120), tempo(16, 60), tempo(18, 120)]);
  });

  it("does so too where the song's tempo changes under the file", () => {
    const song = time([tempo(0, 120), tempo(3, 100)]);
    const { tempos } = withRegion(song, time([tempo(0, 90), tempo(2, 100.009)]), stretch(0, 4))!;
    expect(tempos).toEqual([tempo(0, 90), tempo(2, 100.009), tempo(4, 100)]);
  });

  it.each([
    [
      'repeats of the song outside the stretch stay',
      [meter(0, 4), meter(4, 4), meter(8, 4)],
      [meter(0, 3)],
      [meter(0, 4), meter(4, 4), meter(8, 3), meter(11, 4)],
    ],
    [
      "one that goes on with the song's is not repeated",
      [meter(0, 3), meter(12, 4)],
      [meter(0, 3), meter(3, 5)],
      [meter(0, 3), meter(12, 5), meter(17, 4)],
    ],
    [
      'others on the same beats are a change',
      [meter(0, 4), meter(8, 4), meter(12, 3)],
      [meter(0, 2)],
      [meter(0, 4), meter(8, 2), meter(12, 3)],
    ],
  ])('time signatures: %s', (_, song, file, expected) => {
    // Beat 8 or 9 at 60 bpm: a bar line of each song.
    const start = song[0].numerator === 3 ? 9 : 8;
    const length = expected[1].beat === 4 ? 3 : file[0].numerator === 2 ? 4 : 8;
    const own = time([tempo(0, 60)], song);
    expect(withRegion(own, time([], file), stretch(start, length))!.meters).toEqual(expected);
  });

  it('changes nothing the second time, with several time signatures too', () => {
    const file = time([tempo(0, 90)], [meter(0, 3), meter(3, 5)]);
    const once = withRegion(time([]), file, stretch(0, 7))!;
    expect(once.meters).toEqual([meter(0, 3), meter(3, 5), meter(8, 4)]);
    expect(withRegion(once, file, stretch(0, 7))).toBeNull();
  });

  it("goes on in the file's last time signature when it is the song's", () => {
    const file = time([], [meter(0, 3), meter(3, 4)]);
    expect(withRegion(time([]), file, stretch(0, 7))!.meters).toEqual(file.meters);
  });

  it('gives no time signature twice: two files in 3/4, one after the other', () => {
    const file = time([tempo(0, 90)], [meter(0, 3)]);
    const once = withRegion(time([]), file, stretch(0, 3))!;
    const twice = withRegion(once, file, stretch((3 * 60) / 90, 3))!;
    expect(twice.meters).toEqual([meter(0, 3), meter(6, 4)]);
    expect(twice.tempos).toEqual([tempo(0, 90), tempo(6, 120)]);
  });

  it('reads a duration of null as none', () => {
    const { tempos } = withRegion(time([]), at90, { ...stretch(0, 7), duration: null })!;
    expect(tempos.map(({ beat }) => beat)).toEqual([0, 8]);
  });

  it("drops the song's tempos under the file and keeps those after it", () => {
    const song = time([tempo(0, 120), tempo(6, 80), tempo(7, 100), tempo(12, 70)]);
    expect(withRegion(song, at90, stretch(2, 4))!.tempos).toEqual([
      tempo(0, 120),
      tempo(4, 90),
      tempo(8, 100),
      tempo(12, 70),
    ]);
  });

  it('takes the time signatures along, and the bars of the song go on from the end', () => {
    const file = time([tempo(0, 90)], [meter(0, 3)]);
    const { tempos, meters } = withRegion(time([]), file, stretch(2, 5))!;
    expect(meters).toEqual([meter(0, 4), meter(4, 3), meter(10, 4)]);
    expect(tempos.map(({ beat }) => beat)).toEqual([0, 4, 10]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes the time signatures of a file with no tempo', () => {
    const { tempos, meters } = withRegion(time([]), time([], [meter(0, 3)]), stretch(0, 3))!;
    expect(tempos).toEqual([]);
    expect(meters).toEqual([meter(0, 3), meter(3, 4)]);
  });

  it.each([
    ['starts in the middle of a bar', 1, time([]), 'beat 2, which is not on a bar line'],
    [
      'would take a later one of the song off its bar line',
      0,
      time([], [meter(0, 4), meter(8, 5)]),
      'is not on a bar line',
    ],
  ])('takes only the tempos, with one warning, when it %s', (_, start, song, why) => {
    const file = time([tempo(0, 90)], [meter(0, 3)]);
    const result = withRegion(song, file, stretch(start, 3))!;
    expect(result.meters).toBe(song.meters);
    expect(result.tempos.map(({ bpm }) => bpm)).toContain(90);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(why);
  });

  it('says nothing of the bars when the file counts them as the song does', () => {
    const file = time([tempo(0, 90)], [meter(0, 4)]);
    expect(withRegion(time([]), file, stretch(1, 3))!.meters).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a start and an end a hair off a bar line are on it', () => {
    for (const start of [1.9996, 2.0004]) {
      const { tempos } = withRegion(time([]), at90, stretch(start, 4.001))!;
      expect(tempos.map(({ beat }) => beat)).toEqual([0, 4, 8]);
    }
  });

  it('a note shorter than a hair has a bar all the same', () => {
    const { tempos } = withRegion(time([]), at90, stretch(2, 0.001))!;
    expect(tempos.map(({ beat }) => beat)).toEqual([0, 4, 8]);
  });

  /** mulberry32 */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('random songs: as before outside the stretch, as the file in it', { timeout: 60_000 }, () => {
    let withRamps = 0;
    let withMeters = 0;
    for (let seed = 1; seed <= 1500; seed++) {
      const next = random(seed);
      const whole = (max: number) => Math.floor(next() * max);
      const bpm = () => 40 + whole(160);
      const kinds = ['step', 'linear', { type: 'curve', slope: 0.1 + next() * 0.8 }] as const;
      const listed = (count: number, ramps: boolean) => {
        let beat = 0;
        return Array.from({ length: count }, (_, i) => {
          beat += i === 0 ? 0 : 0.5 + whole(12) / 2;
          return ramps && i > 0 ? tempo(beat, bpm(), kinds[whole(3)]) : tempo(beat, bpm());
        });
      };
      const bars = (count: number) => {
        let beat = 0;
        return Array.from({ length: count }, () => {
          const now = meter(beat, 2 + whole(5));
          beat += now.numerator * (1 + whole(3));
          return now;
        });
      };
      const song = time(listed(whole(6), true), bars(whole(4)));
      const file = time(listed(1 + whole(4), false), bars(whole(3)));
      const old = tempoOf(song);
      const isOnBar = next() < 0.7;
      const songMeters = song.meters.length > 0 ? song.meters : [meter(0, 4)];
      const lines = (meters: readonly MeterChange[]) => {
        const found: number[] = [];
        for (let beat = 0, at = meters[0]; beat < 400; beat += at.numerator) {
          at = meters.filter((m) => m.beat <= beat).pop()!;
          found.push(beat);
        }
        return found;
      };
      const startBeat = isOnBar ? lines(songMeters)[whole(8)] : whole(200) / 8 + 0.05;
      const length = 0.25 + whole(80) / 4;
      warn.mockClear();
      const result = withRegion(song, file, stretch(old.beatToSeconds(startBeat), length));
      if (result === null) continue;

      expect(musicalTimeProblem(result), `seed ${seed}`).toBeNull();
      const tookMeters = result.meters !== song.meters;
      const last = startBeat + length;
      const counted = tookMeters
        ? [
            ...songMeters.filter(({ beat }) => beat < startBeat),
            ...file.meters.map((m) => ({ ...m, beat: m.beat + startBeat })),
          ]
        : songMeters;
      const end = lines(counted).find((beat) => beat >= last - 0.011)!;
      const now = tempoOf(result);
      const inFile = tempoOf(file);
      if (song.tempos.some((t) => t.interpolation && t.interpolation !== 'step')) withRamps++;
      if (tookMeters) withMeters++;

      const near = (a: number, b: number, what: string) =>
        expect(Math.abs(a - b), `seed ${seed}: ${what}`).toBeLessThan(1e-3);
      for (let i = 0; i < 12; i++) {
        const early = next() * (startBeat - 0.001);
        if (startBeat > 0) near(now.beatToSeconds(early), old.beatToSeconds(early), 'before');
        const inside = startBeat + 0.0001 + next() * (end - startBeat - 0.001);
        near(now.bpmAt(inside), inFile.bpmAt(inside - startBeat), `inside, ${inside}`);
        const late = end + next() * 40;
        near(now.bpmAt(late), old.bpmAt(late), `after, ${late}`);
        near(
          now.beatToSeconds(late) - now.beatToSeconds(end),
          old.beatToSeconds(late) - old.beatToSeconds(end),
          'length after'
        );
        if (tookMeters) {
          const meterAt = (list: readonly MeterChange[], beat: number) =>
            list.filter((m) => m.beat <= beat).pop()!.numerator;
          expect(meterAt(result.meters, late)).toBe(meterAt(songMeters, late));
          expect(meterAt(result.meters, inside)).toBe(meterAt(file.meters, inside - startBeat));
        }
      }
    }
    expect(withRamps).toBeGreaterThan(300);
    expect(withMeters).toBeGreaterThan(100);
  });
});
