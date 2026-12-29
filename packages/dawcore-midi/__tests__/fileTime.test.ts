import { afterEach, describe, expect, it, vi } from 'vitest';
import { beatOfUnits, beatUnits, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { addMidiTracks, loadMidiTracks, parseMidiFile } from '../src';
import { temposFrom } from '../src/fileTime';
import { exampleFile, midiBytes } from './helpers';

afterEach(() => vi.restoreAllMocks());

const timeOf = (file: Parameters<typeof midiBytes>[0]) =>
  parseMidiFile(midiBytes(file)).musicalTime;

const meter = (beat: number, numerator: number, denominator: number) => ({
  beat,
  numerator,
  denominator,
});

describe('the tempos and time signatures of a file', () => {
  it('are all of them, in quarter notes', () => {
    const { tempos } = parseMidiFile(exampleFile('RedHotChiliPeppers-Otherside')).musicalTime;
    expect(tempos).toHaveLength(173);
    expect(tempos.slice(0, 2)).toEqual([
      { beat: 0, bpm: 100 },
      { beat: 5 / 120, bpm: expect.closeTo(127, 3) },
    ]);
  });

  it('of two on one tick the later one counts', () => {
    const time = timeOf({
      tempos: [
        [0, 100],
        [0, 60],
        [960, 90],
      ],
      meters: [
        [0, 3, 4],
        [0, 6, 8],
      ],
    });
    expect(time.tempos.map(({ beat, bpm }) => [beat, Math.round(bpm)])).toEqual([
      [0, 60],
      [2, 90],
    ]);
    expect(time.meters).toEqual([meter(0, 6, 8)]);
  });

  it('a file with none at its beginning starts at 120 bpm in 4/4', () => {
    const time = timeOf({ tempos: [[480, 60]], meters: [[1920, 3, 4]] });
    expect(time.tempos).toEqual([
      { beat: 0, bpm: 120 },
      { beat: 1, bpm: 60 },
    ]);
    expect(time.meters).toEqual([meter(0, 4, 4), meter(4, 3, 4)]);
  });

  it('time signatures off the bar line are left out, all of them, with one warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const time = timeOf({
      tempos: [[0, 60]],
      meters: [
        [0, 4, 4],
        [480, 3, 4],
        [500, 5, 4],
      ],
    });
    expect(time.meters).toEqual([]);
    expect(time.tempos).toHaveLength(1);
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/time signatures .*left out.*beat 1/)],
    ]);
  });

  it('a tempo no song has is left out, with a warning, and the others stay', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const tempos: [number, number][] = [
      [0, 60],
      [480, 2000],
      [960, 90],
    ];
    expect(timeOf({ tempos }).tempos).toEqual([
      { beat: 0, bpm: 60 },
      { beat: 2, bpm: expect.closeTo(90, 3) },
    ]);
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/2000 bpm.*left out.*1 to 1000/)]]);
  });

  it('a tempo that is no number of beats a minute is left out, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bytes = midiBytes({
      tempos: [
        [0, 60],
        [480, 90],
      ],
    });
    // 0 microseconds a beat in the second tempo event (FF 51 03).
    const view = new Uint8Array(bytes);
    const at = view.reduce(
      (last, byte, i) => (byte === 0xff && view[i + 1] === 0x51 ? i : last),
      -1
    );
    view.fill(0, at + 3, at + 6);
    expect(parseMidiFile(bytes).musicalTime.tempos).toEqual([{ beat: 0, bpm: 60 }]);
    expect(warn.mock.calls).toEqual([[expect.stringContaining('Infinity bpm')]]);
  });
});

describe('a start', () => {
  type File = Parameters<typeof midiBytes>[0];
  const load = (file: File, start?: number) =>
    loadMidiTracks(new Blob([midiBytes(file)]), { start });
  /** The time of an empty song, or one with `own`, the file is added to. */
  const added = async (file: File, start: number, own: Partial<MusicalTime> = {}) => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: [], ...own } });
    addMidiTracks(arrangement, await load(file, start));
    return arrangement.musicalTime;
  };
  const FILE: File = {
    tempos: [
      [0, 60],
      [480, 90],
    ],
    meters: [
      [0, 2, 4],
      [960, 3, 4],
    ],
  };

  it('does not change what the file says', async () => {
    const { tracks, musicalTime } = await load(FILE, 2);
    expect(tracks[0].clips[0].start).toBe(2);
    expect(musicalTime).toEqual((await load(FILE)).musicalTime);
    expect(musicalTime.tempos.map(({ beat }) => beat)).toEqual([0, 1]);
    expect(musicalTime.meters).toEqual([meter(0, 2, 4), meter(2, 3, 4)]);
  });

  it('moves them with the notes in a song; the first one covers the time before them', async () => {
    const { tempos, meters } = await added(FILE, 2);
    expect(tempos.map(({ beat }) => beat)).toEqual([0, 2 + 1]);
    expect(meters).toEqual([meter(0, 2, 4), meter(2 + 2, 3, 4)]);
  });

  it('moves the time signatures at the tempo of a song that keeps its own', async () => {
    const { tempos, meters } = await added(FILE, 2, { tempos: [{ beat: 0, bpm: 120 }] });
    expect(tempos.map(({ bpm }) => bpm)).toEqual([120]);
    expect(meters).toEqual([meter(0, 2, 4), meter(4 + 2, 3, 4)]);
  });

  it('is on the grid of beats, so that both move by the same', async () => {
    expect((await load(FILE, 1.0000004)).tracks[0].clips[0].start).toBe(1);
    expect((await added(FILE, 1.0000004, { meters: [meter(0, 4, 4)] })).tempos[1].beat).toBe(2);
  });

  it('puts the changes of a file on the grid of beats at any start', async () => {
    for (const start of [1.1, 2.7, 13.37]) {
      const file: File = {
        tempos: [
          [0, 130],
          [160, 90],
        ],
      };
      const { beat } = temposFrom((await load(file)).musicalTime, start)[1];
      expect(beatOfUnits(beatUnits(beat))).toBe(beat);
    }
  });

  it('leaves time signatures out that it takes off the bar line, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await added(FILE, 0)).meters).toHaveLength(2);
    expect(warn).not.toHaveBeenCalled();
    expect((await added(FILE, 1)).meters).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('left out, or less than half a unit: nothing moves', async () => {
    for (const start of [undefined, 0, 0.0000005]) {
      const { tracks } = await load({ tempos: [[0, 60]] }, start);
      expect(tracks[0].clips[0].start).toBe(0);
    }
  });
});
